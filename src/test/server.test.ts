import { spawn } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";

import { expect, it } from "vitest";

it("finishes a request in progress before it stops", async () => {
  const child = spawn("bun", ["src/server.ts"], {
    env: {
      OAUTH_SECRET: "s".repeat(32),
      PATH: process.env.PATH,
      PORT: "39417",
      PUBLIC_URL: "https://kolej.example",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  await once(child.stdout, "data");

  const body = "grant_type=refresh_token&refresh_token=x&client_id=c";
  const req = request({
    agent: false,
    headers: {
      "Content-Length": body.length,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    method: "POST",
    path: "/token",
    port: 39_417,
  });
  const answered = once(req, "response");
  req.write(body.slice(0, 10));
  await new Promise((resolve) => setTimeout(resolve, 200));
  child.kill("SIGTERM");
  await new Promise((resolve) => setTimeout(resolve, 200));
  req.end(body.slice(10));

  const [response] = (await answered) as [{ statusCode: number }];
  expect(response.statusCode).toBe(400);
  expect((await exited)[0]).toBe(0);
});
