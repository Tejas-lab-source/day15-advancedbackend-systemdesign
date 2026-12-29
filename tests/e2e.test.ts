// These tests use the real Mosquitto broker and real device processes. Nothing is mocked.
// Start the stack first, then run: docker compose exec simulator npm run test:e2e
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import mqtt, { type IClientOptions, type IPublishPacket, type MqttClient } from "mqtt";
import { config, credentials, type BrokerUser } from "../shared/config.ts";
import { parseJson, type Alert, type State, type Status } from "../shared/topics.ts";

const API = process.env.API_URL ?? "http://localhost:8080";
const DEVICE = "line4/machine4";
type Message = { topic: string; payload: Buffer; packet: IPublishPacket };

const connect = (user: BrokerUser, options: IClientOptions = {}) =>
  mqtt.connectAsync(config.mqttUrl, { ...credentials(user), protocolVersion: 5, ...options });

const post = (path: string, body?: object) =>
  fetch(API + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });

/** Resolves with the first message that passes the check. Call it before the action that causes the message. */
function nextMessage(client: MqttClient, check: (m: Message) => boolean, timeoutMs = 5000): Promise<Message> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.off("message", listener);
      reject(new Error("Timed out waiting for a message"));
    }, timeoutMs);
    const listener = (topic: string, payload: Buffer, packet: IPublishPacket) => {
      if (!check({ topic, payload, packet })) return;
      clearTimeout(timer);
      client.off("message", listener);
      resolve({ topic, payload, packet });
    };
    client.on("message", listener);
  });
}

let watcher: MqttClient;
const statusIs = (online: boolean, reason?: string) => ({ topic, payload, packet }: Message) => {
  if (topic !== `factory/${DEVICE}/status` || packet.retain) return false;
  const status = parseJson<Status>(payload);
  return status?.online === online && (!reason || status.reason === reason);
};

async function restoreDevice(): Promise<void> {
  const back = nextMessage(watcher, statusIs(true), 10_000);
  await post(`/api/demo/${DEVICE}/restore`);
  await back;
}

before(async () => {
  watcher = await connect("dashboard");
  await watcher.subscribeAsync("factory/#", { qos: 2 });
});
after(() => watcher.endAsync());

test("FAILURE: a killed device gets its Last Will published, and a new client sees it offline at once", async (t) => {
  const will = nextMessage(watcher, statusIs(false, "last-will"));
  const start = performance.now();
  await post(`/api/demo/${DEVICE}/kill`);
  await will;
  t.diagnostic(`Last Will arrived ${Math.round(performance.now() - start)} ms after the kill request`);

  // The device is dead now, so this answer can only come from the broker's retained copy
  const newcomer = await connect("dashboard");
  const retained = nextMessage(newcomer, ({ packet }) => packet.retain);
  await newcomer.subscribeAsync(`factory/${DEVICE}/status`);
  assert.deepEqual(parseJson((await retained).payload), { online: false, reason: "last-will" });
  await newcomer.endAsync();

  const command = await post(`/api/machines/${DEVICE}/command`, { action: "stop" });
  assert.equal(command.status, 409, "a command to an offline machine is refused");
  await restoreDevice();
});

test("FAILURE: a frozen device is found by the keep-alive timeout, not at once", async (t) => {
  const will = nextMessage(watcher, statusIs(false, "last-will"), config.keepAliveSeconds * 1500 + 10_000);
  const start = performance.now();
  await post(`/api/demo/${DEVICE}/freeze`);
  await will;
  const elapsed = performance.now() - start;
  t.diagnostic(`Last Will arrived ${Math.round(elapsed)} ms after the freeze`);
  // The broker counts from the last packet it got, which was sent a little before the freeze
  const slowestGap = Math.max(config.readingIntervalMs, config.keepAliveSeconds * 1000);
  assert.ok(elapsed > config.keepAliveSeconds * 1500 - slowestGap);
  await restoreDevice();
});

