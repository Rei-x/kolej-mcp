import { createHash, randomUUID } from "node:crypto";

import type { Context } from "hono";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";

import type { AppEnv } from "@/env";
import { ApiError, AuthError } from "@/kolej/http";
import { isInvalidGrant, type Koleo } from "@/kolej/koleo";
import type { Session } from "@/kolej/koleo-types";

import { errorPage, loginPage, pagesFor } from "./page";
import { Sealer } from "./seal";

export interface OAuthOptions {
  publicUrl: string;
  secret: string;
  koleo: Koleo;
  /** Dodatkowe aplikacje tego serwera: dokładny adres powrotu -> nazwa. */
  clients?: Record<string, string>;
}

/** Dokładne adresy powrotu, żeby cudza aplikacja nie mogła wyłudzić sesji. */
const CLIENTS: Record<string, string> = {
  "https://capy.ai/web/callbacks/mcp": "Capy",
  "https://chatgpt.com/connector_platform_oauth_redirect": "ChatGPT",
  "https://claude.ai/api/mcp/auth_callback": "Claude",
  "https://claude.com/api/mcp/auth_callback": "Claude",
};
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

const DAY = 86_400_000;
const CODE_TTL = 60_000;
const REFRESH_TTL = 180 * DAY;
/** Jak długo ponowione odświeżenie dostaje tę samą sesję co za pierwszym razem. */
const REPEAT_WINDOW = 120_000;
const FAILURE_WINDOW = 600_000;
const MAX_FAILURES = 10;

const clientName = (
  clients: Record<string, string>,
  redirect: string
): string | undefined => {
  if (Object.hasOwn(clients, redirect)) return clients[redirect];
  if (!URL.canParse(redirect)) return undefined;
  const url = new URL(redirect);
  return url.protocol === "http:" &&
    LOOPBACK.has(url.hostname) &&
    !url.username &&
    !url.hash
    ? "Aplikacja na tym komputerze"
    : undefined;
};

interface Code {
  id: string;
  session: Session;
  clientId: string;
  redirect: string;
  challenge: string;
}
interface Refresh {
  token: string;
  clientId: string;
}
const PARAMS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "code_challenge",
  "code_challenge_method",
  "state",
] as const;

const field = (form: Record<string, unknown>, name: string): string => {
  const value = form[name];
  return typeof value === "string" ? value : "";
};

const checkRequest = (
  clients: Record<string, string>,
  source: Record<string, unknown>
) => {
  const params = Object.fromEntries(PARAMS.map((n) => [n, field(source, n)]));
  const redirect = field(params, "redirect_uri");
  const name = clientName(clients, redirect);
  if (name === undefined || !params.client_id)
    return { error: "Tej aplikacji nie ma na liście dozwolonych." } as const;
  if (
    params.response_type !== "code" ||
    params.code_challenge_method !== "S256" ||
    !params.code_challenge
  )
    return {
      error: "Aplikacja wysłała nieprawidłową prośbę o logowanie.",
    } as const;
  return { name, params, redirect } as const;
};

