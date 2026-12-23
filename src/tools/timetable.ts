import { z } from "zod";

import { ApiError, AuthError } from "@/kolej/http";
import { isTrain, mapLimit, SEAT_REQUESTS } from "@/kolej/koleo";
import type { Carrier, Connection } from "@/kolej/koleo-types";
import { warsawLocal } from "@/kolej/time";
import { defineTool } from "@/mcp/tool";

import {
  orNull,
  placeType,
  readOnly,
  station,
  time,
  toDate,
  travelClass,
  when,
} from "./shared";

/** FlixBus, KOLEO BUS, KM BUS, PKS. */
const BUS_BRANDS = new Set([64, 57, 62, 49]);
const usesBus = (c: Connection) =>
  c.legs.some((leg) => isTrain(leg) && BUS_BRANDS.has(leg.commercial_brand_id));

export const search_connections = defineTool({
  annotations: readOnly("Search train connections"),
  description:
    "Search train connections in Poland across carriers, with prices for one adult without discounts. A price does NOT mean a seat is available: PKP Intercity also sells tickets without a guaranteed seat. Set check_seats=true to get the number of free seats on every PKP Intercity train. For later connections, repeat with after set past the last departure.",
  execute: async (args, { koleo }) => {
    const all = await koleo.search(args.from, args.to, {
      after: toDate(args.after),
      direct: args.direct_only,
    });
    const found = args.include_buses ? all : all.filter((c) => !usesBus(c));
    const carriers = await koleo.carrierByBrand().catch((error: unknown) => {
      if (args.check_seats) throw error;
      return new Map<number, Carrier>();
    });
    const shown = found.slice(0, args.limit);
    const seats = new Map<object, { free_seats: number | null }>();
    if (args.check_seats) {
      const legs = shown
        .flatMap((c) => c.legs.filter(isTrain))
        .filter(
          (leg) => carriers.get(leg.commercial_brand_id)?.short_name === "IC"
        );
      await mapLimit(legs, SEAT_REQUESTS, async (leg) => {
        try {
          const free = await koleo.freeSeatsInLeg(leg, placeType(args.class));
          seats.set(leg, { free_seats: free.length });
        } catch (error) {
          if (!(error instanceof ApiError) || error instanceof AuthError)
            throw error;
          seats.set(leg, { free_seats: null });
        }
      });
    }
    return {
      connections: await Promise.all(
        shown.map(async (c) => {
          const price = await koleo.price(c).catch((error: unknown) => ({
            available: false as const,
            reason: `Price check failed: ${error instanceof Error ? error.message : String(error)}`,
          }));
          return {
            arrival: c.arrival,
            changes: c.changes,
            departure: c.departure,
            duration_min: c.duration,
            price_pln: price.available ? price.quote.price : null,
            trains: await Promise.all(
              c.legs.filter(isTrain).map(async (leg) => ({
                arrival: leg.arrival,
                carrier: carriers.get(leg.commercial_brand_id)?.name ?? null,
                departure: leg.departure,
                from: (await koleo.station(leg.origin_station_id)).name,
                operating_day: leg.operating_day,
                platform: orNull(leg.departure_platform),
                to: (await koleo.station(leg.destination_station_id)).name,
                track: orNull(leg.departure_track),
                train: leg.train_full_name,
                train_id: leg.train_id,
                train_nr: leg.train_nr,
                ...seats.get(leg),
              }))
            ),
            unavailable_reason: price.available ? null : price.reason,
          };
        })
      ),
      more_found: found.length - shown.length,
      ...(all.length > found.length
        ? { bus_connections_left_out: all.length - found.length }
        : {}),
      ...(all.length === 0
        ? {
            note: "Nothing found. The date may be past or beyond the published timetable, or there is no such connection.",
          }
        : {}),
    };
  },
  inputSchema: z.object({
    after: when,
    check_seats: z
      .boolean()
      .default(false)
      .describe(
        "Add free_seats, the number of free seats on that leg, to every PKP Intercity train (null when unknown). Slower, needs the connected Koleo account."
      ),
    class: travelClass,
    direct_only: z.boolean().default(false).describe("Only without changes."),
    from: station,
    include_buses: z
      .boolean()
      .default(false)
      .describe("Include connections that use a coach, e.g. FlixBus."),
    limit: z.number().int().min(1).max(10).default(5),
    to: station,
  }),
  name: "search_connections",
});

export const station_board = defineTool({
  annotations: readOnly("Station departures and arrivals"),
  description:
    "Planned departures or arrivals at a station, from the given time until the end of that day. For trains after midnight, ask again with after set to the next day. Does not include delays.",
  execute: async (args, { koleo }) => {
    const after = toDate(args.after);
    const { name } = await koleo.station(args.station);
    const board = await koleo.board(args.station, args.type, after);
    const timeOf = (t: (typeof board)[number]) =>
      args.type === "arrivals" ? t.arrival : t.departure;
    const upcoming = board.filter((t) => {
      const at = timeOf(t);
      return at !== null && new Date(at) >= after;
    });
    return {
      as_of: warsawLocal(after),
      more_today: Math.max(0, upcoming.length - args.limit),
      station: name,
      trains: upcoming.slice(0, args.limit).map((t) => ({
        operating_day: t.stations[0]?.operating_day,
        platform: orNull(t.platform),
        stations: t.stations.map((s) => s.name),
        time: time(timeOf(t)),
        track: orNull(t.track),
        train: t.train_full_name,
        train_id: t.stations[0]?.train_id,
      })),
    };
  },
  inputSchema: z.object({
    after: when,
    limit: z.number().int().min(1).max(100).default(20),
    station: station.describe(
      "One station, e.g. 'Warszawa Centralna', not a whole city. Polish diacritics optional."
    ),
    type: z
      .enum(["departures", "arrivals"])
      .default("departures")
      .describe(
        "stations in the result are destinations for departures and origins for arrivals."
      ),
  }),
  name: "station_board",
});

export const train_stops = defineTool({
  annotations: readOnly("Stops of a train"),
  description:
    "All stops of one train with planned times, platforms and tracks. Take train_id and operating_day from search_connections or station_board; train_id is not the number printed on a ticket.",
  execute: async (args, { koleo }) => {
    const t = await koleo.trainTimetable(args.train_id, args.operating_day);
    return {
      stops: await Promise.all(
        t.stops.map(async (s) => ({
          arrival: time(s.arrival),
          departure: time(s.departure),
          platform: orNull(s.platform),
          station: (await koleo.station(s.station_id)).name,
          track: orNull(s.track),
        }))
      ),
      train: t.train_full_name,
      train_nr: t.train_nr,
    };
  },
  inputSchema: z.object({
    operating_day: z.iso
      .date()
      .describe(
        "Day the train starts its run, YYYY-MM-DD. For a night train it can be the day before."
      ),
    train_id: z.number().int().describe("train_id, e.g. 178090884."),
  }),
  name: "train_stops",
});
