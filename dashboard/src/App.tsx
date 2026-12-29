import { useEffect, useState } from "react";
import { DetailPanel } from "./DetailPanel.tsx";
import { lookOf, MachineCard } from "./MachineCard.tsx";
import { getJson, useFactory } from "./useFactory.ts";

export function App() {
  const { connected, machines, alerts, events, snapshot } = useFactory();
  const [selected, setSelected] = useState("line1/machine3");
  const [stored, setStored] = useState<number | null>(null);
  const [limits, setLimits] = useState<Record<string, number>>({});

  useEffect(() => {
    const load = () => getJson("/api/stats").then((stats) => {
      setStored(stats.storedReadings);
      setLimits(stats.limits);
    }).catch(() => {});
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, []);

  const names = Object.keys(machines).sort();
  const lines = [...new Set(names.map((name) => machines[name].line))];
  const count = (look: string) => names.filter((name) => lookOf(machines[name]) === look).length;

  function toggleTheme() {
    const root = document.documentElement;
    const dark = getComputedStyle(root).colorScheme === "dark";
    root.dataset.theme = dark ? "light" : "dark";
    localStorage.setItem("theme", root.dataset.theme); // so a new dashboard tab looks the same
  }

  return (
    <main>
      <header className="top">
        <h1>Factory Floor</h1>
        <span className="badge">Simulated data</span>
        <span className={connected ? "link up" : "link down"}>{connected ? "Connected to broker" : "No broker connection"}</span>
        <span className="spacer" />
        <button onClick={() => window.open(location.href, "_blank")}>Open new dashboard</button>
        <button onClick={toggleTheme}>Light / dark</button>
      </header>

      {!connected && names.length > 0 && <p className="banner">Connection to the broker is lost. The values below may be old.</p>}

      <section className="kpis">
        <Kpi label="Running" value={count("running")} tone="running" />
        <Kpi label="Stopped" value={count("stopped")} tone="stopped" />
        <Kpi label="Offline" value={count("offline")} tone="offline" />
        <Kpi label="Readings stored" value={stored?.toLocaleString("en") ?? "–"} />
        <Kpi label="Retained state on open" value={`${snapshot.count} messages`} detail={`in ${snapshot.ms} ms`} />
      </section>

      <div className="layout">
        <section className="floor">
          {lines.map((line) => (
            <div className="line" key={line}>
              <h2>{line.replace("line", "Line ")}</h2>
              {names.filter((name) => machines[name].line === line).map((name) => (
                <MachineCard key={name} machine={machines[name]} limits={limits}
                  selected={name === selected} onSelect={() => setSelected(name)} />
              ))}
            </div>
          ))}
          {names.length === 0 && <p className="empty">Waiting for the first message from the broker…</p>}
        </section>

        <aside>
          {/* key: start with a fresh panel when another machine is selected */}
          {machines[selected] && <DetailPanel key={selected} machine={machines[selected]} />}
          <section className="panel feed">
            <h3>Live MQTT messages <small>(readings hidden)</small></h3>
            <ul>
              {events.map((event) => (
                <li key={event.key} className={event.kind}>
                  <span className="qos">QoS {event.qos}</span>
                  <span className="event-text"><strong>{event.text}</strong><code>{event.topic}</code></span>
                  <time>{new Date(event.time).toLocaleTimeString("en-GB")}</time>
                </li>
              ))}
              {events.length === 0 && <li className="info">Nothing yet. Stop or kill a machine.</li>}
            </ul>
            {alerts[0] && (
              <p className="note">
                Latest alert: {alerts[0].line}/{alerts[0].machine} {alerts[0].sensor} {alerts[0].value} at{" "}
                {new Date(alerts[0].ts).toLocaleTimeString("en-GB")}
              </p>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}

function Kpi({ label, value, detail, tone = "" }: { label: string; value: string | number; detail?: string; tone?: string }) {
  return (
    <div className={`kpi ${tone}`}>
      <span className="label">{label}</span>
      <span className="number">{value} {detail && <small>{detail}</small>}</span>
    </div>
  );
}
