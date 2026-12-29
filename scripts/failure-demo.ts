// The failure demo as one command. All times printed here are measured during this run.
//   docker compose exec simulator node scripts/failure-demo.ts kill line1/machine3
//   docker compose exec simulator node scripts/failure-demo.ts freeze line1/machine3
//   docker compose exec simulator node scripts/failure-demo.ts restore line1/machine3
import mqtt from "mqtt";
import { config, credentials } from "../shared/config.ts";
import { log } from "../shared/log.ts";
import { parseJson, type Status } from "../shared/topics.ts";

const [action = "kill", device = "line1/machine3"] = process.argv.slice(2);
const statusTopic = `factory/${device}/status`;

async function controlDevice(what: string): Promise<void> {
  const reply = await fetch(`${config.simulatorUrl}/devices/${device}/${what}`, { method: "POST" });
  const body = (await reply.json()) as { result?: string; error?: string };
  if (!reply.ok) throw new Error(body.error);
  log("DEMO", body.result ?? "");
}

const connect = () => mqtt.connectAsync(config.mqttUrl, { ...credentials("dashboard"), protocolVersion: 5 });

if (action === "restore") {
  await controlDevice("restore");
  process.exit(0);
}
if (action !== "kill" && action !== "freeze") throw new Error("Use kill, freeze or restore");

// Part 1: break the device and wait for the broker to publish its Last Will
const watcher = await connect();
let brokenAt = 0;
const lastWill = new Promise<void>((resolve) => {
  watcher.on("message", (_topic, payload) => {
    const status = parseJson<Status>(payload);
    if (brokenAt === 0 || status?.reason !== "last-will") return;
    log("LWT", `Broker published ${payload} on ${statusTopic}, ${Math.round(performance.now() - brokenAt)} ms after "${action}"`);
    resolve();
  });
});
await watcher.subscribeAsync(statusTopic, { qos: 1 });
if (action === "freeze") log("DEMO", `Keep-alive is ${config.keepAliveSeconds} s, the broker waits 1.5 times that`);
brokenAt = performance.now();
await controlDevice(action);
const timeout = setTimeout(() => {
  log("DEMO", "No Last Will arrived. Is the device already offline? Try: restore");
  process.exit(1);
}, config.keepAliveSeconds * 1500 + 10_000);
await lastWill;
clearTimeout(timeout);
await watcher.endAsync();

// Part 2: a brand new client joins late and still gets the last state at once
const newcomer = await connect();
let retained = 0;
let lastRetainedAt = 0;
const subscribedAt = performance.now();
newcomer.on("message", (topic, payload, packet) => {
  if (!packet.retain) return;
  retained++;
  lastRetainedAt = performance.now();
  if (topic === statusTopic) log("RETAINED", `New client already knows: ${topic} = ${payload}`);
});
await newcomer.subscribeAsync("factory/#", { qos: 1 });
await new Promise((resolve) => setTimeout(resolve, 1000));
log("RETAINED", `New client got ${retained} retained messages in ${Math.round(lastRetainedAt - subscribedAt)} ms`);
await newcomer.endAsync();
