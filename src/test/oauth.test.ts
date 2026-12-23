import { createHash } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "@/app";
import { oauthFromEnv } from "@/env";
import { Koleo } from "@/kolej/koleo";
import { Plk } from "@/kolej/plk";

const CAPY = "https://capy.ai/web/callbacks/mcp";
const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const params = {
  client_id: "client",
  code_challenge: challenge,
  code_challenge_method: "S256",
  redirect_uri: CAPY,
  response_type: "code",
  state: "a&b",
};

let revoked = false;
let grants: Record<string, string>[] = [];
const seen: (string | null)[] = [];
const fakeFetch = async (url: string, init: RequestInit) => {
  const path = new URL(url).pathname.replace("/v2/main", "");
  if (path === "/oauth/token") {
    const grant = JSON.parse(String(init.body)) as Record<string, string>;
    grants.push(grant);
    const ok =
      grant.password === "dobre" ||
      (!revoked && grant.refresh_token === "koleo-refresh-1");
    return ok
      ? Response.json({
          access_token: `koleo-access-${grants.length}`,
          expires_in: 1_209_600,
          refresh_token: `koleo-refresh-${grants.length}`,
        })
      : Response.json({ error: "invalid_grant" }, { status: 400 });
  }
  seen.push(new Headers(init.headers).get("authorization"));
  return revoked
    ? Response.json({}, { status: 401 })
    : Response.json([{ id: 7 }]);
};

let app: ReturnType<typeof createApp>;
const oauthOptions = () => ({
  publicUrl: "https://kolej.example",
  secret: "s".repeat(32),
});
const unauthorized = () => Response.json({}, { status: 401 });
const oauthError = (error: string) => Response.json({ error }, { status: 400 });
const renewed = () =>
  Response.json({
    access_token: "a",
    expires_in: 3600,
    refresh_token: "koleo-refresh-1",
  });
const offline = (): Response => {
  throw new TypeError("offline");
};
const start = () => {
  app = createApp(
    {
      koleo: new Koleo({
        email: "wlasciciel@example.com",
        fetch: fakeFetch,
        password: "dobre",
      }),
    },
    oauthOptions()
  );
};
beforeEach(() => {
  revoked = false;
  grants = [];
  seen.length = 0;
  start();
});

const post = (path: string, body: Record<string, string>) =>
  app.request(path, { body: new URLSearchParams(body), method: "POST" }, {});
const login = (password = "dobre", extra = {}) =>
  post("/authorize", {
    ...params,
    email: "ja@example.com",
    password,
    ...extra,
  });
const getCode = async () =>
  new URL((await login()).headers.get("location")!).searchParams.get("code")!;
const exchange = (code: string, extra = {}) =>
  post("/token", {
    client_id: "client",
    code,
    code_verifier: verifier,
    grant_type: "authorization_code",
    redirect_uri: CAPY,
    ...extra,
  });
interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}
const tokens = async () =>
  (await (await exchange(await getCode())).json()) as Tokens;
