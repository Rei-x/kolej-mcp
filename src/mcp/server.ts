import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { ALL_TOOLS } from "@/tools";

import { callTool, toMcpTool } from "./tool";
import type { AnyToolDefinition, ToolContext } from "./types";

const SERVER_INFO = {
  name: "kolej-mcp",
  version: "0.1.0",
};

// Tool definitions are frozen at module load — JSON-Schema generation is
// non-trivial work, so do it once and reuse the result on every tools/list.
const MCP_TOOL_LIST = ALL_TOOLS.map((tool: AnyToolDefinition) => ({
  mcp: toMcpTool(tool),
  tool,
}));
const TOOLS_BY_NAME: ReadonlyMap<string, (typeof ALL_TOOLS)[number]> = new Map(
  ALL_TOOLS.map((t) => [t.name, t])
);

const INSTRUCTIONS = `Polish rail, read-only: nothing here buys, changes or refunds tickets.
Trip with a seat: search_connections with check_seats=true. If a train shows 0 free seats, call seat_plan for it.
Seat numbers on one train: free_seats. Where a train stops: train_stops, with train_id and operating_day from search_connections or station_board.
Seats and tickets need a connection signed in to Koleo; without one those tools are not listed.
Times are Polish local time. Timetables are planned times without delays.`;

/**
 * Build a fresh MCP `Server` wired to all registered tools. The SDK only
 * supports one transport per Server instance, so callers construct one per
 * request — `app.ts` does this. The shared clients are reused across
 * builds, so per-request construction is cheap.
 */
export const buildServer = (ctx: ToolContext): Server => {
  const server = new Server(SERVER_INFO, {
    capabilities: { tools: {} },
    instructions: INSTRUCTIONS,
  });

  server.setRequestHandler(ListToolsRequestSchema, () =>
    Promise.resolve({
      tools: MCP_TOOL_LIST.filter(
        ({ tool }) => tool.available?.(ctx) ?? true
      ).map(({ mcp }) => mcp),
    })
  );

  server.setRequestHandler(CallToolRequestSchema, (req) => {
    const tool = TOOLS_BY_NAME.get(req.params.name);
    if (tool === undefined) {
      return Promise.resolve({
        content: [{ text: `Unknown tool: ${req.params.name}`, type: "text" }],
        isError: true,
      });
    }
    return callTool(tool, req.params.arguments, ctx);
  });

  return server;
};
