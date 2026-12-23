import type { Seat, SeatMap } from "./koleo-types.ts";

export interface SegmentSeats {
  from: string;
  to: string;
  free: Seat[];
}

export interface SeatRun {
  from: string;
  to: string;
  /** `null` oznacza odcinek, na którym nie ma żadnego wolnego miejsca. */
  seat: { carriage: string; seat: string } | null;
}

const keyOf = (s: Seat) => `${s.carriage_nr}/${s.seat_nr}`;

/** Typy z legendy mapy są zastrzeżone, np. dla osób na wózkach albo z rowerem. */
export function ordinaryFreeSeats(
  map: SeatMap,
  { bike = false }: { bike?: boolean } = {}
): Seat[] {
  const restricted = new Set(
    map.special_compartment_types
      .filter((t) => !(bike && t.icon === "bike"))
      .map((t) => t.id)
  );
  return map.seats.filter(
    (s) =>
      s.state === "FREE" && !restricted.has(s.special_compartment_type_id ?? -1)
  );
}

/** Układa trasę z najmniejszą liczbą przesiadek między miejscami. */
export function planSeats(segments: readonly SegmentSeats[]): SeatRun[] {
  const free = segments.map((s) => new Set(s.free.map(keyOf)));
  const runs: SeatRun[] = [];
  let i = 0;
  while (i < segments.length) {
    let best = "";
    let end = i;
    for (const key of free[i]!) {
      let j = i;
      while (j < segments.length && free[j]!.has(key)) j++;
      if (j > end) [best, end] = [key, j];
    }
    if (!best) {
      while (end < segments.length && free[end]!.size === 0) end++;
    }
    const [carriage, seat] = best.split("/");
    runs.push({
      from: segments[i]!.from,
      to: segments[end - 1]!.to,
      seat: best ? { carriage: carriage!, seat: seat! } : null,
    });
    i = end;
  }
  return runs;
}