const callAs = (token: string | undefined, name: string, env = {}) =>
  app.request(
    "/mcp",
    {
      body: JSON.stringify({
        id: 1,
        jsonrpc: "2.0",
        method: "tools/call",
        params: {
          arguments: name === "station_board" ? { station: "Tarnów" } : {},
          name,
        },
      }),
      headers: {
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      method: "POST",
    },
    env
  );
const tickets = (token?: string, env = {}) => callAs(token, "my_tickets", env);

const codeOf = (res: Response) =>
  new URL(res.headers.get("location")!).searchParams.get("code")!;

describe("OAuth", () => {
  it("points clients at the login and registers only known ones", async () => {
    const res = await tickets();
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(
      "https://kolej.example/.well-known/oauth-protected-resource/mcp"
    );
    const register = async (uri: string) =>
      (
        await app.request("/register", {
          body: JSON.stringify({ redirect_uris: [uri] }),
          method: "POST",
        })
      ).status;
    expect(await register(CAPY)).toBe(201);
    expect(await register("http://localhost:4123/callback")).toBe(201);
    for (const uri of [
      "https://evil.example/cb",
      "https://capy.ai/web/callbacks/mcp/../x",
      "http://localhost@evil.example/",
      "javascript:alert(1)",
    ])
      expect(await register(uri)).toBe(400);
  });

  it("logs in with the visitor's own Koleo account", async () => {
    const res = await login();
    expect(res.status).toBe(303);
    const target = new URL(res.headers.get("location")!);
    expect(target.origin + target.pathname).toBe(CAPY);
    expect(target.searchParams.get("state")).toBe("a&b");
    const metadata = (await (
      await app.request("/.well-known/oauth-authorization-server")
    ).json()) as Record<string, unknown>;
    expect(metadata.authorization_response_iss_parameter_supported).toBe(true);
    expect(target.searchParams.get("iss")).toBe(metadata.issuer);
    const code = target.searchParams.get("code")!;
    const t = (await (await exchange(code)).json()) as Tokens;
    expect(JSON.stringify(t) + code).not.toContain("koleo-access");
    expect(t.expires_in).toBeGreaterThan(1_200_000);
    expect((await tickets(t.access_token)).status).toBe(200);
    expect(seen).toEqual(["Bearer koleo-access-1"]);
    expect(grants).toHaveLength(1);
    expect(grants[0]?.username).toBe("ja@example.com");
  });

  it("uses a code once and only with its verifier and client", async () => {
    const code = await getCode();
    for (const wrong of [
      { code_verifier: "x" },
      { client_id: "other" },
      { redirect_uri: "http://localhost/" },
    ])
      expect((await exchange(code, wrong)).status).toBe(400);
    expect((await exchange(code)).status).toBe(200);
    expect((await exchange(code)).status).toBe(400);
    expect((await tickets(code)).status).toBe(401);
  });

  it("refreshes through Koleo", async () => {
    const t = await tokens();
    const refresh = (client_id: string) =>
      post("/token", {
        client_id,
        grant_type: "refresh_token",
        refresh_token: t.refresh_token,
      });
    expect((await refresh("other")).status).toBe(400);
    const next = (await (await refresh("client")).json()) as Tokens;
    expect((await tickets(next.access_token)).status).toBe(200);
    expect(seen).toEqual(["Bearer koleo-access-2"]);
  });

  it("asks for a new login when Koleo drops the session, never using the server's account", async () => {
    const t = await tokens();
    revoked = true;
    const res = await tickets(t.access_token);
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("invalid_token");
    expect(grants).toHaveLength(1);
  });

  it("shows login errors, escapes input and stops guessing", async () => {
    const bad = await login("zle", { state: '"><script>' });
    expect(bad.status).toBe(400);
    const page = await bad.text();
    expect(page).toContain("Nieprawidłowy e-mail lub hasło");
    expect(page).not.toContain("<script>");
    expect(page).not.toContain("zle");
    for (let i = 0; i < 9; i++) await login("zle");
    expect((await login()).status).toBe(429);
  });

  it("refuses to show the form for an unknown application", async () => {
    const query = new URLSearchParams({
      ...params,
      redirect_uri: "https://evil.example/cb",
    });
    const res = await app.request(`/authorize?${query}`);
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("<form");
  });
});

it("signs the client out only when Koleo revoked the session", async () => {
  const t = await tokens();
  const html = () => new Response("<h1>Przerwa</h1>", { status: 502 });
  const refresh = () =>
    post("/token", {
      client_id: "client",
      grant_type: "refresh_token",
      refresh_token: t.refresh_token,
    });
  const failures: [() => Response, number][] = [
    [unauthorized, 503],
    [() => oauthError("invalid_client"), 503],
    [() => oauthError("invalid_request"), 503],
    [html, 503],
    [offline, 503],
    [() => oauthError("invalid_grant"), 400],
    [renewed, 200],
  ];
  for (const [token, status] of failures) {
    app = createApp(
      { koleo: new Koleo({ fetch: async () => token(), retries: 0 }) },
      oauthOptions()
    );
    expect([token.toString(), (await refresh()).status]).toEqual([
      token.toString(),
      status,
    ]);
  }

  for (const [data, status] of [
    [() => Response.json({}, { status: 403 }), 200],
    [html, 200],
    [offline, 200],
    [unauthorized, 401],
  ] as const) {
    app = createApp(
      { koleo: new Koleo({ fetch: async () => data(), retries: 0 }) },
      oauthOptions()
    );
    expect((await tickets(t.access_token)).status).toBe(status);
  }
  app = createApp(
    {
      koleo: new Koleo({ fetch: fakeFetch }),
      plk: new Plk({ apiKey: "k", fetch: async () => unauthorized() }),
    },
    oauthOptions()
  );
  expect((await callAs(t.access_token, "disruptions")).status).toBe(200);
});

describe("accounts of different people", () => {
  const PASSWORDS: Record<string, string> = {
    "ala@example.com": "haslo-ali-7391",
    "olek@example.com": "haslo-olka-5528",
  };
  const live = new Set<string>();
  let bodies: string[] = [];
  const koleoFetch = async (url: string, init: RequestInit) => {
    const { pathname } = new URL(url);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    const bearer = new Headers(init.headers).get("authorization")?.slice(7);
    if (pathname.endsWith("/oauth/token/revoke")) {
      live.delete(String(bearer).split(":")[1]!);
      return Response.json({});
    }
    if (pathname.endsWith("/oauth/token")) {
      const user = body.username ?? String(body.refresh_token).split(":")[1];
      const ok = body.username
        ? PASSWORDS[user] === body.password
        : live.has(user);
      if (!ok) return oauthError("invalid_grant");
      live.add(user);
      return Response.json({
        access_token: `access:${user}`,
        expires_in: 3600,
        refresh_token: `refresh:${user}`,
      });
    }
    const user = String(bearer).split(":")[1]!;
    return live.has(user)
      ? Response.json([{ owner: user }])
      : Response.json({}, { status: 401 });
  };
  const signIn = async (email: string) => {
    const res = await login(PASSWORDS[email], { email });
    const code = codeOf(res);
    const t = (await (await exchange(code)).json()) as Tokens;
    bodies.push(await res.text(), code, JSON.stringify(t));
    return t;
  };
  beforeEach(() => {
    live.clear();
    bodies = [];
    app = createApp(
      { koleo: new Koleo({ fetch: koleoFetch, retries: 0 }) },
      oauthOptions()
    );
  });

  it("shows everyone only their own tickets, also at the same time", async () => {
    const [ala, olek] = await Promise.all([
      signIn("ala@example.com"),
      signIn("olek@example.com"),
    ]);
    const seenBy = async (t: Tokens) => (await tickets(t.access_token)).text();
    const pages = await Promise.all(
      Array.from({ length: 10 }, (_, i) => seenBy(i % 2 ? olek : ala))
    );
    pages.forEach((page, i) => {
      expect(page).toContain(i % 2 ? "olek@" : "ala@");
      expect(page).not.toContain(i % 2 ? "ala@" : "olek@");
    });
  });

  it("disconnects one account without touching the other", async () => {
    const ala = await signIn("ala@example.com");
    const olek = await signIn("olek@example.com");
    expect((await post("/revoke", { token: ala.refresh_token })).status).toBe(
      200
    );
    expect((await tickets(ala.access_token)).status).toBe(401);
    expect((await tickets(olek.access_token)).status).toBe(200);
    expect((await post("/revoke", { token: olek.access_token })).status).toBe(
      200
    );
    expect((await tickets(olek.access_token)).status).toBe(401);
    expect((await post("/revoke", { token: "obcy" })).status).toBe(200);
  });

  it("disconnects also when the last refresh response was lost", async () => {
    let refreshes = 0;
    app = createApp(
      {
        koleo: new Koleo({
          fetch: async (url, init) => {
            const body = init.body ? JSON.parse(String(init.body)) : {};
            return body.grant_type === "refresh_token" && refreshes++
              ? oauthError("invalid_grant")
              : koleoFetch(url, init);
          },
          retries: 0,
        }),
      },
      oauthOptions()
    );
    const ala = await signIn("ala@example.com");
    const refresh = () =>
      post("/token", {
        client_id: "client",
        grant_type: "refresh_token",
        refresh_token: ala.refresh_token,
      });
    expect((await refresh()).status).toBe(200);
    expect((await post("/revoke", { token: ala.refresh_token })).status).toBe(
      200
    );
    expect(live.has("ala@example.com")).toBe(false);
    expect((await refresh()).status).toBe(400);
  });

  it("never repeats a password in logs, pages, tokens or errors", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map(
      (level) => vi.spyOn(console, level).mockImplementation(() => {})
    );
    const password = PASSWORDS["ala@example.com"]!;
    await signIn("ala@example.com");
    for (const respond of [
      () => oauthError("invalid_grant"),
      () => new Response("x", { status: 500 }),
      offline,
    ]) {
      app = createApp(
        { koleo: new Koleo({ fetch: async () => respond(), retries: 0 }) },
        oauthOptions()
      );
      const res = await login(password, { email: "ala@example.com" });
      bodies.push(await res.text(), JSON.stringify([...res.headers]));
    }
    const logged = JSON.stringify(logs.map((l) => l.mock.calls));
    for (const l of logs) l.mockRestore();
    expect(bodies.join() + logged).not.toContain(password);
    expect(bodies.join()).not.toContain("access:ala");
  });

  it("limits guesses per account even when another login succeeds", async () => {
    for (let i = 0; i < 10; i++) {
      await login("zgaduje", { email: "ala@example.com" });
      if (i < 9) await signIn("olek@example.com");
    }
    const res = await login(PASSWORDS["ala@example.com"], {
      email: "Ala@example.com",
    });
    expect(res.status).toBe(429);
  });
});

