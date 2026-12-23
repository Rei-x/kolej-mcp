#!/usr/bin/env bun
import { parseArgs } from "node:util";

import { IC_PLACE, isTrain, Koleo } from "./kolej/koleo.ts";
import { fromWarsaw, warsawLocal } from "./kolej/time.ts";

const HELP = `bun run kolej szukaj <skąd> <dokąd> [--od RRRR-MM-DDTgg:mm] [--bezposrednie]
bun run kolej tablica <stacja>
bun run kolej miejsca <skąd> <dokąd> <numer pociągu> [--od RRRR-MM-DDTgg:mm] [--klasa 1|2]

--json    surowe dane
miejsca wymaga KOLEO_EMAIL i KOLEO_PASSWORD`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    od: { type: "string" },
    klasa: { type: "string", default: "2" },
    bezposrednie: { type: "boolean", default: false },
    json: { type: "boolean", default: false },
  },
});
const [command, a, b, nr] = positionals;
const after = values.od ? fromWarsaw(values.od) : new Date();
const koleo = new Koleo({
  email: process.env.KOLEO_EMAIL,
  password: process.env.KOLEO_PASSWORD,
});
const hm = (iso: string | Date) => warsawLocal(new Date(iso)).slice(11, 16);
const print = (data: unknown, lines: () => string[]) =>
  console.log(
    values.json
      ? JSON.stringify(data, null, 2)
      : lines().join("\n") || "Brak wyników."
  );

try {
  if (command === "szukaj" && a && b) {
    const found = await koleo.search(a, b, {
      after,
      direct: values.bezposrednie,
    });
    const rows = await Promise.all(
      found.map(async (c) => ({ connection: c, price: await koleo.price(c) }))
    );
    print(rows, () =>
      rows.map(({ connection: c, price }) => {
        const trains = c.legs
          .filter(isTrain)
          .map((l) => l.train_full_name)
          .join(" + ");
        const cost = price.available ? `${price.quote.price} zł` : price.reason;
        return `${hm(c.departure)}–${hm(c.arrival)}  ${trains}  ${cost}`;
      })
    );
  } else if (command === "tablica" && a) {
    const board = await koleo.board(a);
    const next = board.filter(
      (t) => t.departure && new Date(t.departure) >= after
    );
    print(next, () =>
      next.map(
        (t) =>
          `${hm(t.departure!)}  ${t.train_full_name}  ${t.stations[0]?.name ?? ""}  peron ${t.platform ?? "?"}`
      )
    );
  } else if (command === "miejsca" && a && b && nr) {
    const placeType = values.klasa === "1" ? IC_PLACE.class1 : IC_PLACE.class2;
    const plan = await koleo.seatPlan(a, b, {
      nr: Number(nr),
      after,
      placeType,
    });
    print(plan, () =>
      plan.map(
        (r) =>
          `${r.from} – ${r.to}: ${r.seat ? `wagon ${r.seat.carriage}, miejsce ${r.seat.seat}` : "brak miejsc"}`
      )
    );
  } else {
    console.log(HELP);
    process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
