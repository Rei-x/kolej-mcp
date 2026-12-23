import { Http, type HttpOptions, type Query } from "./http.ts";

export interface PlkStation {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
}

export interface TrainOperation {
  scheduleId: number;
  orderId: number;
  trainOrderId: number;
  operatingDate: string;
  trainStatus: string;
  stations: {
    stationId: number;
    plannedArrival: string | null;
    plannedDeparture: string | null;
    actualArrival: string | null;
    actualDeparture: string | null;
    arrivalDelayMinutes: number | null;
    departureDelayMinutes: number | null;
    isConfirmed: boolean;
    isCancelled: boolean;
  }[];
}

export interface Route {
  scheduleId: number;
  orderId: number;
  name: string | null;
  carrierCode: string;
  nationalNumber: string | null;
  commercialCategorySymbol: string;
  operatingDates: string[];
  stations: {
    stationId: number;
    orderNumber: number;
    arrivalTime: string | null;
    departureTime: string | null;
    departurePlatform: string | null;
    departureTrack: string | null;
  }[];
}

/** Pola za schematem `DisruptionDto` z OpenAPI v1.4.2. Poza id każde może nie przyjść. */
export interface Disruption {
  disruptionId: number;
  disruptionTypeCode?: string | null;
  startStationId?: number | null;
  endStationId?: number | null;
  message?: string | null;
  affectedRoutes?:
    | {
        scheduleId: number;
        orderId: number;
        operatingDate: string;
        stationId: number;
        sequenceNumber: number;
      }[]
    | null;
}

export interface Disruptions {
  /** Czas UTC. */
  generatedAt: string;
  disruptions?: Disruption[] | null;
  /** Kod typu -> nazwa. */
  disruptionTypes?: Record<string, string> | null;
  /** Id stacji -> nazwa. */
  stations?: Record<string, string> | null;
}

/** Oficjalne otwarte dane PKP PLK: wszyscy przewoźnicy, opóźnienia i utrudnienia. */
export class Plk {
  private readonly http: Http;
  private readonly apiKey: string;

  constructor(options: HttpOptions & { apiKey: string }) {
    this.apiKey = options.apiKey;
    this.http = new Http("https://pdp-api.plk-sa.pl/api/v1", options);
  }

  raw<T>(path: string, query?: Query): Promise<T> {
    return this.http.json<T>(path, {
      query,
      headers: { "X-API-Key": this.apiKey },
    });
  }

  stations = (
    query: { search?: string; page?: number; pageSize?: number } = {}
  ) =>
    this.raw<{
      stations: PlkStation[];
      totalCount: number;
      totalPages: number;
    }>("/dictionaries/stations", query);

  carriers = () => this.raw<unknown>("/dictionaries/carriers");

  schedules = (query: {
    dateFrom?: string;
    dateTo?: string;
    stations?: string;
    fromStations?: string;
    toStations?: string;
    carriersInclude?: string;
    fullRoute?: boolean;
    withCompositions?: boolean;
  }) => this.raw<{ routes: Route[] }>("/schedules", query);

  route = (scheduleId: number, orderId: number) =>
    this.raw<Route>(`/schedules/route/${scheduleId}/${orderId}`);

  operations = (
    query: {
      stations?: string;
      carriersInclude?: string;
      fullRoutes?: boolean;
      withPlanned?: boolean;
      page?: number;
      pageSize?: number;
    } = {}
  ) =>
    this.raw<{ trains: TrainOperation[]; stations: Record<string, unknown> }>(
      "/operations",
      query
    );

  trainOperation = (
    scheduleId: number,
    orderId: number,
    operatingDate: string
  ) =>
    this.raw<TrainOperation>(
      `/operations/train/${scheduleId}/${orderId}/${operatingDate}`
    );

  disruptions = (
    query: {
      dateFrom?: string;
      dateTo?: string;
      stations?: string;
      carriersInclude?: string;
    } = {}
  ) => this.raw<Disruptions>("/disruptions", query);
}
