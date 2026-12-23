import { timingSafeEqual } from "node:crypto";

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Context } from "hono";
import { Hono } from "hono";
import { cors } from "hono/cors";

import type { AppEnv } from "@/env";
import { wantsHtml } from "@/kit/ui";
import { buildServer } from "@/mcp/server";
import type { ToolContext } from "@/mcp/types";
import { pagesFor } from "@/oauth/page";
import { createOAuth, type OAuthOptions } from "@/oauth/routes";

/** Constant-time comparison for bearer tokens (mitigates timing leaks). */
const timingSafeEqualString = (a: string, b: string): boolean => {
  const ba = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  if (ba.length !== bb.length) {
    return false;
  }
  return timingSafeEqual(ba, bb);
};

export const createApp = (
  ctx: ToolContext,
  oauthOptions?: Omit<OAuthOptions, "koleo">
) => {
  const app = new Hono<AppEnv>();
  const oauth =
    oauthOptions && createOAuth({ ...oauthOptions, koleo: ctx.koleo });

  app.get("/health", (c) => c.text("ok"));

  app.use(
    "/*",
    cors({
      allowHeaders: [
        "Authorization",
        "Content-Type",
        "Last-Event-ID",
        "mcp-protocol-version",
        "mcp-session-id",
      ],
      allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
      exposeHeaders: [
        "mcp-session-id",
        "mcp-protocol-version",
        "WWW-Authenticate",
      ],
      origin: (origin) => origin,
    })
  );

  if (oauth) app.route("/", oauth.routes);

  const unauthorized = (c: Context<AppEnv>, invalid: boolean) =>
    c.json(
      { error: "unauthorized" },
      401,
      oauth && {
        "WWW-Authenticate": `${oauth.challenge}${invalid ? ', error="invalid_token"' : ""}`,
      }
    );

  const mcpHandler = async (c: Context<AppEnv>, ctx: ToolContext) => {
    // The underlying MCP SDK Server can only be connected to one transport at
    // a time, so build a fresh server per request. Tool construction is cheap
    // and the API clients are shared.
    const sdkServer = buildServer(ctx);
    const transport = new WebStandardStreamableHTTPServerTransport({
      enableJsonResponse: true,
    });
    await sdkServer.connect(transport);
    return transport.handleRequest(c.req.raw);
  };

  app.all("/mcp", async (c): Promise<Response> => {
    const expected = c.env.MCP_AUTH_TOKEN;
    const authorization = c.req.header("Authorization");
    const supplied =
      authorization?.startsWith("Bearer ") === true
        ? authorization.slice(7)
        : undefined;
    const authenticated =
      expected !== undefined &&
      expected !== "" &&
      supplied !== undefined &&
      supplied !== "" &&
      timingSafeEqualString(supplied, expected);
    const localDev =
      c.env.MCP_DEV_MODE === "true" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.req.url).hostname);
    if (authenticated || localDev) return mcpHandler(c, ctx);

    const koleo = supplied ? oauth?.client(supplied) : undefined;
    if (!koleo) return unauthorized(c, Boolean(supplied));
    let rejected = false;
    const response = await mcpHandler(c, {
      ...ctx,
      koleo,
      onSessionRejected: () => {
        rejected = true;
      },
    });
    return rejected ? unauthorized(c, true) : response;
  });

  app.notFound((c) =>
    wantsHtml(c.req.raw)
      ? c.html(pagesFor(c.env).notFound(), 404)
      : c.text("404 Not Found", 404)
  );
  return app;
};
