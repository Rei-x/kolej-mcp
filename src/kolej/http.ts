export class ApiError extends Error {
  readonly status: number;
  readonly url: string;
  readonly body: unknown;
  constructor(status: number, url: string, body: unknown) {
    const detail = messageOf(body);
    super(
      `HTTP ${status} ${new URL(url).pathname}${detail ? `: ${detail}` : ""}`
    );
    this.name = "ApiError";
    this.status = status;
    this.url = url;
    this.body = body;
  }
}

export class AuthError extends ApiError {
  override name = "AuthError";
}

/**
 * Koleo na pewno unieważniło sesję i nie da się jej odświeżyć. Tylko ten błąd
 * pozwala usunąć zapisaną sesję, zwykłe 401 z dowolnego źródła nie wystarcza.
 */
export class SessionRejectedError extends AuthError {
  override name = "SessionRejectedError";
}

export type Query = Record<
  string,
  string | number | boolean | undefined | readonly (string | number)[]
>;

export interface RequestOptions {
  method?: string;
  query?: Query;
  json?: unknown;
  headers?: Record<string, string>;
}

export interface HttpOptions {
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  /** Ponowienia dla GET przy 429, 5xx i błędach sieci. */
  retries?: number;
}

export function messageOf(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const b = body as Record<string, unknown>;
  for (const key of ["error_description", "message", "error"]) {
    if (typeof b[key] === "string") return b[key];
  }
  return "";
}

export function buildUrl(
  base: string,
  path: string,
  query: Query = {}
): string {
  const url = new URL(base + path);
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value])
      url.searchParams.append(key, String(v));
  }
  return url.toString();
}

export class Http {
  private readonly base: string;
  private readonly options: HttpOptions;

  constructor(base: string, options: HttpOptions = {}) {
    this.base = base;
    this.options = options;
  }

  async request(path: string, req: RequestOptions = {}): Promise<Response> {
    const url = buildUrl(this.base, path, req.query);
    const method = req.method ?? "GET";
    const retries = method === "GET" ? (this.options.retries ?? 2) : 0;
    const doFetch = this.options.fetch ?? fetch;

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await doFetch(url, {
          method,
          headers: {
            Accept: "application/json",
            ...(req.json === undefined
              ? {}
              : { "Content-Type": "application/json" }),
            ...req.headers,
          },
          body: req.json === undefined ? undefined : JSON.stringify(req.json),
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 20_000),
        });
      } catch (error) {
        if (attempt >= retries) throw error;
        await sleep(500 * 2 ** attempt);
        continue;
      }
      if (res.ok) return res;
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const after = Number(res.headers.get("retry-after"));
        await res.body?.cancel();
        await sleep(
          after > 0 ? Math.min(after * 1000, 30_000) : 500 * 2 ** attempt
        );
        continue;
      }
      const text = await res.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {}
      throw new (res.status === 401 ? AuthError : ApiError)(
        res.status,
        url,
        body
      );
    }
  }

  async json<T>(path: string, req?: RequestOptions): Promise<T> {
    return (await (await this.request(path, req)).json()) as T;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