test("stop command: QoS 2 to the machine, and the machine confirms with its state", async () => {
  const command = nextMessage(watcher, ({ topic }) => topic === `factory/${DEVICE}/cmd`);
  const states: State[] = [];
  const stopped = nextMessage(watcher, ({ topic, payload }) => {
    if (topic === `factory/${DEVICE}/state`) states.push(parseJson<State>(payload)!);
    return states.at(-1)?.state === "stopped";
  });
  const reply = await post(`/api/machines/${DEVICE}/command`, { action: "stop" });
  const { commandId } = (await reply.json()) as { commandId: string };
  assert.equal((await command).packet.qos, 2);
  await stopped;
  assert.equal(states.at(-1)?.commandId, commandId);

  const running = nextMessage(watcher, ({ topic, payload }) =>
    topic === `factory/${DEVICE}/state` && parseJson<State>(payload)?.state === "running");
  await post(`/api/machines/${DEVICE}/command`, { action: "start" });
  await running;
});

test("an overheating machine causes one QoS 1 alert, and it is stored", async () => {
  const alertMessage = nextMessage(watcher, ({ topic }) => topic === `factory/${DEVICE}/alert`, config.readingIntervalMs * 6);
  await post(`/api/demo/${DEVICE}/overheat`);
  const { payload, packet } = await alertMessage;
  assert.equal(packet.qos, 1);
  const alert = parseJson<Alert>(payload)!;
  const saved = (await (await fetch(`${API}/api/alerts`)).json()) as Alert[];
  assert.ok(saved.some(({ id }) => id === alert.id));
});

test("wildcards: + matches one level, # matches all levels below", async () => {
  const seen = async (filter: string) => {
    const client = await connect("dashboard");
    const topics = new Set<string>();
    client.on("message", (topic) => topics.add(topic));
    await client.subscribeAsync(filter);
    await new Promise((resolve) => setTimeout(resolve, 500)); // retained messages arrive at once
    await client.endAsync();
    return topics;
  };
  const [plus, hash, tooShort] = await Promise.all([
    seen("factory/line1/+/temperature"), seen("factory/line1/#"), seen("factory/+"),
  ]);
  assert.equal(plus.size, 4, "4 machines on line1");
  assert.equal(hash.size, 20, "4 machines with 3 sensors, status and state");
  assert.equal(tooShort.size, 0, "+ does not go deeper than one level");
});

test("QoS is per hop: a QoS 2 publish reaches a QoS 0 subscriber as QoS 0", async () => {
  const topic = `factory/selftest/${randomUUID()}/cmd`;
  const [publisher, subscriber] = await Promise.all([connect("ingest"), connect("dashboard")]);
  await subscriber.subscribeAsync(topic, { qos: 0 });
  const received = nextMessage(subscriber, () => true);
  await publisher.publishAsync(topic, "{}", { qos: 2 });
  assert.equal((await received).packet.qos, 0);
  await Promise.all([publisher.endAsync(), subscriber.endAsync()]);
});

test("persistent session: the broker keeps QoS 1 messages while the subscriber is away, but not QoS 0", async () => {
  const topic = `factory/selftest/${randomUUID()}/alert`;
  const session: IClientOptions = {
    clientId: `selftest-${randomUUID()}`, clean: false, properties: { sessionExpiryInterval: 60 },
  };
  const first = await connect("dashboard", session);
  await first.subscribeAsync(topic, { qos: 1 });
  await first.endAsync();

  const publisher = await connect("ingest");
  await publisher.publishAsync(topic, "qos0", { qos: 0 });
  await publisher.publishAsync(topic, "qos1", { qos: 1 });

  // Not connectAsync: queued messages come right after connecting, so listen first
  const second = mqtt.connect(config.mqttUrl, { ...credentials("dashboard"), protocolVersion: 5, ...session });
  const message = await nextMessage(second, () => true);
  assert.equal(message.payload.toString(), "qos1");
  await Promise.all([publisher.endAsync(), second.endAsync()]);
});

test("the broker refuses a wrong password, and a dashboard cannot send commands", async () => {
  await assert.rejects(
    mqtt.connectAsync(config.mqttUrl, { username: "dashboard", password: "wrong", protocolVersion: 5, reconnectPeriod: 0 }),
    /not authorized/i,
  );
  const dashboard = await connect("dashboard");
  await assert.rejects(dashboard.publishAsync(`factory/${DEVICE}/cmd`, "{}", { qos: 1 }), /not authorized/i);
  await dashboard.endAsync();
});