it("lists seats and tickets only when an account is connected", async () => {
  const names = async (target: ReturnType<typeof createApp>) => {
    const res = await target.request(
      "/mcp",
      {
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "tools/list" }),
        headers: {
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer static",
          "Content-Type": "application/json",
        },
        method: "POST",
      },
      { MCP_AUTH_TOKEN: "static" }
    );
    const { result } = (await res.json()) as {
      result: { tools: { name: string }[] };
    };
    return result.tools.map((t) => t.name);
  };
  const without = createApp({ koleo: new Koleo({ fetch: fakeFetch }) });
  expect(await names(without)).toEqual([
    "search_connections",
    "station_board",
    "train_stops",
  ]);
  expect(await names(app)).toContain("my_tickets");
});

it("lets in an extra application only by its exact callback address", async () => {
  const callback = "https://gateway.example/oauth/callback";
  const env = {
    OAUTH_CLIENTS: JSON.stringify({ [callback]: "Bramka" }),
    OAUTH_SECRET: "s".repeat(32),
    PUBLIC_URL: "https://kolej.example",
  };
  const page = (redirect_uri: string) =>
    app.request(
      `/authorize?${new URLSearchParams({ ...params, redirect_uri })}`
    );
  expect((await page(callback)).status).toBe(400);
  app = createApp(
    { koleo: new Koleo({ fetch: fakeFetch }) },
    oauthFromEnv(env)
  );
  const allowed = await page(callback);
  expect(allowed.status).toBe(200);
  expect(await allowed.text()).toContain("Bramka");
  expect((await page(`${callback}/x`)).status).toBe(400);
  expect((await page(CAPY)).status).toBe(200);
  for (const OAUTH_CLIENTS of ["nie json", '{"http://gateway.example/":"x"}'])
    expect(() => oauthFromEnv({ ...env, OAUTH_CLIENTS })).toThrow(
      "OAUTH_CLIENTS"
    );
});

