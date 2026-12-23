import { describe, expect, it } from "vitest";

import { createApp } from "@/app";
import { Koleo } from "@/kolej/koleo";
import { Plk } from "@/kolej/plk";
import { callTool, toMcpTool } from "@/mcp/tool";
import { ALL_TOOLS } from "@/tools";

const stations = [
  {
    city: "Gdańsk",
    hits: 1,
    id: 1,
    name: "Gdańsk Główny",
    name_slug: "gdansk-glowny",
    transport_mode: "rail",
  },
  {
    city: "Gdańsk",
    id: 3,
    is_group: true,
    name: "Gdańsk",
    name_slug: "gdansk",
  },
  { hits: 1, id: 2, name: "Tarnów", name_slug: "tarnow" },
];
const connection = {
  arrival: "2026-01-15T14:20:00+01:00",
  changes: 0,
  departure: "2026-01-15T09:15:30+01:00",
  legs: [
    {
      destination_station_id: 2,
      origin_station_id: 1,
      train_id: 9,
      train_nr: 12_345,
      commercial_brand_id: 28,
      departure: "2026-01-15T09:15:30+01:00",
    },
  ],
  uuid: "u",
};
const coach = {
  ...connection,
  legs: [{ ...connection.legs[0], commercial_brand_id: 64, train_id: 10 }],
  uuid: "bus",
};
const routes: Record<string, unknown> = {
  "/brands": [
    { carrier_id: 3, id: 28 },
    { carrier_id: 18, id: 64 },
  ],
  "/carriers": [
    { id: 3, name: "PKP Intercity", short_name: "IC" },
    { id: 18, name: "FlixBus", short_name: "FlixBus" },
  ],
  "/eol_connections/search": [connection, coach],
  "/eol_connections/u/connection_id": { connection_id: 5 },
  "/seats_availability/5/12345/5": {
    seats: [
      { carriage_nr: "4", placement_id: 1, seat_nr: "21", state: "FREE" },
      { carriage_nr: "4", placement_id: 2, seat_nr: "22", state: "RESERVED" },
      {
        carriage_nr: "4",
        placement_id: 1,
        seat_nr: "31",
        special_compartment_type_id: 11,
        state: "FREE",
      },
    ],
    special_compartment_types: [{ icon: "bike", id: 11, name: "Rower" }],
  },
  "/stations": stations,
};
const fakeFetch = async (url: string) => {
  const body = routes[new URL(url).pathname.replace("/v2/main", "")];
  return Response.json(body ?? { message: "Brak miejsc" }, {
    status: body === undefined ? 404 : 200,
  });
};

const koleo = new Koleo({ fetch: fakeFetch, session: { accessToken: "t" } });
const app = createApp({ koleo });
const withPlk = (respond: (url: URL) => Response) =>
  createApp({
    koleo,
    plk: new Plk({
      apiKey: "k",
      fetch: async (url) => respond(new URL(url)),
      retries: 0,
    }),
  });
const env = { MCP_AUTH_TOKEN: "secret" };

