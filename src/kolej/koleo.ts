import {
  ApiError,
  AuthError,
  Http,
  messageOf,
  type HttpOptions,
  type RequestOptions,
  SessionRejectedError,
} from "./http.ts";
import type {
  Brand,
  Carrier,
  Connection,
  Discount,
  Price,
  PriceQuote,
  Seat,
  SeatMap,
  Session,
  Station,
  TimetableEntry,
  TrainLeg,
  TrainTimetable,
} from "./koleo-types.ts";
import {
  ordinaryFreeSeats,
  planSeats,
  type SeatRun,
  type SegmentSeats,
} from "./seats.ts";
import { warsawDay, warsawLocal } from "./time.ts";

const WEB_CLIENT_ID =
  "83a8978d16b584621b9f9b2f7662a441f51ac39133d4441f34f08d0c79ad5042";

/** Typy miejsc w pociągach PKP Intercity. */
export const IC_PLACE = { class1: 4, class2: 5 } as const;

/** Ile odcinków sprawdzać naraz, żeby nie zasypać Koleo. */
export const SEAT_REQUESTS = 4;

export interface KoleoOptions extends HttpOptions {
  email?: string;
  password?: string;
  session?: Session;
  /** Wywoływane po każdym logowaniu i odświeżeniu, żeby zapisać sesję. */
  onSession?: (session: Session) => void | Promise<void>;
}

export interface SearchOptions {
  after?: Date;
  direct?: boolean;
  brandIds?: number[];
  minChangeMinutes?: number;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
}

export class Koleo {
  private readonly http: Http;
  private readonly options: KoleoOptions;
  private current?: Session;
  private pendingLogin?: Promise<Session>;
  private stationsCache?: Promise<Station[]>;
  private carriersCache?: Promise<Map<number, Carrier>>;

  constructor(options: KoleoOptions = {}) {
    this.options = options;
    this.current = options.session;
    this.http = new Http("https://api.koleo.pl/v2/main", options);
  }

  /** Klient innego konta. Nie zna hasła z konfiguracji, dzieli tylko listę stacji. */
  withSession(session?: Session, onSession?: KoleoOptions["onSession"]): Koleo {
    const { fetch, retries, timeoutMs } = this.options;
    const other = new Koleo({
      fetch,
      onSession,
      retries,
      session,
      timeoutMs,
    });
    other.stations = () => this.stations();
    other.carrierByBrand = () => this.carrierByBrand();
    return other;
  }

  /** Dowolny endpoint, także taki, dla którego nie ma jeszcze metody. */
  async raw<T>(
    path: string,
    req: RequestOptions & { auth?: boolean } = {}
  ): Promise<T> {
    const res = await this.send(path, req);
    return (await res.json()) as T;
  }

  private async send(
    path: string,
    req: RequestOptions & { auth?: boolean }
  ): Promise<Response> {
    const headers = {
      "X-KOLEO-Version": "2",
      "X-KOLEO-Client": "Nuxt-1",
      ...req.headers,
    };
    if (!req.auth) return this.http.request(path, { ...req, headers });
    const attempt = (s: Session) =>
      this.http.request(path, {
        ...req,
        headers: { ...headers, Authorization: `Bearer ${s.accessToken}` },
      });
    const session = await this.session();
    try {
      return await attempt(session);
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      if (!session.refreshToken && !this.options.password)
        throw new SessionRejectedError(error.status, error.url, error.body);
      return attempt(await this.renew(session));
    }
  }

  // Konto

  get hasAccount(): boolean {
    return Boolean(
      this.current || (this.options.email && this.options.password)
    );
  }

  async login(
    email = this.options.email,
    password = this.options.password
  ): Promise<Session> {
    if (!email || !password)
      throw new Error(
        "Ta operacja wymaga konta Koleo, a to połączenie go nie ma. Ponawianie nie pomoże: zaloguj się do Koleo w bezpośrednim połączeniu z serwerem albo ustaw KOLEO_EMAIL i KOLEO_PASSWORD."
      );
    return this.token({ grant_type: "password", username: email, password });
  }

  refresh(refreshToken: string): Promise<Session> {
    return this.token({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
    });
  }

