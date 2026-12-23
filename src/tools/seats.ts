import { z } from "zod";

import { ApiError, AuthError } from "@/kolej/http";
import type { Koleo } from "@/kolej/koleo";
import type { TrainLeg } from "@/kolej/koleo-types";
import { defineTool } from "@/mcp/tool";
import type { ToolContext } from "@/mcp/types";

import {
  placeType,
  readOnly,
  station,
  toDate,
  travelClass,
  when,
} from "./shared";

const PLACEMENT: Record<number, string> = {
  1: "window",
  2: "aisle",
  7: "middle",
};
const withAccount = ({ koleo }: ToolContext) => koleo.hasAccount;
const PKP_INTERCITY = "IC";

const input = z.object({
  after: when,
  bike_places: z
    .boolean()
    .default(false)
    .describe("Include bicycle places. Buying one requires a bicycle ticket."),
  class: travelClass,
  from: station.describe(
    "Station where the traveller boards, e.g. 'Gdańsk Główny'. Polish diacritics optional."
  ),
  to: station.describe(
    "Station where the traveller gets off. The train must run there without a change."
  ),
  train_nr: z
    .number()
    .int()
    .describe("train_nr from search_connections, e.g. 12345"),
});

/** Koleo ma mapy miejsc tylko dla PKP Intercity, a dla innych zwraca niejasny błąd. */
const explainNoSeatMap = async <T>(
  koleo: Koleo,
  findLeg: () => Promise<TrainLeg>,
  run: () => Promise<T>
): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof ApiError) || error instanceof AuthError) throw error;
    const leg = await findLeg();
    const carrier = (await koleo.carrierByBrand()).get(leg.commercial_brand_id);
    if (!carrier || carrier.short_name === PKP_INTERCITY) throw error;
    throw new Error(
      `Train ${leg.train_nr} is run by ${carrier.name}. Seats are known only for PKP Intercity trains.`,
      { cause: error }
    );
  }
};

export const free_seats = defineTool({
  annotations: readOnly("Free seats on a train"),
  available: withAccount,
  description:
    "Free seats (carriage and seat number) on one direct PKP Intercity train for the whole from-to section. count is the total, seats lists up to limit of them. Leaves out wheelchair and companion places. If count is 0, try seat_plan.",
  execute: async (args, { koleo }) => {
    const { connection, leg } = await koleo.directTrain(args.from, args.to, {
      after: toDate(args.after),
      nr: args.train_nr,
    });
    const all = await explainNoSeatMap(
      koleo,
      async () => leg,
      () =>
        koleo.freeSeats(connection, placeType(args.class), {
          bike: args.bike_places,
        })
    );
    const seats =
      args.carriage === undefined
        ? all
        : all.filter((s) => s.carriage_nr === args.carriage);
    const carriages: Record<string, number> = {};
    for (const s of all)
      carriages[s.carriage_nr] = (carriages[s.carriage_nr] ?? 0) + 1;
    return {
      count: seats.length,
      departure: connection.departure,
      free_by_carriage: carriages,
      seats: seats.slice(0, args.limit).map((s) => ({
        carriage: s.carriage_nr,
        placement: PLACEMENT[s.placement_id ?? 0] ?? null,
        seat: s.seat_nr,
      })),
      train: leg.train_full_name,
    };
  },
  inputSchema: input.extend({
    carriage: z
      .string()
      .optional()
      .describe("Only this carriage number, e.g. '12'."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(50)
      .describe("How many seats to list. count is always complete."),
  }),
  name: "free_seats",
});

export const seat_plan = defineTool({
  annotations: readOnly("Seat plan for a full train"),
  available: withAccount,
  description:
    "How to travel seated on one direct PKP Intercity train when free_seats finds nothing: checks every section between stops and returns the plan with the fewest seat changes, with the time of each change. seat=null means no free seat on that section. Works for a train already on its way: pass after earlier than its departure from the from station, and sections it has left are skipped. Can take several seconds.",
  execute: async (args, { koleo }) => {
    const train = {
      after: toDate(args.after),
      bike: args.bike_places,
      nr: args.train_nr,
      placeType: placeType(args.class),
    };
    const plan = await explainNoSeatMap(
      koleo,
      async () => (await koleo.directTrain(args.from, args.to, train)).leg,
      () => koleo.seatPlan(args.from, args.to, train)
    );
    return {
      plan,
      seated_all_the_way: plan.length > 0 && plan.every((r) => r.seat !== null),
      ...(plan.length
        ? {}
        : { note: "The train has already left every stop." }),
    };
  },
  inputSchema: input,
  name: "seat_plan",
});

export const my_tickets = defineTool({
  annotations: readOnly("My Koleo tickets"),
  available: withAccount,
  description:
    "Tickets on the connected Koleo account: active ones by default, or past ones with past=true. An empty list means none on Koleo; tickets bought elsewhere, e.g. in the PKP Intercity app, are not visible. Contains personal data.",
  execute: async (args, { koleo }) => ({
    tickets: await (args.past
      ? koleo.pastOrders(args.page)
      : koleo.activeOrders()),
  }),
  inputSchema: z.object({
    page: z
      .number()
      .int()
      .min(1)
      .default(1)
      .describe("Page of past tickets. Ignored for active ones."),
    past: z
      .boolean()
      .default(false)
      .describe("Past tickets instead of active."),
  }),
  name: "my_tickets",
});