describe("strony w przeglądarce", () => {
  const open = (path: string, env = {}) =>
    app.request(path, { headers: { Accept: "text/html" } }, env);

  it("keeps the login form fields and policy", async () => {
    const res = await open(`/authorize?${new URLSearchParams(params)}`);
    const page = await res.text();
    expect(res.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://capy.ai; frame-ancestors 'none'; base-uri 'none'"
    );
    expect(page).toContain('<form action="/authorize"');
    const names = [
      ...page.matchAll(/<input[^>]* name="([^"]+)"|<input name="([^"]+)"/g),
    ];
    expect(names.map((m) => m[1] ?? m[2]).sort()).toEqual(
      [...Object.keys(params), "email", "password"].sort()
    );
    expect(page).toContain('value="a&amp;b"');
    expect(page).not.toContain("<script");
  });

  it("shows a page for unknown addresses without repeating them", async () => {
    const res = await open("/tajny-token", { SERVER_NAME: "Pociągi" });
    const page = await res.text();
    expect(res.status).toBe(404);
    expect(page).toContain("Pociągi");
    expect(page).not.toContain("tajny-token");
    const other = await app.request("/tajny-token");
    expect([other.status, await other.text()]).toEqual([404, "404 Not Found"]);
  });
});

it("survives a lost refresh response and two refreshes at once", async () => {
  const valid = new Set(["r0"]);
  let granted = 0;
  let down = false;
  const koleo = new Koleo({
    fetch: async (_url, init) => {
      if (down) return new Response("x", { status: 502 });
      const body = JSON.parse(String(init.body)) as Record<string, string>;
      if (body.grant_type !== "password" && !valid.delete(body.refresh_token!))
        return oauthError("invalid_grant");
      const next = `r${++granted}`;
      valid.add(next);
      return Response.json({
        access_token: `a-${next}`,
        expires_in: 3600,
        refresh_token: next,
      });
    },
    retries: 0,
  });
  app = createApp({ koleo }, oauthOptions());
  const first = await tokens();
  const refresh = (refresh_token: string) =>
    post("/token", {
      client_id: "client",
      grant_type: "refresh_token",
      refresh_token,
    });

  down = true;
  expect((await refresh(first.refresh_token)).status).toBe(503);
  down = false;
  const both = await Promise.all([
    refresh(first.refresh_token),
    refresh(first.refresh_token),
  ]);
  expect(both.map((r) => r.status)).toEqual([200, 200]);
  const again = await refresh(first.refresh_token);
  expect(again.status).toBe(200);
  const next = (await again.json()) as Tokens;
  expect((await refresh(next.refresh_token)).status).toBe(200);

  vi.useFakeTimers({ now: Date.now() + 180_000, toFake: ["Date"] });
  expect((await refresh(first.refresh_token)).status).toBe(400);
  vi.useRealTimers();
});
