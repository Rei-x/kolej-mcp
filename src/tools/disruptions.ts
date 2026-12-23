import { z } from "zod";

import { ApiError } from "@/kolej/http";
import { slugify } from "@/kolej/koleo";
import type { Disruptions, Plk } from "@/kolej/plk";
import { warsawDay, warsawLocal } from "@/kolej/time";
import { defineTool } from "@/mcp/tool";

import { readOnly } from "./shared";

/** Najniższy pakiet PLK to 100 zapytań na godzinę. */
const CACHE_MS = 300_000;
const cache = new WeakMap<
  Plk,
  Map<string, { until: number; data: Promise<Disruptions> }>
>();

const forDay = (plk: Plk, day: string): Promise<Disruptions> => {
  const days = cache.get(plk) ?? new Map();
  cache.set(plk, days);
  for (const [key, entry] of days)
    if (entry.until < Date.now()) days.delete(key);
  const cached = days.get(day);
  if (cached) return cached.data;
  const data = plk.disruptions({ dateFrom: day, dateTo: day });
  days.set(day, { data, until: Date.now() + CACHE_MS });
  data.catch(() => days.delete(day));
  return data;
};

/** Błąd PLK nie może wyglądać jak odrzucona sesja Koleo, bo ta zostałaby usunięta. */
const explain = (error: unknown): unknown => {
  if (!(error instanceof ApiError)) return error;
  const reason =
    error.status === 401 || error.status === 403
      ? "PKP PLK rejected the server's API key: it is wrong or not activated yet"
      : error.status === 429
        ? "The hourly or daily PKP PLK request limit is used up"
        : "PKP PLK open data failed";
  return new Error(`${reason} (${error.message}).`, { cause: error });
};

export const disruptions = defineTool({
  annotations: readOnly("Rail disruptions"),
  available: ({ plk }) => plk !== undefined,
  description:
    "Disruptions on the Polish railway network on one day, all carriers, from the official PKP PLK open data. Filter by station to keep the answer short. Does not give delays of single trains.",
  execute: async (args, { plk }) => {
    if (plk === undefined) {
      throw new Error(
        "Disruptions are not available on this server: PLK_API_KEY is not configured. Retrying will not help."
      );
    }
    const day = args.date ?? warsawDay(new Date());
    const data = await forDay(plk, day).catch((error: unknown) => {
      throw explain(error);
    });
    const nameOf = (id?: number | null) =>
      id === undefined || id === null
        ? null
        : (data.stations?.[id] ?? `station ${id}`);
    const wanted = args.station === undefined ? "" : slugify(args.station);
    const all = data.disruptions ?? [];
    const matching = all.filter(
      (d) =>
        !wanted ||
        [
          d.message ?? "",
          nameOf(d.startStationId) ?? "",
          nameOf(d.endStationId) ?? "",
          ...(d.affectedRoutes ?? []).map((r) => nameOf(r.stationId) ?? ""),
        ].some((text) => slugify(text).includes(wanted))
    );
    return {
      as_of: warsawLocal(new Date(data.generatedAt)),
      count: matching.length,
      date: day,
      disruptions: matching.slice(0, args.limit).map((d) => ({
        affected_trains: new Set(
          (d.affectedRoutes ?? []).map(
            (r) => `${r.scheduleId}/${r.orderId}/${r.operatingDate}`
          )
        ).size,
        from: nameOf(d.startStationId),
        message: d.message ?? null,
        to: nameOf(d.endStationId),
        type:
          data.disruptionTypes?.[d.disruptionTypeCode ?? ""] ??
          d.disruptionTypeCode ??
          null,
      })),
      source: "PKP Polskie Linie Kolejowe S.A.",
      total_in_poland: all.length,
    };
  },
  inputSchema: z.object({
    date: z.iso
      .date()
      .optional()
      .describe("Day, YYYY-MM-DD. Defaults to today in Poland."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(200)
      .default(20)
      .describe("How many to list. count is always complete."),
    station: z
      .string()
      .min(2)
      .optional()
      .describe(
        "Only disruptions that mention this station or affect trains there, e.g. 'Wrocław Główny'."
      ),
  }),
  name: "disruptions",
});
