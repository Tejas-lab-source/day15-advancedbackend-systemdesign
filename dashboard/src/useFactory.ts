import mqtt from "mqtt";
import { useEffect, useState } from "react";
import {
  isSensor, parseJson, parseTopic,
  type Alert, type Reading, type Sensor, type State, type Status,
} from "../../shared/topics.ts";

export type Machine = {
  line: string; machine: string;
  readings: Partial<Record<Sensor, Reading>>;
  status?: Status;
  state?: State;
};
export type FeedEvent = { key: number; time: number; topic: string; qos: number; kind: "good" | "bad" | "warn" | "info"; text: string };
/** How many retained messages the broker gave us after connecting, and how long that took */
export type Snapshot = { count: number; ms: number };

const MAX_EVENTS = 30;
const MAX_ALERTS = 20;
let nextKey = 0;

/** Connects this browser directly to the broker and keeps the live picture of the factory. */
export function useFactory() {
  const [connected, setConnected] = useState(false);
  const [machines, setMachines] = useState<Record<string, Machine>>({});
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot>({ count: 0, ms: 0 });

  useEffect(() => {
    let client: mqtt.MqttClient | undefined;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    async function start() {
      try {
        const [broker, oldAlerts] = await Promise.all([getJson("/api/broker"), getJson("/api/alerts")]);
        if (closed) return;
        setAlerts(oldAlerts);
        client = connect(broker);
      } catch {
        retry = setTimeout(start, 2000); // backend not ready yet
      }
    }

    function connect(broker: { wsPort: number; username: string; password: string }) {
      const c = mqtt.connect(`ws://${location.hostname}:${broker.wsPort}`, {
        username: broker.username,
        password: broker.password,
        protocolVersion: 5,
        clientId: `dashboard-${Math.random().toString(16).slice(2, 10)}`,
        clean: true, // retained messages already give us the current state, so no session is needed
        keepalive: 5,
        reconnectPeriod: 1000,
      });
      let connectedAt = 0;
      let retainedCount = 0;

      c.on("connect", () => {
        setConnected(true);
        connectedAt = performance.now();
        retainedCount = 0;
        // "#" means everything below factory/. Asking for QoS 2 lets each message keep the QoS
        // it was published with, because delivery uses the lower of the two values.
        c.subscribe("factory/#", { qos: 2 });
      });
      c.on("close", () => setConnected(false));

      c.on("message", (topic, payload, packet) => {
        // The retain flag is set only on the stored copies we get because we just subscribed
        if (packet.retain) {
          retainedCount++;
          setSnapshot({ count: retainedCount, ms: Math.round(performance.now() - connectedAt) });
        }
        handleMessage(topic, payload, packet.qos, packet.retain);
      });
      return c;
    }

    function handleMessage(topic: string, payload: Uint8Array, qos: number, retained: boolean) {
      const target = parseTopic(topic);
      const data = parseJson<never>(payload);
      if (!target || !data) return;
      const { line, machine, channel } = target;

      const update = (change: (m: Machine) => Partial<Machine>) =>
        setMachines((all) => {
          const name = `${line}/${machine}`;
          const old = all[name] ?? { line, machine, readings: {} };
          return { ...all, [name]: { ...old, ...change(old) } };
        });

      if (isSensor(channel)) update((m) => ({ readings: { ...m.readings, [channel]: data as Reading } }));
      if (channel === "status") update(() => ({ status: data as Status }));
      if (channel === "state") update(() => ({ state: data as State }));
      if (channel === "alert") {
        const alert = data as Alert;
        // QoS 1 may deliver twice, so skip an alert we already have
        setAlerts((old) => (old.some((a) => a.id === alert.id) ? old : [alert, ...old].slice(0, MAX_ALERTS)));
      }

      // The feed shows important live messages only: no readings, no retained copies
      if (retained || isSensor(channel)) return;
      const event = { key: nextKey++, time: Date.now(), topic, qos, ...describe(channel, data) };
      setEvents((old) => [event, ...old].slice(0, MAX_EVENTS));
    }

    start();
    return () => {
      closed = true;
      clearTimeout(retry);
      client?.end(true);
    };
  }, []);

  return { connected, machines, alerts, events, snapshot };
}

function describe(channel: string, data: unknown): Pick<FeedEvent, "kind" | "text"> {
  if (channel === "status") {
    const { online, reason } = data as Status;
    if (online) return { kind: "good", text: "Device online" };
    if (reason === "last-will") return { kind: "bad", text: "Last Will: device offline" };
    return { kind: "info", text: "Clean disconnect" };
  }
  if (channel === "alert") {
    const { sensor, value, limit } = data as Alert;
    return { kind: "warn", text: `Alert: ${sensor} ${value} is over ${limit}` };
  }
  if (channel === "cmd") return { kind: "info", text: `Command: ${(data as { action: string }).action}` };
  return { kind: "info", text: `Machine says: ${(data as State).state}` };
}

export async function getJson(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}
