#!/usr/bin/env bun
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { contextFromEnv } from "./env";
import { buildServer } from "./mcp/server";

// Stdout należy do protokołu, więc przypadkowy log idzie na stderr.
console.log = console.info = console.debug = console.error;

await buildServer(contextFromEnv()).connect(new StdioServerTransport());
