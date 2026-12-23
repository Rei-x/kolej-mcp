import { z } from "zod";

import { IC_PLACE } from "@/kolej/koleo";
import { fromWarsaw } from "@/kolej/time";

export const readOnly = (title: string) =>
  ({ openWorldHint: true, readOnlyHint: true, title }) as const;

export const station = z
  .string()
  .min(2)
  .describe("Station name, e.g. 'Gdańsk Główny'. Polish diacritics optional.");

const DATE_TIME =
  /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

export const when = z
  .string()
  .regex(
    DATE_TIME,
    "use YYYY-MM-DDTHH:mm in Polish local time, e.g. 2026-01-15T09:15"
  )
  .optional()
  .describe(
    "Only trains from this time on. Polish local time, YYYY-MM-DDTHH:mm; a departure copied from another tool also works, and a bare date means 00:00. Defaults to now."
  );

export const toDate = (value?: string): Date => {
  if (value === undefined) return new Date();
  if (/(Z|[+-]\d{2}:\d{2})$/.test(value) && value.length > 10)
    return new Date(value);
  const [day, time = "00:00"] = value.split(/[T ]/);
  return fromWarsaw(`${day}T${time.slice(0, 8)}`);
};

export const travelClass = z
  .enum(["1", "2"])
  .default("2")
  .describe("Travel class for seats.");

export const placeType = (cls: "1" | "2") =>
  cls === "1" ? IC_PLACE.class1 : IC_PLACE.class2;

/** Koleo podaje raz `15:23:00`, a raz `15:23:00.000`, a brak peronu jako "". */
export const time = (value: string | null) =>
  value?.replace(/\.\d+(?=[+Z-])/, "") ?? null;
export const orNull = (value: string | null) => value || null;