export const createOAuth = ({
  publicUrl,
  secret,
  koleo,
  clients: extraClients,
}: OAuthOptions) => {
  const clients = { ...CLIENTS, ...extraClients };
  const base = new URL(publicUrl).origin;
  const sealer = new Sealer(secret);
  const usedCodes = new Map<string, number>();
  const failures = new Map<string, { count: number; until: number }>();
  const refreshes = new Map<
    string,
    { session: Promise<Session>; until: number }
  >();
  const app = new Hono<AppEnv>();

  /**
   * Koleo może przyjąć refresh token tylko raz. Gdy odpowiedź zginie albo
   * klient odświeży dwa razy naraz, ponowienie nie może skończyć sesji.
   */
  const refreshOnce = (token: string): Promise<Session> => {
    const now = Date.now();
    for (const [key, r] of refreshes) if (r.until < now) refreshes.delete(key);
    const known = refreshes.get(token);
    if (known) return known.session;
    const session = koleo.withSession().refresh(token);
    refreshes.set(token, { session, until: now + REPEAT_WINDOW });
    session.catch(() => refreshes.delete(token));
    return session;
  };

  const issue = (c: Context, session: Session, clientId: string) => {
    const expiresAt = session.expiresAt ?? Date.now() + DAY;
    return c.json(
      {
        access_token: sealer.seal(
          "access",
          { accessToken: session.accessToken, expiresAt },
          expiresAt
        ),
        expires_in: Math.max(0, Math.floor((expiresAt - Date.now()) / 1000)),
        ...(session.refreshToken
          ? {
              refresh_token: sealer.seal(
                "refresh",
                { clientId, token: session.refreshToken } satisfies Refresh,
                Date.now() + REFRESH_TTL
              ),
            }
          : {}),
        token_type: "Bearer",
      },
      200,
      { "Cache-Control": "no-store" }
    );
  };

  const resource = {
    authorization_servers: [base],
    bearer_methods_supported: ["header"],
    resource: `${base}/mcp`,
    resource_name: "Kolej",
  };
  app.get("/.well-known/oauth-protected-resource", (c) => c.json(resource));
  app.get("/.well-known/oauth-protected-resource/mcp", (c) => c.json(resource));
  app.get("/.well-known/oauth-authorization-server", (c) =>
    c.json({
      authorization_endpoint: `${base}/authorize`,
      // RFC 9207. Bez tego ChatGPT używa osobnego adresu powrotu dla każdego połączenia.
      authorization_response_iss_parameter_supported: true,
      code_challenge_methods_supported: ["S256"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      issuer: base,
      registration_endpoint: `${base}/register`,
      response_types_supported: ["code"],
      revocation_endpoint: `${base}/revoke`,
      revocation_endpoint_auth_methods_supported: ["none"],
      token_endpoint: `${base}/token`,
      token_endpoint_auth_methods_supported: ["none"],
    })
  );

  app.post("/register", async (c) => {
    const body = (await c.req.json().catch(() => null)) as {
      client_name?: unknown;
      redirect_uris?: unknown;
    } | null;
    const uris = body?.redirect_uris;
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      !uris.every(
        (u) => typeof u === "string" && clientName(clients, u) !== undefined
      )
    )
      return c.json({ error: "invalid_redirect_uri" }, 400);
    return c.json(
      {
        client_id: randomUUID(),
        ...(typeof body?.client_name === "string"
          ? { client_name: body.client_name }
          : {}),
        grant_types: ["authorization_code", "refresh_token"],
        redirect_uris: uris,
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      },
      201
    );
  });

  app.use("/authorize", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });
  app.use(
    "/authorize",
    secureHeaders({ referrerPolicy: "no-referrer", xFrameOptions: "DENY" })
  );
  // Chrome stosuje form-action także do przekierowania po wysłaniu formularza.
  const protect = (c: Context, redirect: string) =>
    c.header(
      "Content-Security-Policy",
      `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${new URL(redirect).origin}; frame-ancestors 'none'; base-uri 'none'`
    );

  app.get("/authorize", (c) => {
    const request = checkRequest(clients, c.req.query());
    if (request.error !== undefined)
      return c.html(errorPage(pagesFor(c.env), request.error), 400);
    protect(c, request.redirect);
    return c.html(
      loginPage(pagesFor(c.env), {
        params: request.params,
        returnTo: request.name,
      })
    );
  });

  const finish = (
    c: Context,
    request: { params: Record<string, string>; redirect: string },
    session: Session
  ) => {
    const target = new URL(request.redirect);
    target.searchParams.set(
      "code",
      sealer.seal(
        "code",
        {
          challenge: field(request.params, "code_challenge"),
          clientId: field(request.params, "client_id"),
          id: randomUUID(),
          redirect: request.redirect,
          session,
        } satisfies Code,
        Date.now() + CODE_TTL
      )
    );
    const state = field(request.params, "state");
    if (state) target.searchParams.set("state", state);
    target.searchParams.set("iss", base);
    return c.redirect(target.toString(), 303);
  };

  app.post("/authorize", async (c) => {
    const form = await c.req.parseBody();
    const request = checkRequest(clients, form);
    if (request.error !== undefined)
      return c.html(errorPage(pagesFor(c.env), request.error), 400);
    protect(c, request.redirect);
    const email = field(form, "email").trim();
    const retry = (error: string, status: 400 | 429 | 502) =>
      c.html(
        loginPage(pagesFor(c.env), {
          email,
          error,
          params: request.params,
          returnTo: request.name,
        }),
        status
      );

    const now = Date.now();
    for (const [key, f] of failures) if (f.until < now) failures.delete(key);
    const ip = c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() ?? "";
    const attempts = [`ip:${ip}`, `email:${email.toLowerCase()}`].map((key) => {
      const attempt = failures.get(key) ?? {
        count: 0,
        until: now + FAILURE_WINDOW,
      };
      failures.set(key, attempt);
      return attempt;
    });
    if (attempts.some((a) => a.count >= MAX_FAILURES))
      return retry("Za dużo prób. Spróbuj ponownie za 10 minut.", 429);
    for (const attempt of attempts) attempt.count++;

    let session: Session;
    try {
      session = await koleo.withSession().login(email, field(form, "password"));
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 400 || error.status === 401)
      )
        return retry("Nieprawidłowy e-mail lub hasło.", 400);
      return retry("Koleo teraz nie odpowiada. Spróbuj za chwilę.", 502);
    }
    // Udane logowanie nie zeruje licznika, bo własnym kontem dałoby się go czyścić.
    for (const attempt of attempts) attempt.count--;
    return finish(c, request, session);
  });

  app.post("/token", async (c) => {
    const form = await c.req.parseBody();
    const clientId = field(form, "client_id");
    const refuse = (error: string) =>
      c.json({ error }, 400, { "Cache-Control": "no-store" });

    if (form.grant_type === "authorization_code") {
      const code = sealer.open<Code>("code", field(form, "code"));
      const challenge = createHash("sha256")
        .update(field(form, "code_verifier"))
        .digest("base64url");
      if (
        code === undefined ||
        usedCodes.has(code.id) ||
        code.clientId !== clientId ||
        code.redirect !== field(form, "redirect_uri") ||
        code.challenge !== challenge
      )
        return refuse("invalid_grant");
      const now = Date.now();
      for (const [id, until] of usedCodes)
        if (until < now) usedCodes.delete(id);
      usedCodes.set(code.id, now + CODE_TTL);
      return issue(c, code.session, clientId);
    }

    if (form.grant_type === "refresh_token") {
      const refresh = sealer.open<Refresh>(
        "refresh",
        field(form, "refresh_token")
      );
      if (!refresh?.token || refresh.clientId !== clientId)
        return refuse("invalid_grant");
      try {
        const session = await refreshOnce(refresh.token);
        return issue(c, session, clientId);
      } catch (error) {
        if (error instanceof ApiError && isInvalidGrant(error))
          return refuse("invalid_grant");
        return c.json({ error: "temporarily_unavailable" }, 503);
      }
    }
    return refuse("unsupported_grant_type");
  });

  // RFC 7009. Odłącza konto: unieważnia sesję w Koleo, bo serwer sam jej nie trzyma.
  app.post("/revoke", async (c) => {
    const token = field(await c.req.parseBody(), "token");
    const session = sealer.open<Session>("access", token);
    const refresh = sealer.open<Refresh>("refresh", token);
    try {
      const current = refresh?.token
        ? await refreshOnce(refresh.token)
        : session;
      await koleo.withSession(current).logout();
      if (refresh?.token) refreshes.delete(refresh.token);
    } catch (error) {
      if (
        !(error instanceof AuthError) &&
        !(error instanceof ApiError && isInvalidGrant(error))
      )
        return c.json({ error: "temporarily_unavailable" }, 503);
    }
    return c.body(null, 200);
  });

  return {
    challenge: `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
    routes: app,
    /** Klient Koleo osoby, do której należy token. */
    client: (token: string): Koleo | undefined => {
      const session = sealer.open<Session>("access", token);
      return session && koleo.withSession(session);
    },
  };
};
