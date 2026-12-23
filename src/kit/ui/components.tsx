// Adapted from shadcn/ui (https://ui.shadcn.com, MIT License) to hono/jsx, so
// that pages render on the server without React or client JavaScript.
import type { JSX } from "hono/jsx";

import { Icon } from "./icons";

type Props<T extends keyof JSX.IntrinsicElements> = Omit<
  JSX.IntrinsicElements[T],
  "class"
> & { class?: string };

/** Joins classes. It does not resolve conflicts, so only add, never override. */
const cn = (...classes: (string | undefined)[]) =>
  classes.filter((value) => value !== undefined).join(" ");

const BUTTON =
  "inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md px-6 text-base font-medium whitespace-nowrap transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50";
const BUTTON_VARIANTS = {
  default: "bg-primary text-primary-foreground hover:bg-primary/90",
  outline:
    "border border-input bg-card shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:hover:bg-input/50",
};
interface ButtonVariant {
  variant?: keyof typeof BUTTON_VARIANTS;
}

export const Button = ({
  class: className,
  variant = "default",
  ...props
}: Props<"button"> & ButtonVariant) => (
  <button
    class={cn(BUTTON, BUTTON_VARIANTS[variant], className)}
    data-slot="button"
    {...props}
  />
);

export const ButtonLink = ({
  class: className,
  variant = "default",
  ...props
}: Props<"a"> & ButtonVariant) => (
  <a
    class={cn(BUTTON, BUTTON_VARIANTS[variant], className)}
    data-slot="button"
    {...props}
  />
);

export const Card = ({ class: className, ...props }: Props<"div">) => (
  <div
    class={cn(
      "flex flex-col gap-7 overflow-hidden rounded-xl border bg-card pt-8 text-card-foreground shadow-lg",
      className
    )}
    data-slot="card"
    {...props}
  />
);

export const CardHeader = ({ class: className, ...props }: Props<"div">) => (
  <div
    class={cn("grid auto-rows-min items-start gap-2 px-6", className)}
    data-slot="card-header"
    {...props}
  />
);

export const CardTitle = ({ class: className, ...props }: Props<"h1">) => (
  <h1
    class={cn(
      "text-2xl leading-tight font-semibold tracking-tight text-balance",
      className
    )}
    data-slot="card-title"
    {...props}
  />
);

export const CardDescription = ({ class: className, ...props }: Props<"p">) => (
  <p
    class={cn(
      "text-base leading-relaxed text-pretty text-muted-foreground",
      className
    )}
    data-slot="card-description"
    {...props}
  />
);

export const CardContent = ({ class: className, ...props }: Props<"div">) => (
  <div class={cn("px-6", className)} data-slot="card-content" {...props} />
);

export const Input = ({ class: className, ...props }: Props<"input">) => (
  <input
    class={cn(
      "h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none selection:bg-primary selection:text-primary-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30",
      className
    )}
    data-slot="input"
    {...props}
  />
);

export const Label = ({ class: className, ...props }: Props<"label">) => (
  <label
    class={cn("flex items-center select-none", className)}
    data-slot="label"
    {...props}
  />
);

/** On a native input: the Radix checkbox cannot be toggled without JavaScript. */
export const Checkbox = ({ class: className, ...props }: Props<"input">) => (
  <span class="relative inline-flex size-5 shrink-0">
    <input
      class={cn(
        "peer size-5 cursor-pointer appearance-none rounded-[5px] border border-input shadow-xs transition-shadow outline-none checked:border-primary checked:bg-primary focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30 dark:checked:bg-primary",
        className
      )}
      data-slot="checkbox"
      type="checkbox"
      {...props}
    />
    <Icon
      class="pointer-events-none absolute inset-0 m-auto size-3.5 text-primary-foreground opacity-0 peer-checked:opacity-100"
      name="check"
      strokeWidth={3}
    />
  </span>
);

export const Alert = ({
  children,
  class: className,
  ...props
}: Props<"div">) => (
  <div
    class={cn(
      "flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive",
      className
    )}
    data-slot="alert"
    role="alert"
    {...props}
  >
    <Icon class="mt-0.5 size-4 shrink-0" name="alert" />
    <div>{children}</div>
  </div>
);
