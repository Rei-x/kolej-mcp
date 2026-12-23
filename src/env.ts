import { z } from "zod";

import { Koleo } from "@/kolej/koleo";
import { Plk } from "@/kolej/plk";
import type { ToolContext } from "@/mcp/types";

export interface AppEnv {
  Bindings: {
    /** Backend credential accepted only through Authorization: Bearer. */
    MCP_AUTH_TOKEN?: string;
    MCP_DEV_MODE?: string;
    /** Nazwa na stronach w przeglądarce. */
    SERVER_NAME?: string;
    /** Kolor stron: odcień 0-360. */
    UI_HUE?: string;
    /** Język strony 404: "pl" albo "en". */
    UI_LANG?: string;
  };
}

const clientsSchema = z.record(
  z.url({ protocol: /^https$/ }),
  z.string().min(1)
);

const clientsFromEnv = (value?: string) => {
  if (!value) return undefined;
  try {
    return clientsSchema.parse(JSON.parse(value));
  } catch (error) {
    throw new Error(
      'OAUTH_CLIENTS must be JSON like {"https://app.example/callback":"Name"}.',
      { cause: error }
    );
  }
};

/** Logowanie kontem Koleo działa, gdy ustawione są obie zmienne. */
export const oauthFromEnv = (env = process.env) => {
  const { OAUTH_SECRET: secret, PUBLIC_URL: publicUrl } = env;
  if (!secret && !publicUrl) return undefined;
  if (!secret || secret.length < 32 || !publicUrl)
    throw new Error(
      "Set both PUBLIC_URL and OAUTH_SECRET (at least 32 characters)."
    );
  return { clients: clientsFromEnv(env.OAUTH_CLIENTS), publicUrl, secret };
};

export const contextFromEnv = (env = process.env): ToolContext => ({
  koleo: new Koleo({ email: env.KOLEO_EMAIL, password: env.KOLEO_PASSWORD }),
  plk: env.PLK_API_KEY ? new Plk({ apiKey: env.PLK_API_KEY }) : undefined,
});
