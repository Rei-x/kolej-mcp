import { raw } from "hono/html";

import {
  Alert,
  Button,
  ButtonLink,
  CardContent,
  Checkbox,
  Input,
  Label,
} from "./components";
import { consentScript } from "./consent-script";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Connection, Heading, render, Shell } from "./layout";
import type { Brand, Detail } from "./layout";

export type { Brand, Detail, IconName };

export interface LoginPage {
  title: string;
  /** Name of the app that asked for the login. */
  app?: string;
  description?: string;
  error?: string;
  form?: {
    action: string;
    submit: string;
    /** Sent back unchanged as hidden inputs. */
    hidden?: Record<string, string>;
    fields: {
      name: string;
      label: string;
      type?: "text" | "email" | "password";
      autocomplete?: string;
      value?: string;
    }[];
  };
  /** Links to other ways of signing in. */
  providers?: { href: string; label: string }[];
  details?: Detail[];
}

export interface ConsentPage {
  title: string;
  app: string;
  description?: string;
  form: {
    id: string;
    action: string;
    hidden?: Record<string, string>;
    /** Name shared by all permission checkboxes. */
    scopeName: string;
    groups: {
      name: string;
      icon?: IconName;
      scopes: { value: string; label: string; checked?: boolean }[];
    }[];
    /** Name of the field that carries "allow" or "deny". */
    decisionName: string;
    allow: string;
    deny: string;
    /** Shown while the decision is sent. */
    pending: string;
    /** Shown when sending fails without a message from the server. */
    failed: string;
  };
  note?: string;
  /** Small print under the buttons, for example the app's return address. */
  footnote?: string;
  /** The page's Content-Security-Policy must allow scripts with this nonce. */
  nonce: string;
}

export interface MessagePage {
  title: string;
  text: string;
  details?: Detail[];
}

const Hidden = (props: { values?: Record<string, string> }) => (
  <>
    {Object.entries(props.values ?? {}).map(([name, value]) => (
      <input name={name} type="hidden" value={value} />
    ))}
  </>
);

const loginPage = (brand: Brand, page: LoginPage) =>
  render(
    brand,
    page,
    <Shell details={page.details}>
      <Connection app={page.app} brand={brand} />
      <Heading title={page.title}>{page.description}</Heading>
      <CardContent class="flex flex-col gap-5">
        {page.error ? <Alert>{page.error}</Alert> : null}
        {page.form ? (
          <form
            action={page.form.action}
            class="flex flex-col gap-5"
            method="post"
          >
            <Hidden values={page.form.hidden} />
            {page.form.fields.map((field) => (
              <div class="flex flex-col gap-2">
                <Label class="text-sm font-medium" for={field.name}>
                  {field.label}
                </Label>
                <Input
                  autocomplete={field.autocomplete}
                  id={field.name}
                  name={field.name}
                  required
                  type={field.type ?? "text"}
                  value={field.value}
                />
              </div>
            ))}
            <Button>{page.form.submit}</Button>
          </form>
        ) : null}
        {page.providers?.map((provider, index) => (
          <ButtonLink
            href={provider.href}
            variant={index === 0 && !page.form ? "default" : "outline"}
          >
            {provider.label}
          </ButtonLink>
        ))}
      </CardContent>
    </Shell>
  );

