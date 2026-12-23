import type { AnyToolDefinition } from "@/mcp/types";

import { disruptions } from "./disruptions";
import { free_seats, my_tickets, seat_plan } from "./seats";
import { search_connections, station_board, train_stops } from "./timetable";

export const ALL_TOOLS = [
  search_connections,
  free_seats,
  seat_plan,
  station_board,
  train_stops,
  my_tickets,
  disruptions,
] as const satisfies readonly AnyToolDefinition[];
