// One device = one operating system process = one MQTT connection.
// It plays the small computer bolted to a machine, with three sensors wired to it.
import mqtt from "mqtt";
import { config, credentials } from "../shared/config.ts";
import { log } from "../shared/log.ts";
import {
  parseJson, SENSORS, topicFor, type Command, type Reading, type State, type Status,
} from "../shared/topics.ts";
import { SimulatedSensor } from "./sensors.ts";

const [line, machine] = process.argv.slice(2);
if (!line || !machine) throw new Error("Usage: node simulator/device.ts <line> <machine>");

const name = `${line}/${machine}`;
const statusTopic = topicFor(line, machine, "status");
const sensors = SENSORS.map((sensor) => ({ sensor, source: new SimulatedSensor(sensor) }));
let state: State = { state: "running" };

const lastWill: Status = { online: false, reason: "last-will" };

const client = mqtt.connect(config.mqttUrl, {
  ...credentials("device"),
  protocolVersion: 5,
  clientId: `device-${line}-${machine}`,
  keepalive: config.keepAliveSeconds,
  // Clean session: a "stop" must not wait in a queue and fire hours later when the device returns
  clean: true,
  reconnectPeriod: 1000,
  // Old readings are useless after a reconnect, so do not buffer them
  queueQoSZero: false,
  // We hand this message to the broker now. The broker publishes it only if we vanish.
  will: { topic: statusTopic, payload: Buffer.from(JSON.stringify(lastWill)), qos: 1, retain: true },
});

function publishState(): void {
  client.publish(topicFor(line, machine, "state"), JSON.stringify(state), { qos: 1, retain: true });
}

client.on("connect", () => {
  // Runs on every reconnect too, so it also replaces an old "offline" left by the Last Will
  const online: Status = { online: true, reason: "connected" };
  client.publish(statusTopic, JSON.stringify(online), { qos: 1, retain: true });
  publishState();
  client.subscribe(topicFor(line, machine, "cmd"), { qos: 2 });
});

client.on("message", (_topic, payload) => {
  const command = parseJson<Command>(payload);
  if (command?.action !== "stop" && command?.action !== "start") return;
  state = { state: command.action === "stop" ? "stopped" : "running", commandId: command.id };
  log("DEVICE", `${name} received "${command.action}" (QoS 2), machine is now ${state.state}`);
  // This is the real end-to-end confirmation. QoS only covers each hop to or from the broker.
  publishState();
});

client.on("error", (error) => log("DEVICE", `${name} connection error: ${error.message}`));

setInterval(() => {
  if (!client.connected) return;
  for (const { sensor, source } of sensors) {
    const reading: Reading = { value: source.next(state.state === "running"), ts: Date.now() };
    // QoS 0: if one reading is lost, the next one comes soon.
    // Retained: a new dashboard sees the last value without waiting.
    client.publish(topicFor(line, machine, sensor), JSON.stringify(reading), { qos: 0, retain: true });
  }
}, config.readingIntervalMs);

// The supervisor asks for a temperature spike when you press "Overheat"
process.on("message", (message) => {
  if (message === "overheat") sensors.find((s) => s.sensor === "temperature")?.source.startSpike();
});

// Polite exit: we say "offline" ourselves, then DISCONNECT. The broker throws the Last Will away.
process.on("SIGTERM", async () => {
  const goodbye: Status = { online: false, reason: "clean-shutdown" };
  if (client.connected) await client.publishAsync(statusTopic, JSON.stringify(goodbye), { qos: 1, retain: true });
  await client.endAsync(!client.connected);
  process.exit(0);
});
