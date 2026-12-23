import { raw } from "hono/html";
import type { Child } from "hono/jsx";

import { Card, CardDescription, CardHeader, CardTitle } from "./components";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import css from "./styles.gen";

export interface Brand {
  /** Name of the server, shown on every page. */
  name: string;
  icon?: IconName;
  /** Language of the texts you pass in. Defaults to "en". */
  lang?: string;
  /** Hue of the whole theme, 0-360. */
  hue?: number;
}

export interface Detail {
  summary: string;
  text: string;
  link?: { href: string; label: string };
}

export const Tile = (props: { children: Child; primary?: boolean }) => (
  <span
    class={`flex size-13 items-center justify-center rounded-xl text-xl font-semibold shadow-sm ${
      props.primary
        ? "bg-primary text-primary-foreground"
        : "border bg-card text-foreground"
    }`}
  >
    {props.children}
  </span>
);

/** The app asking for access, joined to the server it wants to reach. */
export const Connection = (props: { app?: string; brand: Brand }) => (
  <div aria-hidden="true" class="flex items-center justify-center gap-2.5">
    {props.app ? (
      <>
        <Tile>{props.app.charAt(0).toUpperCase()}</Tile>
        <span class="flex gap-1.5">
          <span class="size-1 rounded-full bg-muted-foreground/50" />
          <span class="size-1 rounded-full bg-muted-foreground/50" />
          <span class="size-1 rounded-full bg-muted-foreground/50" />
        </span>
      </>
    ) : null}
    <Tile primary>
      <Icon class="size-6" name={props.brand.icon ?? "plug"} />
    </Tile>
  </div>
);

export const Heading = (props: { children?: Child; title: string }) => (
  <CardHeader class="justify-items-center text-center">
    <CardTitle>{props.title}</CardTitle>
    {props.children ? (
      <CardDescription>{props.children}</CardDescription>
    ) : null}
  </CardHeader>
);

const Details = (props: { items: Detail[] }) => (
  <div class="divide-y border-t text-sm">
    {props.items.map((item) => (
      <details class="group px-6">
        <summary class="-mx-2 flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-md px-2 font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
          {item.summary}
          <Icon
            class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
            name="chevron"
          />
        </summary>
        <div class="pb-4 leading-relaxed text-muted-foreground">
          <p>{item.text}</p>
          {item.link ? (
            <a
              class="mt-2 inline-block font-medium text-primary underline underline-offset-4"
              href={item.link.href}
              rel="noreferrer"
              target="_blank"
            >
              {item.link.label}
            </a>
          ) : null}
        </div>
      </details>
    ))}
  </div>
);

export const Shell = (props: { children: Child; details?: Detail[] }) => (
  <Card class={props.details?.length ? undefined : "pb-8"}>
    {props.children}
    {props.details?.length ? <Details items={props.details} /> : null}
  </Card>
);

export const render = (
  brand: Brand,
  page: { title: string; wide?: boolean },
  children: Child
): string => {
  const hue = Number.isFinite(brand.hue) ? `:root{--hue:${brand.hue}}` : "";
  const html = (
    <html lang={brand.lang ?? "en"}>
      <head>
        <meta charset="utf-8" />
        <meta content="width=device-width,initial-scale=1" name="viewport" />
        <meta content="light dark" name="color-scheme" />
        <title>{page.title}</title>
        <style>{raw(css + hue)}</style>
      </head>
      <body>
        <main
          class={`mx-auto flex min-h-dvh w-full flex-col justify-center px-4 py-8 ${
            page.wide ? "max-w-lg" : "max-w-md"
          }`}
        >
          {children}
        </main>
      </body>
    </html>
  );
  return `<!doctype html>${String(html)}`;
};
