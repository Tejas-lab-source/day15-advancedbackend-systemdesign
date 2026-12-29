# Factory Sensor Monitoring with MQTT

**Day 15 of 21 Days of Advanced Backend & System Design**

MQTT is a very light messaging protocol for thousands of small devices on weak networks.
This project shows it with a small factory: 16 machines, 48 simulated sensors, a real Mosquitto broker,
a backend that stores readings and raises alerts, and a live dashboard that can stop a machine.

> All sensor data is **simulated**. The broker, the messages and the failures are real.

<!-- ======================= YOUR SCREENSHOTS AND VIDEO GO HERE ======================= -->
**Video:** _add your LinkedIn or YouTube link here_

**Screenshots:** _save your images in `docs/images/` and link them here, for example:_
`![Dashboard with one offline machine](docs/images/offline.png)`
<!-- ================================================================================== -->

## Architecture

```mermaid
flowchart LR
  subgraph sim["simulator container"]
    S["Supervisor"] -->|"start, SIGKILL, SIGSTOP"| D["16 device processes<br/>3 sensors each"]
  end
  D -->|"readings QoS 0<br/>status and state QoS 1<br/>Last Will"| B(("Mosquitto<br/>broker"))
  B -->|"cmd QoS 2"| D
  B -->|"readings, status, state"| I["Ingest service<br/>and HTTP API"]
  I -->|"alert QoS 1<br/>cmd QoS 2"| B
  I --> DB[("SQLite")]
  B -->|"factory/# over WebSocket"| W["React dashboard<br/>in the browser"]
  W -->|"HTTP: stop machine"| I
  I -.->|"HTTP: demo buttons"| S
```

The browser reads **directly from the broker**, so the retained messages you see are real MQTT retained messages.
It can only read. The stop button goes to the backend by HTTP, and the backend publishes the command through MQTT.

### Topics

`factory/<line>/<machine>/<channel>`, for example `factory/line1/machine3/temperature`

| Channel | Who publishes | QoS | Retained | Why |
|---|---|---|---|---|
| `temperature`, `vibration`, `pressure` | device | 0 | yes | A lost reading is fine, the next one comes in 2 seconds |
| `status` | device, or the broker (Last Will) | 1 | yes | Is the device reachable? |
| `state` | device | 1 | yes | Is the machine running or stopped? Also confirms a command |
| `alert` | ingest service | 1 | no | Must arrive. Has an ID, so duplicates can be dropped |
| `cmd` | ingest service | 2 | no | "Stop" and "start". Must never be retained, or a restarted device would obey an old command |

## Run it

You need only [Docker Desktop](https://www.docker.com/products/docker-desktop/) (Windows, macOS)
or Docker Engine with the Compose plugin (Linux). The commands are the same on all three.
On Windows, use PowerShell or Windows Terminal, and make sure Docker Desktop is running.

```bash
git clone https://github.com/Tejas-lab-source/day15-advancedbackend-systemdesign.git
```

```bash
cd day15-advancedbackend-systemdesign
```

```bash
docker compose up --build
```

Open **http://localhost:8080**. The first build downloads images, so it needs internet and some time.

The first start also creates random broker passwords inside a Docker volume. There is nothing to configure.
If a port is already used, copy `.env.example` to `.env` and change it there.

| Task | Command |
|---|---|
| Follow the story in the logs | `docker compose logs -f --no-log-prefix ingest simulator` |
| Health of all services | `docker compose ps` |
| Stop | `docker compose down` |
| Stop, delete data and passwords | `docker compose down -v` |

## Try the failure demo

**In the dashboard**

1. Click **Line 1, Machine 3**.
2. Click **Kill process**. The device process gets `SIGKILL`, so it cannot say goodbye. The broker publishes its Last Will and the card turns red.
3. Click **Open new dashboard**. The new tab shows the machine offline, with its last values, straight from retained messages. See "Retained state on open" at the top.
4. Click **Bring back**.
5. Try **Freeze device** too. The process hangs but its connection stays open, so only the keep-alive timeout can find it. This takes several seconds, not milliseconds.

**With one command**

```bash
docker compose exec simulator node scripts/failure-demo.ts kill line1/machine3
```

Use `freeze` in place of `kill` for the slow case. To bring the machine back:

```bash
docker compose exec simulator node scripts/failure-demo.ts restore line1/machine3
```

### Measured results

From real runs in a Linux cloud container with all services on one machine. Your numbers will be different.

| What | Result | How to repeat |
|---|---|---|
| Kill to Last Will | 43, 47, 45 ms | `failure-demo.ts kill` |
| Freeze to Last Will, keep-alive 5 s | 7,083, 7,995, 7,988, 7,994 ms | `failure-demo.ts freeze` |
| New client gets all 80 retained messages | 5, 4, 7 ms | second part of the same command |
| One reading, MQTT and HTTP request | 72 and 161 bytes | `docker compose exec simulator npm run packet-size` |

There is no real network between the containers, so these times show the mechanism, not what a real factory would get.

## Tests

```bash
docker compose exec simulator npm test
```

```bash
docker compose exec simulator npm run test:e2e
```

The first runs unit tests for topics, alert rules, storage and the simulator.
The second uses the real broker and real processes: Last Will after a kill, keep-alive after a freeze, retained state,
the stop command, alerts, wildcards, QoS per hop, persistent sessions and access rules.
It breaks and repairs line 4, machine 4, so do not run it while recording.
GitHub Actions runs both on every push.

## Folder structure

```text
broker/      Mosquitto config, access rules, password setup script
shared/      Topic layout and message types, config, log helper
simulator/   main.ts starts and breaks devices, device.ts is one device, sensors.ts makes the numbers
ingest/      mqtt.ts reads, alerts and commands, store.ts is SQLite, main.ts is the HTTP API
dashboard/   React app. useFactory.ts holds all of its MQTT code
scripts/     failure-demo.ts and packet-size.ts
tests/       Unit tests and end-to-end tests
docs/        CONCEPT, SPEECH, DEMO, LINKEDIN_POST
```

To change the code with hot reload for the dashboard, install Node.js 24 or newer, run `npm ci`,
keep the Docker stack running, and start `npx vite dashboard`. Backend changes need `docker compose up --build`.

## Known limits

- **One broker.** If it stops, no messages move. Clients reconnect when it returns, but this is not high availability.
- **No TLS.** Passwords and data are not encrypted, so all ports are open only on your own laptop (127.0.0.1). A real system needs TLS.
- **All devices share one login.** A real system gives each device its own login or certificate, and lets it write only to its own topics.
- **The dashboard has no user login.** Anyone who can open the page can stop a machine.
- **A software stop button is not an emergency stop.** Real machines need a hardware safety circuit.
- **A killed device starts as "running"** when it comes back, even if it was stopped before. It does not save its state.
- **Alerts can be lost if the ingest service crashes** after saving an alert and before the broker confirms it. The alert is still in the database.
- SQLite keeps one hour of readings. This is enough for a demo, not for a factory.
- 48 sensors is a small load. This project does not measure how many devices Mosquitto can handle.