const consentPage = (brand: Brand, page: ConsentPage) =>
  render(
    brand,
    { title: page.title, wide: true },
    <Shell>
      <Connection app={page.app} brand={brand} />
      <Heading title={page.title}>{page.description}</Heading>
      <CardContent>
        <form
          action={page.form.action}
          class="flex flex-col gap-5"
          data-decision={page.form.decisionName}
          data-failed={page.form.failed}
          data-pending={page.form.pending}
          id={page.form.id}
          method="post"
        >
          <Hidden values={page.form.hidden} />
          {page.form.groups.map((group) => (
            <fieldset class="rounded-lg border">
              <legend class="sr-only">{group.name}</legend>
              <div
                aria-hidden="true"
                class="flex items-center gap-2.5 border-b px-4 py-3 text-sm font-semibold"
              >
                <Icon class="size-4 text-primary" name={group.icon ?? "plug"} />
                {group.name}
              </div>
              <div class="divide-y">
                {group.scopes.map((scope) => (
                  <Label class="min-h-12 cursor-pointer gap-3 px-4 py-2.5 text-base leading-snug hover:bg-accent/50">
                    <Checkbox
                      checked={scope.checked}
                      name={page.form.scopeName}
                      value={scope.value}
                    />
                    {scope.label}
                  </Label>
                ))}
              </div>
            </fieldset>
          ))}
          {page.note ? (
            <p class="text-sm leading-relaxed text-muted-foreground">
              {page.note}
            </p>
          ) : null}
          <p
            class="text-sm font-medium empty:hidden data-[failed=true]:text-destructive"
            data-slot="consent-status"
            role="alert"
          />
          <div class="flex flex-col gap-3 sm:flex-row-reverse">
            <Button
              class="sm:flex-1"
              name={page.form.decisionName}
              type="button"
              value="allow"
            >
              {page.form.allow}
            </Button>
            <Button
              class="sm:flex-1"
              name={page.form.decisionName}
              type="button"
              value="deny"
              variant="outline"
            >
              {page.form.deny}
            </Button>
          </div>
          {page.footnote ? (
            <p class="text-center text-xs leading-relaxed wrap-anywhere text-muted-foreground">
              {page.footnote}
            </p>
          ) : null}
          <script nonce={page.nonce}>{raw(consentScript)}</script>
        </form>
      </CardContent>
    </Shell>
  );

const messagePage = (
  brand: Brand,
  page: MessagePage,
  tone: "error" | "success"
) =>
  render(
    brand,
    page,
    <Shell details={page.details}>
      <div class="flex justify-center">
        <span
          class={`flex size-13 items-center justify-center rounded-full ${
            tone === "error"
              ? "bg-destructive/10 text-destructive"
              : "bg-primary/10 text-primary"
          }`}
        >
          <Icon class="size-7" name={tone === "error" ? "cross" : "check"} />
        </span>
      </div>
      <Heading title={page.title}>{page.text}</Heading>
      <p class="flex items-center justify-center gap-2 px-6 text-sm text-muted-foreground">
        <Icon class="size-4" name={brand.icon ?? "plug"} />
        {brand.name}
      </p>
    </Shell>
  );

const NOT_FOUND = {
  en: {
    text: "This is an MCP server, not a website. To use it, add its address ending in /mcp to your AI app.",
    title: "There is no page here",
  },
  pl: {
    text: "To serwer MCP, a nie strona internetowa. Żeby z niego korzystać, dodaj jego adres zakończony na /mcp w swojej aplikacji AI.",
    title: "Tu nie ma strony",
  },
};

/** Brand with `SERVER_NAME`, `UI_LANG` and `UI_HUE` taking precedence. */
export const brandFromEnv = (
  env: { SERVER_NAME?: string; UI_HUE?: string; UI_LANG?: string } | undefined,
  defaults: Brand
): Brand => {
  const hue = Number.parseFloat(env?.UI_HUE ?? "");
  return {
    ...defaults,
    ...(env?.SERVER_NAME ? { name: env.SERVER_NAME } : {}),
    ...(env?.UI_LANG ? { lang: env.UI_LANG } : {}),
    ...(Number.isFinite(hue) ? { hue } : {}),
  };
};

/** Every page a person can see in the browser, as complete HTML documents. */
export const createPages = (brand: Brand) => ({
  consent: (page: ConsentPage) => consentPage(brand, page),
  error: (page: MessagePage) => messagePage(brand, page, "error"),
  login: (page: LoginPage) => loginPage(brand, page),
  /** Never shows the requested path, which may contain a token. */
  notFound: () =>
    messagePage(brand, NOT_FOUND[brand.lang === "pl" ? "pl" : "en"], "error"),
  success: (page: MessagePage) => messagePage(brand, page, "success"),
});

/** True for a page opened in a browser, false for API and MCP clients. */
export const wantsHtml = (request: Request): boolean =>
  request.headers.get("accept")?.includes("text/html") ?? false;
