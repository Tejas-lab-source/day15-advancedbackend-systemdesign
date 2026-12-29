// The MQTT side of the backend: read everything, store it, raise alerts, send commands.
import { randomUUID } from "node:crypto";
import mqtt from "mqtt";
import { config, credentials } from "../shared/config.ts";
import { log } from "../shared/log.ts";
import {
  isSensor, parseJson, parseTopic, topicFor, UNITS,
  type Alert, type Command, type Reading, type Sensor, type State, type Status,
} from "../shared/topics.ts";
import { AlertDetector, LIMITS } from "./alerts.ts";
import type { Store } from "./store.ts";

export function startIngest(store: Store) {
  const detector = new AlertDetector();
  const online = new Map<string, boolean>();

  const client = mqtt.connect(config.mqttUrl, {
    ...credentials("ingest"),
    protocolVersion: 5,
    // Persistent session: fixed client ID + clean false + expiry time.
    // If this service restarts, the broker keeps its QoS 1 messages for up to one hour.
    clientId: "ingest-service",
    clean: false,
    properties: { sessionExpiryInterval: 3600 },
    keepalive: config.keepAliveSeconds,
    reconnectPeriod: 1000,
  });

  client.on("connect", ({ sessionPresent }) => {
    log("MQTT", `Connected to broker as "ingest" (session ${sessionPresent ? "resumed" : "new"})`);
    // "+" matches exactly one level, so these cover every line and every machine
    client.subscribe({
      "factory/+/+/temperature": { qos: 0 },
      "factory/+/+/vibration": { qos: 0 },
      "factory/+/+/pressure": { qos: 0 },
      "factory/+/+/status": { qos: 1 },
      "factory/+/+/state": { qos: 1 },
    }, (error) => {
      if (error) log("MQTT", `Subscribe failed: ${error.message}`);
      else log("MQTT", "Subscribed to factory/+/+/{temperature,vibration,pressure} QoS 0, {status,state} QoS 1");
    });
  });
  client.on("close", () => log("MQTT", "Connection to broker closed, will retry"));
  client.on("error", (error) => log("MQTT", `Error: ${error.message}`));

  client.on("message", (topic, payload, packet) => {
    const target = parseTopic(topic);
    if (!target) return;
    const { line, machine, channel } = target;

    if (isSensor(channel)) {
      // A retained reading is a copy of an old one that we already had the chance to store
      if (packet.retain) return;
      const reading = parseJson<Reading>(payload);
      if (typeof reading?.value === "number" && typeof reading.ts === "number") {
        handleReading(line, machine, channel, reading);
      }
    } else if (channel === "status") {
      const status = parseJson<Status>(payload);
      if (typeof status?.online === "boolean") handleStatus(line, machine, status);
    } else if (channel === "state" && !packet.retain) {
      const state = parseJson<State>(payload);
      if (state?.commandId) log("STATE", `${line}/${machine} confirms: ${state.state} (command ${state.commandId})`);
    }
  });

  function handleReading(line: string, machine: string, sensor: Sensor, reading: Reading): void {
    store.addReading(line, machine, sensor, reading);
    if (!detector.shouldAlert(`${line}/${machine}`, sensor, reading.value)) return;

    const alert: Alert = {
      id: randomUUID(), line, machine, sensor, value: reading.value, limit: LIMITS[sensor], ts: reading.ts,
    };
    store.addAlert(alert);
    // QoS 1 can deliver twice, so the id lets every receiver drop a copy.
    // Not retained: an alert is an event that happened, not the current state.
    client.publish(topicFor(line, machine, "alert"), JSON.stringify(alert), { qos: 1 });
    log("ALERT", `${line}/${machine} ${sensor} ${reading.value} ${UNITS[sensor]} is over ${LIMITS[sensor]} (sent with QoS 1)`);
  }

  function handleStatus(line: string, machine: string, status: Status): void {
    const name = `${line}/${machine}`;
    // We can see the same status twice (retained copy, or QoS 1 duplicate). Record only changes.
    if (online.get(name) === status.online) return;
    online.set(name, status.online);
    store.addStatusChange(line, machine, status, Date.now());
    if (status.online) log("ONLINE", `${name} connected`);
    else if (status.reason === "last-will") log("LWT", `${name} is OFFLINE: the broker published its Last Will`);
    else log("OFFLINE", `${name} said goodbye with a clean disconnect`);
  }

  return {
    isConnected: () => client.connected,
    isOnline: (name: string) => online.get(name),

    /** Resolves when the broker has finished the QoS 2 handshake with us. The machine may not have it yet. */
    async sendCommand(line: string, machine: string, action: Command["action"]): Promise<string> {
      const command: Command = { id: randomUUID().slice(0, 8), action };
      log("COMMAND", `Sending "${action}" to ${line}/${machine} with QoS 2 (command ${command.id})`);
      await client.publishAsync(topicFor(line, machine, "cmd"), JSON.stringify(command), { qos: 2 });
      log("COMMAND", `Broker has command ${command.id} exactly once, waiting for the machine to confirm`);
      return command.id;
    },

    stop: () => client.endAsync(),
  };
}
