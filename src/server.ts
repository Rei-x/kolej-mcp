import { createApp } from "./app";
import { contextFromEnv, oauthFromEnv } from "./env";

const { MCP_AUTH_TOKEN, MCP_DEV_MODE, PORT, SERVER_NAME, UI_HUE, UI_LANG } =
  process.env;

if (!MCP_AUTH_TOKEN && !process.env.OAUTH_SECRET && MCP_DEV_MODE !== "true") {
  console.error("Set MCP_AUTH_TOKEN, or PUBLIC_URL and OAUTH_SECRET.");
  process.exit(1);
}

const app = createApp(contextFromEnv(), oauthFromEnv());
const server = Bun.serve({
  fetch: (req) =>
    app.fetch(req, {
      MCP_AUTH_TOKEN,
      MCP_DEV_MODE,
      SERVER_NAME,
      UI_HUE,
      UI_LANG,
    }),
  idleTimeout: 120,
  port: Number(PORT) || 3000,
});
console.log(`MCP server listening on :${server.port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    // Przerwane odświeżenie zgubiłoby nowy token Koleo, więc kończymy trwające zapytania.
    void Promise.race([server.stop(), Bun.sleep(8000)]).then(() =>
      process.exit(0)
    );
  });
}
