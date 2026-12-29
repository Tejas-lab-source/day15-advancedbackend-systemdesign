// The web side of the backend: a small HTTP API, and it serves the built dashboard.
import express from "express";
import { config, credentials } from "../shared/config.ts";
import { log } from "../shared/log.ts";
import { LIMITS } from "./alerts.ts";
import { startIngest } from "./mqtt.ts";
import { Store } from "./store.ts";

const PORT = 8080;
const SUMMARY_WINDOW_MS = 5 * 60 * 1000;

const store = new Store(process.env.DB_PATH ?? "factory.db");
const ingest = startIngest(store);
const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  const ok = ingest.isConnected();
  res.status(ok ? 200 : 503).json({ ok, mqtt: ok ? "connected" : "disconnected" });
});

// The browser needs a login for the broker. This user can only read (see broker/acl).
app.get("/api/broker", (_req, res) => {
  res.json({ wsPort: Number(process.env.MQTT_WS_PORT ?? 9001), ...credentials("dashboard") });
});

app.get("/api/alerts", (_req, res) => void res.json(store.recentAlerts()));
app.get("/api/stats", (_req, res) => void res.json({ storedReadings: store.countReadings(), limits: LIMITS }));

app.get("/api/machines/:line/:machine/summary", (req, res) => {
  res.json(store.summary(req.params.line, req.params.machine, Date.now() - SUMMARY_WINDOW_MS));
});

app.post("/api/machines/:line/:machine/command", async (req, res) => {
  const { line, machine } = req.params;
  const action = req.body?.action;
  if (action !== "stop" && action !== "start") {
    return void res.status(400).json({ error: 'action must be "stop" or "start"' });
  }
  const online = ingest.isOnline(`${line}/${machine}`);
  if (online === undefined) return void res.status(404).json({ error: "Unknown machine" });
  if (!online) return void res.status(409).json({ error: "Machine is offline, the command cannot reach it" });
  if (!ingest.isConnected()) return void res.status(503).json({ error: "No connection to the broker" });
  // 202 = accepted. The machine confirms later on its own "state" topic.
  res.status(202).json({ commandId: await ingest.sendCommand(line, machine, action) });
});

// Failure demo buttons: pass the request to the simulator, which controls the device processes
app.post("/api/demo/:line/:machine/:action", async (req, res) => {
  const path = [req.params.line, req.params.machine, req.params.action].map(encodeURIComponent).join("/");
  try {
    const reply = await fetch(`${config.simulatorUrl}/devices/${path}`, { method: "POST" });
    res.status(reply.status).json(await reply.json());
  } catch {
    res.status(502).json({ error: "Simulator is not reachable" });
  }
});

app.use(express.static(new URL("../dashboard/dist", import.meta.url).pathname));

const server = app.listen(PORT, () => log("HTTP", `Dashboard and API listening on port ${PORT}`));
const cleanup = setInterval(() => store.deleteOldReadings(Date.now()), 60_000);

process.on("SIGTERM", async () => {
  log("HTTP", "Shutting down");
  clearInterval(cleanup);
  server.close();
  await ingest.stop();
  store.close();
  process.exit(0);
});
