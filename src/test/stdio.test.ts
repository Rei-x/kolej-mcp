import { spawn } from "node:child_process";
import { once } from "node:events";

import { expect, it } from "vitest";

it("writes nothing but JSON-RPC to stdout", async () => {
  const child = spawn("bun", ["src/stdio.ts"], {
    env: { PATH: process.env.PATH },
    stdio: ["pipe", "pipe", "inherit"],
  });
  let out = "";
  child.stdout.setEncoding("utf-8");
  const answered = new Promise<void>((resolve) => {
    child.stdout.on("data", (chunk: string) => {
      out += chunk;
      if (out.includes('"id":3')) resolve();
    });
  });
  const send = (message: object) =>
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  send({
    id: 1,
    method: "initialize",
    params: {
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
      protocolVersion: "2025-06-18",
    },
  });
  send({ method: "notifications/initialized" });
  send({ id: 2, method: "tools/list" });
  await new Promise((resolve) => setTimeout(resolve, 200));
  send({ id: 3, method: "tools/call", params: { name: "disruptions" } });
  await Promise.race([answered, once(child, "exit")]);
  child.kill();

  const lines = out.trim().split("\n");
  expect(lines.map((l) => (JSON.parse(l) as { id: number }).id)).toEqual([
    1, 2, 3,
  ]);
});
