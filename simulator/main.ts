// Supervisor: starts one process per machine and can break them on request.
// The small HTTP API plays the role of a person pulling a plug, so it does not use MQTT.
import { fork, type ChildProcess } from "node:child_process";
import express from "express";
import { config } from "../shared/config.ts";
import { log } from "../shared/log.ts";

const LINES = 4;
const MACHINES_PER_LINE = 4;
const HTTP_PORT = 4000;

const devices = new Map<string, ChildProcess>();
const frozen = new Set<string>();

function start(name: string): void {
  const child = fork(new URL("./device.ts", import.meta.url), name.split("/"));
  devices.set(name, child);
  child.on("exit", (code, signal) => {
    devices.delete(name);
    frozen.delete(name);
    if (signal !== "SIGKILL" && code !== 0) log("SIM", `${name} exited unexpectedly (code ${code})`);
  });
}

const actions: Record<string, (name: string, child?: ChildProcess) => string> = {
  // SIGKILL cannot be caught, so the device has no chance to send DISCONNECT.
  kill: (name, child) => {
    if (!child) return "already dead";
    child.kill("SIGKILL");
    return `SIGKILL sent to ${name} (pid ${child.pid}), no MQTT DISCONNECT was sent`;
  },
  // SIGSTOP pauses the process but leaves its TCP connection open, like a device that hangs.
  // Only the keep-alive timeout can discover this.
  freeze: (name, child) => {
    if (!child) return "already dead";
    child.kill("SIGSTOP");
    frozen.add(name);
    return `SIGSTOP sent to ${name} (pid ${child.pid}), TCP is still open but the device is silent`;
  },
  restore: (name, child) => {
    if (!child) {
      start(name);
      return `${name} started again`;
    }
    child.kill("SIGCONT");
    frozen.delete(name);
    return `${name} resumed`;
  },
  overheat: (name, child) => {
    if (!child || frozen.has(name)) return "device is not running";
    child.send("overheat");
    return `${name} will report high temperature for a few readings`;
  },
};

for (let l = 1; l <= LINES; l++) {
  for (let m = 1; m <= MACHINES_PER_LINE; m++) start(`line${l}/machine${m}`);
}
const knownDevices = new Set(devices.keys());
log("SIM", `Started ${knownDevices.size} device processes with 3 sensors each = ${knownDevices.size * 3} sensors (SIMULATED DATA)`);
log("SIM", `One reading per sensor every ${config.readingIntervalMs} ms, keep-alive ${config.keepAliveSeconds} s`);

const app = express();
app.get("/health", (_req, res) => void res.json({ ok: true, processes: devices.size }));
app.post("/devices/:line/:machine/:action", (req, res) => {
  const name = `${req.params.line}/${req.params.machine}`;
  const action = Object.hasOwn(actions, req.params.action) ? actions[req.params.action] : undefined;
  if (!knownDevices.has(name) || !action) return void res.status(404).json({ error: "Unknown device or action" });
  const result = action(name, devices.get(name));
  log("DEMO", result);
  res.json({ result });
});
app.listen(HTTP_PORT);

process.on("SIGTERM", async () => {
  log("SIM", "Stopping all devices cleanly, so no Last Will will be sent");
  await Promise.all([...devices.values()].map((child) => new Promise((done) => {
    child.once("exit", done);
    child.kill("SIGCONT"); // a frozen process cannot handle SIGTERM
    child.kill("SIGTERM");
  })));
  process.exit(0);
});
