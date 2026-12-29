import type { Sensor } from "../shared/topics.ts";

// Demo limits for the simulated machines, not real engineering values
export const LIMITS: Record<Sensor, number> = { temperature: 85, vibration: 7, pressure: 8 };

/**
 * Raises one alert when a value goes over its limit, not one per reading.
 * It must fall clearly below the limit (95%) before it can alert again,
 * so a value jumping around the limit does not flood people with alerts.
 */
export class AlertDetector {
  private readonly high = new Set<string>();

  shouldAlert(machine: string, sensor: Sensor, value: number): boolean {
    const key = `${machine}/${sensor}`;
    const limit = LIMITS[sensor];
    if (value > limit && !this.high.has(key)) {
      this.high.add(key);
      return true;
    }
    if (value < limit * 0.95) this.high.delete(key);
    return false;
  }
}
