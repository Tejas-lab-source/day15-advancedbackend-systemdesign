import { type Sensor } from "../shared/topics.ts";

// SIMULATED DATA: these numbers are made up to look believable. They are not from a real factory.
const RUNNING: Record<Sensor, { normal: number; noise: number; spike: number }> = {
  temperature: { normal: 68, noise: 3, spike: 98 },
  vibration: { normal: 3.2, noise: 0.6, spike: 9.5 },
  pressure: { normal: 6, noise: 0.3, spike: 9.4 },
};
/** Where each value settles after the machine stops: room temperature, no movement, no pressure. */
const STOPPED: Record<Sensor, number> = { temperature: 22, vibration: 0, pressure: 0 };

const SPIKE_READINGS = 6;
const SPIKE_CHANCE = 0.001; // per reading, so an alert appears now and then without a click

export class SimulatedSensor {
  private readonly sensor: Sensor;
  private readonly random: () => number;
  private value: number;
  private spikeLeft = 0;

  constructor(sensor: Sensor, random: () => number = Math.random) {
    this.sensor = sensor;
    this.random = random;
    this.value = RUNNING[sensor].normal;
  }

  startSpike(): void {
    this.spikeLeft = SPIKE_READINGS;
  }

  next(running: boolean): number {
    const { normal, noise, spike } = RUNNING[this.sensor];
    if (!running) this.spikeLeft = 0;
    else if (this.spikeLeft === 0 && this.random() < SPIKE_CHANCE) this.startSpike();

    let target = normal + (this.random() * 2 - 1) * noise;
    if (!running) target = STOPPED[this.sensor];
    else if (this.spikeLeft > 0) {
      target = spike;
      this.spikeLeft--;
    }
    // Move part of the way each time: a real motor does not cool down in one step
    this.value += (target - this.value) * 0.5;
    return Math.round(this.value * 10) / 10;
  }
}
