import { DatabaseSync } from "node:sqlite";
import type { Alert, Reading, Sensor, Status } from "../shared/topics.ts";

const KEEP_READINGS_MS = 60 * 60 * 1000; // one hour is enough for a demo

/** All SQL lives here. SQLite is built into Node.js, so there is no database server to run. */
export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS readings (line TEXT, machine TEXT, sensor TEXT, value REAL, ts INTEGER);
      CREATE INDEX IF NOT EXISTS readings_by_machine ON readings (line, machine, ts);
      CREATE INDEX IF NOT EXISTS readings_by_time ON readings (ts);
      CREATE TABLE IF NOT EXISTS alerts (
        id TEXT PRIMARY KEY, line TEXT, machine TEXT, sensor TEXT, value REAL, "limit" REAL, ts INTEGER);
      CREATE TABLE IF NOT EXISTS status_history (line TEXT, machine TEXT, online INTEGER, reason TEXT, ts INTEGER);
    `);
  }

  addReading(line: string, machine: string, sensor: Sensor, reading: Reading): void {
    this.db.prepare("INSERT INTO readings VALUES (?, ?, ?, ?, ?)")
      .run(line, machine, sensor, reading.value, reading.ts);
  }

  addAlert(a: Alert): void {
    this.db.prepare("INSERT INTO alerts VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(a.id, a.line, a.machine, a.sensor, a.value, a.limit, a.ts);
  }

  addStatusChange(line: string, machine: string, status: Status, ts: number): void {
    this.db.prepare("INSERT INTO status_history VALUES (?, ?, ?, ?, ?)")
      .run(line, machine, status.online ? 1 : 0, status.reason, ts);
  }

  recentAlerts(): Alert[] {
    return this.db.prepare("SELECT * FROM alerts ORDER BY ts DESC LIMIT 20").all() as unknown as Alert[];
  }

  countReadings(): number {
    return Number(this.db.prepare("SELECT COUNT(*) AS n FROM readings").get()?.n);
  }

  /** Lowest, average and highest value per sensor since a point in time */
  summary(line: string, machine: string, since: number) {
    return this.db.prepare(`
      SELECT sensor, MIN(value) AS min, ROUND(AVG(value), 1) AS avg, MAX(value) AS max, COUNT(*) AS count
      FROM readings WHERE line = ? AND machine = ? AND ts >= ? GROUP BY sensor`).all(line, machine, since);
  }

  deleteOldReadings(now: number): void {
    this.db.prepare("DELETE FROM readings WHERE ts < ?").run(now - KEEP_READINGS_MS);
  }

  close(): void {
    this.db.close();
  }
}
