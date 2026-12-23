import assert from "node:assert/strict";

import { test } from "vitest";

import {
  AuthError,
  fromWarsaw,
  Koleo,
  planSeats,
  Plk,
  SessionRejectedError,
  warsawLocal,
  type Seat,
} from "@/kolej/index.ts";
import { slugify } from "@/kolej/koleo.ts";

const seat = (id: string): Seat => {
  const [carriage_nr, seat_nr] = id.split("/") as [string, string];
  return {
    carriage_nr,
    seat_nr,
    state: "FREE",
    special_compartment_type_id: null,
    placement_id: null,
  };
};
const seg = (from: string, to: string, ...ids: string[]) => ({
  from,
  to,
  free: ids.map(seat),
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

test("planSeats wybiera najmniej przesiadek i pokazuje luki", () => {
  const plan = planSeats([
    seg("A", "B", "1/11", "2/20"),
    seg("B", "C", "2/20"),
    seg("C", "D"),
    seg("D", "E"),
    seg("E", "F", "3/5"),
  ]);
  assert.deepEqual(plan, [
    { from: "A", to: "C", seat: { carriage: "2", seat: "20" } },
    { from: "C", to: "E", seat: null },
    { from: "E", to: "F", seat: { carriage: "3", seat: "5" } },
  ]);
});

test("czas polski działa zimą i latem", () => {
  assert.equal(
    fromWarsaw("2026-01-15T09:15").toISOString(),
    "2026-01-15T08:15:00.000Z"
  );
  assert.equal(
    fromWarsaw("2026-07-01T10:05").toISOString(),
    "2026-07-01T08:05:00.000Z"
  );
  assert.equal(
    warsawLocal(new Date("2026-01-15T23:30:00Z")),
    "2026-01-16T00:30:00"
  );
});

test("slugify usuwa polskie znaki", () =>
  assert.equal(slugify(" Wrocław Główny "), "wroclaw-glowny"));

test("brak miejsc to wynik, a nie wyjątek", async () => {
  const k = new Koleo({
    fetch: async () => json({ status: "error", message: "Brak miejsc" }, 404),
  });
  assert.deepEqual(await k.price("x"), {
    available: false,
    reason: "Brak miejsc",
  });
});

test("równoległe 401 powodują jedno odświeżenie sesji", async () => {
  let refreshes = 0;
  const k = new Koleo({
    session: { accessToken: "old", refreshToken: "r" },
    fetch: async (url, init) => {
      if (String(url).endsWith("/oauth/token")) {
        refreshes++;
        return json({ access_token: "new", expires_in: 3600 });
      }
      const auth = new Headers(init?.headers).get("authorization");
      return auth === "Bearer new" ? json({ ok: true }) : json("", 401);
    },
  });
  await Promise.all([k.user(), k.activeOrders()]);
  assert.equal(refreshes, 1);
});

test("ponawia GET, ale nigdy POST", async () => {
  let gets = 0;
  let posts = 0;
  const k = new Koleo({
    fetch: async (_url, init) => {
      if (init?.method === "POST") return (posts++, json({}, 503));
      return ++gets < 2 ? json({}, 503) : json([]);
    },
  });
  await k.brands();
  await assert.rejects(k.login("a", "b"));
  assert.deepEqual([gets, posts], [2, 1]);
});

test("PLK zgłasza zły klucz jako AuthError", async () => {
  const p = new Plk({
    apiKey: "x",
    fetch: async () => json({ message: "Brak klucza" }, 401),
  });
  await assert.rejects(p.disruptions(), AuthError);
});

test("seatPlan najpierw szuka miejsca na całą trasę, potem na odcinkach", async () => {
  const at = (minutes: number) =>
    new Date(Date.now() + minutes * 60_000).toISOString();
  const all = [1, 2, 3].map((id) => ({
    station_id: id,
    arrival: at(id * 60),
    departure: at(id * 60 + 1),
  }));
  const free: Record<string, string[]> = { "1-2": ["10"], "2-3": ["20"] };
  const maps: string[] = [];
  const k = new Koleo({
    session: { accessToken: "t" },
    fetch: async (url, init) => {
      const { pathname } = new URL(url);
      if (pathname.endsWith("/stations"))
        return json(
          ["A", "B", "C"].map((name, i) => ({
            id: i + 1,
            name,
            name_slug: name.toLowerCase(),
          }))
        );
      if (pathname.endsWith("/search")) {
        const { start_id: a, end_id: b } = JSON.parse(String(init.body));
        const stops = all.slice(a - 1, b);
        const leg = {
          train_id: 7,
          train_nr: 70,
          departure: stops[0]!.departure,
          stops_in_leg: stops,
        };
        return json([{ uuid: `${a}-${b}`, legs: [leg] }]);
      }
      const section = /\d-\d/.exec(pathname)?.[0];
      if (section) return json({ connection_id: section.replace("-", "") });
      const key = [...pathname.split("/").at(-3)!].join("-");
      maps.push(key);
      return json({
        special_compartment_types: [],
        seats: (free[key] ?? []).map((nr) => seat(`1/${nr}`)),
      });
    },
  });
  assert.deepEqual(await k.seatPlan("A", "C", { nr: 70 }), [
    {
      from: "A",
      to: "B",
      seat: { carriage: "1", seat: "10" },
      departure: all[0]!.departure,
      arrival: all[1]!.arrival,
    },
    {
      from: "B",
      to: "C",
      seat: { carriage: "1", seat: "20" },
      departure: all[1]!.departure,
      arrival: all[2]!.arrival,
    },
  ]);
  free["1-3"] = ["30"];
  maps.length = 0;
  const [run] = await k.seatPlan("A", "C", { nr: 70 });
  assert.equal(run?.seat?.seat, "30");
  assert.deepEqual(maps, ["1-3"]);
});

test("sesja bez tokenu odświeżania działa do końca, potem jest odrzucona", async () => {
  let status = 200;
  const k = new Koleo({
    session: { accessToken: "t", expiresAt: Date.now() + 5000 },
    fetch: async () => json([], status),
  });
  assert.deepEqual(await k.activeOrders(), []);
  status = 401;
  await assert.rejects(k.activeOrders(), SessionRejectedError);
});
