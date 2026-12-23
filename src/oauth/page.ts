import type { AppEnv } from "@/env";
import { brandFromEnv, createPages } from "@/kit/ui";

/** Strony z nazwą, językiem i kolorem z konfiguracji. */
export const pagesFor = (env: AppEnv["Bindings"] | undefined) =>
  createPages(brandFromEnv(env, { icon: "train", lang: "pl", name: "Kolej" }));

type Pages = ReturnType<typeof pagesFor>;

export const loginPage = (
  pages: Pages,
  view: {
    params: Record<string, string>;
    returnTo: string;
    email?: string;
    error?: string;
  }
) =>
  pages.login({
    app: view.returnTo,
    description: `${view.returnTo} zobaczy wolne miejsca i Twoje bilety. Nie może niczego kupić ani zwrócić.`,
    details: [
      {
        link: {
          href: "https://koleo.pl/password/send",
          label: "Ustaw hasło w Koleo",
        },
        summary: "Nie mam hasła do Koleo",
        text: "Ustaw hasło dla adresu swojego konta i wróć tutaj.",
      },
      {
        summary: "Co dzieje się z hasłem",
        text: "Trafia do Koleo tylko w chwili logowania. Ten serwer go nie zapisuje. Żeby odłączyć konto, usuń połączenie w aplikacji.",
      },
    ],
    error: view.error,
    form: {
      action: "/authorize",
      fields: [
        {
          autocomplete: "username",
          label: "E-mail w Koleo",
          name: "email",
          type: "email",
          value: view.email ?? "",
        },
        {
          autocomplete: "current-password",
          label: "Hasło w Koleo",
          name: "password",
          type: "password",
        },
      ],
      hidden: view.params,
      submit: "Zaloguj się",
    },
    title: "Zaloguj się do Koleo",
  });

export const errorPage = (pages: Pages, text: string) =>
  pages.error({ text, title: "Nie można się zalogować" });
