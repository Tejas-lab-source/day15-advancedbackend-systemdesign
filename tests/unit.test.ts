import assert from "node:assert/strict";
import { test } from "node:test";
import { AlertDetector } from "../ingest/alerts.ts";
import { Store } from "../ingest/store.ts";
import { parseJson, parseTopic, topicFor } from "../shared/topics.ts";
import { SimulatedSensor } from "../simulator/sensors.ts";

test("a topic can be built and parsed back", () => {
  const topic = topicFor("line1", "machine3", "temperature");
  assert.equal(topic, "factory/line1/machine3/temperature");
  assert.deepEqual(parseTopic(topic), { line: "line1", machine: "machine3", channel: "temperature" });
});

test("topics outside our layout are ignored", () => {
  for (const bad of ["factory", "office/a/b/status", "factory/l/m/unknown", "factory/l/m/status/extra", "factory//m/status"]) {
    assert.equal(parseTopic(bad), null, bad);
  }
});

test("broken JSON gives null instead of a crash", () => {
  assert.equal(parseJson(Buffer.from("{oops")), null);
});

test("one alert when a value crosses the limit, not one per reading", () => {
  const detector = new AlertDetector();
  const values = [70, 90, 95, 84, 86, 60, 91];
  const alerts = values.map((value) => detector.shouldAlert("line1/machine1", "temperature", value));
  // 84 is under the limit but not clearly under, so 86 is still the same problem
  assert.deepEqual(alerts, [false, true, false, false, false, false, true]);
});

test("machines alert independently", () => {
  const detector = new AlertDetector();
  assert.equal(detector.shouldAlert("line1/machine1", "pressure", 9), true);
  assert.equal(detector.shouldAlert("line1/machine2", "pressure", 9), true);
});

test("the store saves, summarises and deletes old readings", () => {
  const store = new Store(":memory:");
  const now = Date.now();
  store.addReading("line1", "machine1", "temperature", { value: 60, ts: now - 1000 });
  store.addReading("line1", "machine1", "temperature", { value: 70, ts: now });
  store.addReading("line1", "machine1", "temperature", { value: 1, ts: now - 2 * 60 * 60 * 1000 });
  store.deleteOldReadings(now);
  assert.equal(store.countReadings(), 2);
  const [row] = store.summary("line1", "machine1", now - 5000);
  assert.deepEqual({ ...row }, { sensor: "temperature", min: 60, avg: 65, max: 70, count: 2 });
  store.close();
});

test("the simulated temperature stays normal, spikes on request, and cools after a stop", () => {
  const sensor = new SimulatedSensor("temperature", () => 0.5); // 0.5 = no noise, no random spike
  assert.equal(sensor.next(true), 68);
  sensor.startSpike();
  const spike = [1, 2, 3, 4].map(() => sensor.next(true));
  assert.ok(Math.max(...spike) > 85, "spike goes over the alert limit");
  for (let i = 0; i < 10; i++) sensor.next(false);
  assert.ok(sensor.next(false) < 23, "stopped machine is near room temperature");
});
