import { SENSORS, UNITS } from "../../shared/topics.ts";
import type { Machine } from "./useFactory.ts";

export type Look = "running" | "stopped" | "offline";

export function lookOf(machine: Machine): Look {
  if (!machine.status?.online) return "offline";
  return machine.state?.state === "stopped" ? "stopped" : "running";
}

type Props = { machine: Machine; limits: Record<string, number>; selected: boolean; onSelect: () => void };

export function MachineCard({ machine, limits, selected, onSelect }: Props) {
  const look = lookOf(machine);
  return (
    <button className={`card ${look} ${selected ? "selected" : ""}`} onClick={onSelect} aria-pressed={selected}>
      <span className="card-top">
        <strong>{machine.machine.replace("machine", "Machine ")}</strong>
        <span className={`pill ${look}`}>{look}</span>
      </span>
      {look === "offline" && <span className="last-known">Last known values</span>}
      <span className="readings">
        {SENSORS.map((sensor) => {
          const value = machine.readings[sensor]?.value;
          const high = look === "running" && value !== undefined && value > limits[sensor];
          return (
            <span key={sensor} className={high ? "reading high" : "reading"}>
              <span className="label">{sensor}</span>
              <span className="value">{value?.toFixed(1) ?? "–"}</span>
              <span className="unit">{UNITS[sensor]}{high && " ▲"}</span>
            </span>
          );
        })}
      </span>
    </button>
  );
}
