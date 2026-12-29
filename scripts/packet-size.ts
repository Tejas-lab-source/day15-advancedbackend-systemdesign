// Compares the bytes of one reading sent with MQTT and with HTTP. Run: npm run packet-size
// It counts only the application bytes. TCP/IP headers are the same kind of cost for both.
import mqttPacket from "mqtt-packet";

const topic = "factory/line1/machine3/temperature";
const payload = JSON.stringify({ value: 68.4, ts: 1700000000000 });

const publish = mqttPacket.generate(
  { cmd: "publish", topic, payload, qos: 0, retain: true, dup: false },
  { protocolVersion: 5 },
);
const ping = mqttPacket.generate({ cmd: "pingreq" });

// Almost the smallest useful HTTP request. Real clients and browsers add more headers.
const http = [
  `POST /${topic} HTTP/1.1`,
  "Host: factory.example",
  "Content-Type: application/json",
  `Content-Length: ${payload.length}`,
  "",
  payload,
].join("\r\n");

const row = (name: string, total: number, body: number) => ({ name, total, payload: body, overhead: total - body });
console.table([
  row("MQTT PUBLISH (QoS 0)", publish.length, payload.length),
  row("HTTP POST, request only", http.length, payload.length),
  row("MQTT keep-alive ping", ping.length, 0),
]);
console.log(`Of the MQTT overhead, ${topic.length} bytes are the topic name.`);