  async logout(): Promise<void> {
    if (!this.current) return;
    await this.http.request("/oauth/token/revoke", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.current.accessToken}` },
      json: { token: this.current.accessToken, client_id: WEB_CLIENT_ID },
    });
    this.current = undefined;
  }

  private async session(): Promise<Session> {
    const s = this.current;
    if (!s) return this.once(() => this.login());
    const renewable = Boolean(s.refreshToken || this.options.password);
    if (renewable && s.expiresAt && s.expiresAt < Date.now() + 30_000)
      return this.renew(s);
    return s;
  }

  private renew(old: Session): Promise<Session> {
    if (this.current && this.current !== old)
      return Promise.resolve(this.current);
    return this.once(async () => {
      if (old.refreshToken) {
        try {
          return await this.refresh(old.refreshToken);
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          if (!this.options.password)
            throw isInvalidGrant(error)
              ? new SessionRejectedError(401, error.url, error.body)
              : error;
        }
      }
      return this.login();
    });
  }

  private once(run: () => Promise<Session>): Promise<Session> {
    this.pendingLogin ??= run().finally(() => (this.pendingLogin = undefined));
    return this.pendingLogin;
  }

  private async token(grant: Record<string, string>): Promise<Session> {
    const t = await this.http.json<TokenResponse>("/oauth/token", {
      method: "POST",
      json: { ...grant, client_id: WEB_CLIENT_ID },
    });
    this.current = {
      accessToken: t.access_token,
      refreshToken: t.refresh_token ?? grant.refresh_token,
      expiresAt: t.expires_in ? Date.now() + t.expires_in * 1000 : undefined,
    };
    await this.options.onSession?.(this.current);
    return this.current;
  }

  user = () => this.raw<Record<string, unknown>>("/user", { auth: true });
  activeOrders = () => this.raw<unknown>("/orders/active", { auth: true });
  pastOrders = (page = 1) =>
    this.raw<unknown>("/paginated_orders/inactive", {
      auth: true,
      query: { page },
    });
  order = (id: number) => this.raw<unknown>(`/orders/${id}`, { auth: true });

  async ticketPdf(orderId: number): Promise<Uint8Array> {
    const res = await this.send(`/orders/mobile/${orderId}.pdf`, {
      auth: true,
      headers: { Accept: "application/pdf" },
    });
    return new Uint8Array(await res.arrayBuffer());
  }

  // Słowniki

  stations(): Promise<Station[]> {
    this.stationsCache ??= this.raw<Station[]>("/stations").catch((error) => {
      this.stationsCache = undefined;
      throw error;
    });
    return this.stationsCache;
  }

  /** Szuka po id, slugu albo nazwie; polskie znaki i wielkość liter nie mają znaczenia. */
  async station(query: string | number): Promise<Station> {
    const all = await this.stations();
    if (typeof query === "number") {
      const byId = all.find((s) => s.id === query);
      if (byId) return byId;
      throw new Error(`Nie ma stacji o id ${query}`);
    }
    const slug = slugify(query);
    const exact = all.find((s) => s.name_slug === slug);
    if (exact) return exact;
    const best = all
      .filter((s) => s.name_slug.startsWith(slug))
      .sort((a, b) => b.hits - a.hits)[0];
    if (!best) {
      const similar = all
        .map((s) => ({ s, distance: editDistance(slug, s.name_slug) }))
        .sort((a, b) => a.distance - b.distance || b.s.hits - a.s.hits)
        .slice(0, 5)
        .map(({ s }) => s.name);
      throw new Error(
        `Nie znaleziono stacji „${query}”. Podobne: ${similar.join(", ")}.`
      );
    }
    return best;
  }

  /** Przewoźnik dla `commercial_brand_id`. */
  carrierByBrand(): Promise<Map<number, Carrier>> {
    this.carriersCache ??= Promise.all([this.brands(), this.carriers()])
      .then(([brands, carriers]) => {
        const byId = new Map(carriers.map((c) => [c.id, c]));
        return new Map(
          brands.flatMap((b) => {
            const carrier = byId.get(b.carrier_id);
            return carrier ? [[b.id, carrier] as const] : [];
          })
        );
      })
      .catch((error) => {
        this.carriersCache = undefined;
        throw error;
      });
    return this.carriersCache;
  }

  brands = () => this.raw<Brand[]>("/brands");
  carriers = () => this.raw<Carrier[]>("/carriers");
  discounts = () => this.raw<Discount[]>("/discounts");
  carriageTypes = () => this.raw<unknown[]>("/carriage_types");
  trainAttributes = () =>
    this.raw<{ id: number; name: string; short_name: string }[]>(
      "/train_attributes"
    );
  stationInfo = (slug: string) => this.raw<unknown>(`/station_info/${slug}`);

  // Rozkład

  async board(
    station: string | number,
    type: "departures" | "arrivals" = "departures",
    day = new Date()
  ) {
    const s = await this.station(station);
    if (s.is_group) {
      const members = (await this.stations())
        .filter(
          (m) => m.city === s.city && !m.is_group && m.transport_mode === "rail"
        )
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 8)
        .map((m) => m.name);
      throw new Error(
        `„${s.name}” to grupa stacji bez własnej tablicy. Podaj jedną z nich: ${members.join(", ")}.`
      );
    }
    return this.raw<TimetableEntry[]>(
      `/timetables/${s.id}/${warsawDay(day)}/${type}`
    );
  }

  trainTimetable = (trainId: number, operatingDay: string) =>
    this.raw<TrainTimetable>(`/train_timetable/${trainId}/${operatingDay}`);

  async search(
    from: string | number,
    to: string | number,
    options: SearchOptions = {}
  ): Promise<Connection[]> {
    const [a, b] = await Promise.all([this.station(from), this.station(to)]);
    return this.raw<Connection[]>("/eol_connections/search", {
      method: "POST",
      headers: { "accept-eol-response-version": "1" },
      json: {
        start_id: a.id,
        end_id: b.id,
        departure_after: warsawLocal(options.after ?? new Date()),
        only_direct: options.direct ?? false,
        ...(options.brandIds?.length
          ? { allowed_brands: options.brandIds }
          : {}),
        ...(options.minChangeMinutes === undefined
          ? {}
          : { minimum_change_duration: options.minChangeMinutes }),
      },
    });
  }

  // Ceny i miejsca

  /** Cena nie oznacza miejsca siedzącego: Koleo wycenia też bilety bez gwarancji miejsca. */
  async price(connection: Connection | string): Promise<Price> {
    const uuid = typeof connection === "string" ? connection : connection.uuid;
    try {
      const quote = await this.raw<PriceQuote>(
        `/eol_connections/${uuid}/price`
      );
      if (quote.purchasable) return { available: true, quote };
      return {
        available: false,
        reason: quote.purchasable_errors.map((e) => e.value).join("; "),
      };
    } catch (error) {
      if (error instanceof ApiError && error.status === 404)
        return { available: false, reason: messageOf(error.body) };
      throw error;
    }
  }

  async connectionId(connection: Connection | string): Promise<number> {
    const uuid = typeof connection === "string" ? connection : connection.uuid;
    const r = await this.raw<{ connection_id: number }>(
      `/eol_connections/${uuid}/connection_id`,
      { method: "PUT" }
    );
    return r.connection_id;
  }

  seatMap = (connectionId: number, trainNr: number, placeType: number) =>
    this.raw<SeatMap>(
      `/seats_availability/${connectionId}/${trainNr}/${placeType}`,
      { auth: true }
    );

  trainComposition = (
    connectionId: number,
    trainNr: number,
    placeType: number
  ) =>
    this.raw<unknown>(
      `/train_composition/${connectionId}/${trainNr}/${placeType}`,
      { auth: true }
    );

  /** Pomija miejsca dla wózków i opiekunów, a rowerowe dodaje tylko z `bike`. */
  async freeSeats(
    connection: Connection,
    placeType: number = IC_PLACE.class2,
    options: { bike?: boolean } = {}
  ): Promise<Seat[]> {
    const [leg, ...rest] = connection.legs.filter(isTrain);
    if (!leg || rest.length)
      throw new Error("freeSeats obsługuje połączenia bezpośrednie.");
    const map = await this.seatMap(
      await this.connectionId(connection),
      leg.train_nr,
      placeType
    );
    return ordinaryFreeSeats(map, options);
  }

  /** Wyszukuje bezpośredni pociąg po numerze, a gdy go nie ma, wymienia znalezione. */
  async directTrain(
    from: string | number,
    to: string | number,
    train: { nr: number; after?: Date }
  ): Promise<{ connection: Connection; leg: TrainLeg }> {
    const after = train.after ?? new Date();
    const found = (
      await this.search(from, to, { after, direct: true })
    ).flatMap((connection) => {
      const leg = connection.legs.find(isTrain);
      return leg ? [{ connection, leg }] : [];
    });
    const match = found.find(({ leg }) => leg.train_nr === train.nr);
    if (match) return match;
    const others = found
      .slice(0, 10)
      .map(({ leg }) => `${leg.train_nr} (${leg.departure.slice(0, 16)})`)
      .join(", ");
    throw new Error(
      `Nie ma bezpośredniego pociągu ${train.nr} z odjazdem po ${warsawLocal(after).slice(0, 16)}. ` +
        (others
          ? `Znalezione: ${others}. Podaj czas tuż przed odjazdem ze stacji początkowej.`
          : "Na tym odcinku nie znaleziono żadnych pociągów bezpośrednich.")
    );
  }

  /** Wolne miejsca w jednym pociągu, także gdy jest on częścią trasy z przesiadką. */
  async freeSeatsInLeg(
    leg: TrainLeg,
    placeType?: number,
    options?: { bike?: boolean }
  ): Promise<Seat[]> {
    return this.freeSeats(
      await this.section(
        leg.train_id,
        leg.origin_station_id,
        leg.destination_station_id,
        leg.departure
      ),
      placeType,
      options
    );
  }

  private async section(
    trainId: number,
    from: number,
    to: number,
    departure: string
  ): Promise<Connection> {
    const part = (
      await this.search(from, to, {
        after: new Date(new Date(departure).getTime() - 60_000),
        direct: true,
      })
    ).find((c) => c.legs.find(isTrain)?.train_id === trainId);
    if (part) return part;
    const [a, b] = await Promise.all([this.station(from), this.station(to)]);
    throw new Error(`Koleo nie zwróciło odcinka ${a.name} – ${b.name}.`);
  }

  /**
   * Szuka miejsca na całą trasę, a gdy go nie ma, sprawdza osobno każdy odcinek
   * między postojami i układa z nich trasę na siedząco.
   * Odcinki, z których pociąg już odjechał, są pomijane.
   */
  async seatPlan(
    from: string | number,
    to: string | number,
    train: { nr: number; after?: Date; placeType?: number; bike?: boolean }
  ): Promise<(SeatRun & { departure: string; arrival: string })[]> {
    const { connection, leg } = await this.directTrain(from, to, train);
    const stops = leg.stops_in_leg;
    const names = await Promise.all(
      stops.map(async (s) => (await this.station(s.station_id)).name)
    );
    const withTimes = (runs: SeatRun[]) =>
      runs.map((run) => ({
        ...run,
        departure: stops[names.indexOf(run.from)]!.departure,
        arrival: stops[names.indexOf(run.to)]!.arrival,
      }));
    const options = { bike: train.bike };
    const now = Date.now();
    if (new Date(leg.departure).getTime() > now) {
      const free = await this.freeSeats(connection, train.placeType, options);
      if (free.length)
        return withTimes(
          planSeats([{ from: names[0]!, to: names.at(-1)!, free }])
        );
    }
    const ahead = stops
      .slice(0, -1)
      .map((stop, i) => ({ stop, i }))
      .filter(({ stop }) => new Date(stop.departure).getTime() > now);
    const segments = await mapLimit(
      ahead,
      SEAT_REQUESTS,
      async ({ stop, i }): Promise<SegmentSeats> => ({
        from: names[i]!,
        to: names[i + 1]!,
        free: await this.freeSeats(
          await this.section(
            leg.train_id,
            stop.station_id,
            stops[i + 1]!.station_id,
            stop.departure
          ),
          train.placeType,
          options
        ),
      })
    );
    return withTimes(planSeats(segments));
  }
}

export const isInvalidGrant = ({ body }: ApiError) =>
  typeof body === "object" &&
  body !== null &&
  "error" in body &&
  body.error === "invalid_grant";

export const isTrain = (leg: Connection["legs"][number]): leg is TrainLeg =>
  leg.train_id !== undefined;

export const slugify = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replaceAll("ł", "l")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Jak `Promise.all(items.map(run))`, ale najwyżej `limit` naraz. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await run(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    row = next;
  }
  return row[b.length]!;
}
