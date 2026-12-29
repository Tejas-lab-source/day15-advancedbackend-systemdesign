import { useEffect, useState } from "react";
import { UNITS, type Sensor } from "../../shared/topics.ts";
import { lookOf } from "./MachineCard.tsx";
import { getJson, type Machine } from "./useFactory.ts";

type SummaryRow = { sensor: Sensor; min: number; avg: number; max: number; count: number };
const CONFIRM_TIMEOUT_MS = 8000;

export function DetailPanel({ machine }: { machine: Machine }) {
  const { line, machine: id } = machine;
  const path = `${line}/${id}`;
  const look = lookOf(machine);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState<SummaryRow[]>([]);

  useEffect(() => {
    const load = () => getJson(`/api/machines/${path}/summary`).then(setSummary).catch(() => {});
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [path]);

  // The command is done only when the machine itself repeats our command ID
  const confirmed = pending !== null && machine.state?.commandId === pending;
  const waiting = pending !== null && !confirmed;

  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      setPending(null);
      setMessage("No confirmation from the machine");
    }, CONFIRM_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  async function post(url: string, body?: object) {
    setMessage("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      });
      const reply = await response.json();
      if (!response.ok) setMessage(reply.error);
      return response.ok ? reply : null;
    } catch {
      setMessage("The backend is not reachable");
      return null;
    }
  }

  async function command(action: "stop" | "start") {
    const reply = await post(`/api/machines/${path}/command`, { action });
    if (reply) setPending(reply.commandId);
  }
  const demo = (action: string) => post(`/api/demo/${path}/${action}`);

  return (
    <section className="panel">
      <header className="panel-title">
        <h2>{line.replace("line", "Line ")} · {id.replace("machine", "Machine ")}</h2>
        <span className={`pill ${look}`}>{look}</span>
      </header>
      <code className="topic">factory/{path}/#</code>

      {look === "stopped" ? (
        <button className="main-button start" disabled={waiting} onClick={() => command("start")}>
          {waiting ? "Starting…" : "Start machine"}
        </button>
      ) : (
        <button className="main-button stop" disabled={waiting || look === "offline"} onClick={() => command("stop")}>
          {waiting ? "Stopping…" : "Stop machine"}
        </button>
      )}
      <p className="note" role="status">
        {message || (confirmed && `Confirmed by the machine (command ${pending})`)
          || (look === "offline" ? "Offline: a command cannot reach it" : "Sent through MQTT with QoS 2")}
      </p>

      <h3>Failure demo</h3>
      <div className="demo-buttons">
        <button disabled={look === "offline"} onClick={() => demo("kill")}>Kill process</button>
        <button disabled={look === "offline"} onClick={() => demo("freeze")}>Freeze device</button>
        <button disabled={look !== "running"} onClick={() => demo("overheat")}>Overheat</button>
        <button disabled={look !== "offline"} onClick={() => demo("restore")}>Bring back</button>
      </div>

      <h3>Stored in SQLite, last 5 minutes</h3>
      <table>
        <thead><tr><th>Sensor</th><th>Min</th><th>Avg</th><th>Max</th></tr></thead>
        <tbody>
          {summary.map((row) => (
            <tr key={row.sensor}>
              <td>{row.sensor} <small>{UNITS[row.sensor]}</small></td>
              <td>{row.min.toFixed(1)}</td><td>{row.avg.toFixed(1)}</td><td>{row.max.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
