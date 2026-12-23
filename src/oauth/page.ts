import { html, raw } from "hono/html";

const STYLE = `
:root{color-scheme:light dark;--bg:#f4f5f7;--card:#fff;--text:#16181d;--muted:#5d6470;--line:#cfd4dc;--accent:#1d4ed8;--error:#b42318}
@media(prefers-color-scheme:dark){:root{--bg:#111317;--card:#1b1e24;--text:#f1f3f6;--muted:#a3abb8;--line:#3a404b;--accent:#3b6cf0;--error:#ff8a80}}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,sans-serif}
main{width:100%;max-width:400px;padding:28px;background:var(--card);border-radius:16px}
h1{margin:0 0 6px;font-size:24px;line-height:1.25}
p{margin:0 0 16px;color:var(--muted)}
label{display:block;margin:0 0 14px;font-weight:600}
input{display:block;width:100%;margin-top:6px;padding:12px;font:inherit;color:inherit;background:transparent;border:1px solid var(--line);border-radius:10px}
button{width:100%;padding:13px;font:inherit;font-weight:600;color:#fff;background:var(--accent);border:0;border-radius:10px;cursor:pointer}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.error{padding:10px 12px;color:var(--error);border:1px solid currentColor;border-radius:10px}
details{margin-top:20px;color:var(--muted)}
summary{cursor:pointer;color:var(--text)}
details p{margin:10px 0 0}
a{color:inherit}
`;

const layout = (title: string, body: unknown) => html`<!doctype html>
  <html lang="pl">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width,initial-scale=1" />
      <title>${title}</title>
      <style>
        ${raw(STYLE)}
      </style>
    </head>
    <body>
      <main>${body}</main>
    </body>
  </html>`;

export const loginPage = (view: {
  params: Record<string, string>;
  returnTo: string;
  email?: string;
  error?: string;
}) =>
  layout(
    "Zaloguj się do Koleo",
    html`<h1>Zaloguj się do Koleo</h1>
      <p>
        ${view.returnTo} zobaczy wolne miejsca i Twoje bilety. Nie może niczego
        kupić ani zwrócić.
      </p>
      ${view.error ? html`<p class="error" role="alert">${view.error}</p>` : ""}
      <form method="post" action="/authorize">
        ${Object.entries(view.params).map(
          ([name, value]) =>
            html`<input type="hidden" name="${name}" value="${value}" />`
        )}
        <label
          >E-mail w Koleo
          <input
            type="email"
            name="email"
            autocomplete="username"
            required
            value="${view.email ?? ""}"
          />
        </label>
        <label
          >Hasło w Koleo
          <input
            type="password"
            name="password"
            autocomplete="current-password"
            required
          />
        </label>
        <button>Zaloguj się</button>
      </form>
      <details>
        <summary>Nie mam hasła do Koleo</summary>
        <p>
          <a
            href="https://koleo.pl/password/send"
            target="_blank"
            rel="noreferrer"
            >Ustaw hasło w Koleo</a
          >
          dla adresu swojego konta i wróć tutaj.
        </p>
      </details>
      <details>
        <summary>Co dzieje się z hasłem</summary>
        <p>
          Trafia do Koleo tylko w chwili logowania. Ten serwer go nie zapisuje.
          Żeby odłączyć konto, usuń połączenie w aplikacji.
        </p>
      </details>`
  );

export const errorPage = (message: string) =>
  layout(
    "Nie można się zalogować",
    html`<h1>Nie można się zalogować</h1>
      <p>${message}</p>`
  );
