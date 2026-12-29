// Topic layout: factory/<line>/<machine>/<channel>, for example factory/line1/machine3/temperature
// This file has no Node.js code, because the browser dashboard imports it too.

export const SENSORS = ["temperature", "vibration", "pressure"] as const;
export type Sensor = (typeof SENSORS)[number];

const CHANNELS = [...SENSORS, "status", "state", "alert", "cmd"] as const;
export type Channel = (typeof CHANNELS)[number];

export const UNITS: Record<Sensor, string> = { temperature: "°C", vibration: "mm/s", pressure: "bar" };

// What each kind of message contains
export type Reading = { value: number; ts: number };
/** "status" says if we can reach the device. The broker can publish it for us as the Last Will. */
export type Status = { online: boolean; reason: "connected" | "last-will" | "clean-shutdown" };
/** "state" says what the machine itself is doing. */
export type State = { state: "running" | "stopped"; commandId?: string };
export type Command = { id: string; action: "stop" | "start" };
export type Alert = {
  id: string; line: string; machine: string; sensor: Sensor; value: number; limit: number; ts: number;
};

export function topicFor(line: string, machine: string, channel: Channel): string {
  return `factory/${line}/${machine}/${channel}`;
}

export function parseTopic(topic: string): { line: string; machine: string; channel: Channel } | null {
  const [root, line, machine, channel, ...rest] = topic.split("/");
  if (root !== "factory" || !line || !machine || rest.length > 0) return null;
  if (!CHANNELS.includes(channel as Channel)) return null;
  return { line, machine, channel: channel as Channel };
}

export function isSensor(channel: string): channel is Sensor {
  return SENSORS.includes(channel as Sensor);
}

/** Parse JSON without crashing: one broken device must not take down the reader. */
export function parseJson<T>(payload: { toString(): string }): T | null {
  try {
    return JSON.parse(payload.toString()) as T;
  } catch {
    return null;
  }
}