const rpc = (
  method: string,
  params: unknown,
  token = "secret",
  bindings = env,
  target = app
) =>
  target.request(
    "/mcp",
    {
      body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
      headers: {
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
    },
    bindings
  );
const listTools = async (target: typeof app) => {
  const res = await rpc("tools/list", {}, "secret", env, target);
  const { result } = (await res.json()) as {
    result: {
      tools: { annotations: { readOnlyHint: boolean }; name: string }[];
    };
  };
  return result.tools;
};
const call = async (name: string, args: unknown, target = app) => {
  const res = await rpc(
    "tools/call",
    { arguments: args, name },
    "secret",
    env,
    target
  );
  const { result } = (await res.json()) as {
    result: { content: { text: string }[]; isError?: boolean };
  };
  return {
    error: result.isError === true,
    text: result.content[0]?.text ?? "",
  };
};
const trip = { after: "2026-01-15T10:00", from: "Gdansk Glowny", to: "Tarnów" };

describe("MCP", () => {
  it("rejects bad tokens and an unconfigured server", async () => {
    expect((await rpc("tools/list", {}, "wrong")).status).toBe(401);
    expect(
      (await rpc("tools/list", {}, "", { MCP_AUTH_TOKEN: "" })).status
    ).toBe(401);
  });

  it("lists only read-only tools", async () => {
    const tools = await listTools(withPlk(() => Response.json({})));
    expect(tools).toHaveLength(7);
    expect(tools.every((t) => t.annotations.readOnlyHint)).toBe(true);
  });

  it("keeps the names and parameters clients already use", () => {
    const required = (name: string, args: unknown) =>
      ALL_TOOLS.find((t) => t.name === name)?.inputSchema.safeParse(args)
        .success;
    const train = {
      after: "2026-01-15T10:00",
      bike_places: true,
      class: "1",
      from: "Gdańsk Główny",
      to: "Tarnów",
      train_nr: 12_345,
    };
    const { after, from, to, train_nr } = train;
    const calls: [string, unknown][] = [
      ["search_connections", { from, to }],
      ["search_connections", { after, direct_only: true, from, limit: 10, to }],
      ["free_seats", { from, to, train_nr }],
      ["free_seats", train],
      ["seat_plan", { from, to, train_nr }],
      ["seat_plan", train],
      ["station_board", { station: from }],
      ["station_board", { after, limit: 100, station: from, type: "arrivals" }],
      ["train_stops", { operating_day: "2026-01-15", train_id: 9 }],
      ["my_tickets", {}],
      ["my_tickets", { page: 2, past: true }],
      ["disruptions", {}],
    ];
    for (const [name, args] of calls)
      expect([name, required(name, args)]).toEqual([name, true]);
  });

  it("marks only parameters without a default as required", () => {
    const required = Object.fromEntries(
      ALL_TOOLS.map((t) => [t.name, toMcpTool(t).inputSchema.required ?? []])
    );
    expect(required).toEqual({
      disruptions: [],
      free_seats: ["from", "to", "train_nr"],
      my_tickets: [],
      search_connections: ["from", "to"],
      seat_plan: ["from", "to", "train_nr"],
      station_board: ["station"],
      train_stops: ["operating_day", "train_id"],
    });
  });

  it("hides disruptions without a PLK key but still explains the call", async () => {
    const names = (await listTools(app)).map((t) => t.name);
    expect(names).toHaveLength(6);
    expect(names).not.toContain("disruptions");
    expect((await call("disruptions", {})).text).toContain(
      "not available on this server"
    );
  });

  it("names the trains it found when the number is wrong", async () => {
    const { text } = await call("free_seats", { ...trip, train_nr: 1 });
    expect(text).toContain("12345");
  });

  it("accepts a departure copied from another tool", async () => {
    for (const after of [
      "2026-01-15T09:15:30+01:00",
      "2026-01-15 09:15",
      "2026-01-15",
    ])
      expect(
        (await call("free_seats", { ...trip, after, train_nr: 12_345 })).error
      ).toBe(false);
    expect(
      (await call("free_seats", { ...trip, after: "jutro", train_nr: 1 })).text
    ).toContain("YYYY-MM-DDTHH:mm");
  });

  it("counts free seats and leaves out coaches while searching", async () => {
    const { text } = await call("search_connections", {
      ...trip,
      check_seats: true,
    });
    const result = JSON.parse(text);
    expect(result.connections).toHaveLength(1);
    expect(result.bus_connections_left_out).toBe(1);
    expect(result.connections[0].trains[0]).toMatchObject({
      carrier: "PKP Intercity",
      free_seats: 1,
      train_nr: 12_345,
    });
    const all = await call("search_connections", {
      ...trip,
      include_buses: true,
    });
    expect(JSON.parse(all.text).connections).toHaveLength(2);
  });

  it("suggests stations for a typo and for a whole city", async () => {
    expect((await call("station_board", { station: "Tarnuw" })).text).toContain(
      "Tarnów"
    );
    expect((await call("station_board", { station: "Gdańsk" })).text).toContain(
      "Gdańsk Główny"
    );
  });

  it("returns only free seats anyone may take", async () => {
    const { text } = await call("free_seats", { ...trip, train_nr: 12_345 });
    expect(JSON.parse(text)).toMatchObject({
      count: 1,
      seats: [{ carriage: "4", placement: "window", seat: "21" }],
    });
  });

  it("adds bicycle places on request", async () => {
    const { text } = await call("free_seats", {
      ...trip,
      bike_places: true,
      train_nr: 12_345,
    });
    expect(JSON.parse(text).count).toBe(2);
  });

  it("reports a sold-out connection instead of failing", async () => {
    const { text } = await call("search_connections", trip);
    expect(JSON.parse(text).connections[0]).toMatchObject({
      price_pln: null,
      unavailable_reason: "Brak miejsc",
    });
  });

  it("returns tool errors to the model", async () => {
    expect((await call("disruptions", {})).error).toBe(true);
    expect((await call("free_seats", { ...trip, train_nr: 1 })).error).toBe(
      true
    );
  });
});

/** Kształt odpowiedzi za DisruptionResponseDto z https://pdp-api.plk-sa.pl/swagger/v1/swagger.json (v1.4.2). */
const plkBody = {
  dataVersion: "6f1c1f0e-0000-4000-8000-000000000000",
  disruptionTypes: { utr_32: "Awaria urządzeń" },
  disruptions: [
    {
      affectedRoutes: [1, 2].map((sequenceNumber) => ({
        operatingDate: "2026-01-15",
        orderId: 607_309_466,
        scheduleId: 2026,
        sequenceNumber,
        stationId: 33_506,
      })),
      disruptionId: 1,
      disruptionTypeCode: "utr_32",
      endStationId: 33_512,
      message: "Opóźnienia do 30 minut.",
      startStationId: 33_506,
    },
    { disruptionId: 2, disruptionTypeCode: "utr_99", message: null },
  ],
  generatedAt: "2026-01-15T10:30:00Z",
  stations: { 33506: "Wrocław Główny", 33512: "Oleśnica" },
};

describe("disruptions", () => {
  it("names stations and types and asks PLK once", async () => {
    const urls: string[] = [];
    const plk = withPlk((url) => {
      urls.push(url.pathname + url.search);
      return Response.json(plkBody);
    });
    const args = { date: "2026-01-15" };
    const all = JSON.parse((await call("disruptions", args, plk)).text);
    expect(all).toMatchObject({
      as_of: "2026-01-15T11:30:00",
      count: 2,
      disruptions: [
        {
          affected_trains: 1,
          from: "Wrocław Główny",
          message: "Opóźnienia do 30 minut.",
          to: "Oleśnica",
          type: "Awaria urządzeń",
        },
        { affected_trains: 0, from: null, to: null, type: "utr_99" },
      ],
    });
    const one = await call(
      "disruptions",
      { ...args, station: "olesnica" },
      plk
    );
    expect(JSON.parse(one.text)).toMatchObject({
      count: 1,
      total_in_poland: 2,
    });
    expect(urls).toEqual([
      "/api/v1/disruptions?dateFrom=2026-01-15&dateTo=2026-01-15",
    ]);
  });

  it("does not drop the Koleo session when PLK rejects its own key", async () => {
    let rejected = false;
    const result = await callTool(
      ALL_TOOLS.find((t) => t.name === "disruptions")!,
      {},
      {
        koleo,
        onSessionRejected: () => (rejected = true),
        plk: new Plk({
          apiKey: "bad",
          fetch: async () =>
            Response.json({ message: "Invalid API key." }, { status: 401 }),
        }),
      }
    );
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("not activated yet");
    expect(rejected).toBe(false);
  });
});
