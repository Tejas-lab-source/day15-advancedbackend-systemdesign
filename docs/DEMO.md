# Recording plan

Total time: about 1 minute 30 seconds. The words come from [SPEECH.md](SPEECH.md).

## Before recording

1. Start Docker Desktop. Close heavy programs. The project used about 760 MB of memory in our test, plus Docker itself.
2. Start fresh, so there are no old alerts. **This deletes the stored readings and passwords of this project.** New ones are created.

   ```bash
   docker compose down -v
   ```

   ```bash
   docker compose up --build -d
   ```

3. Open http://localhost:8080 and wait until it shows **Running 16**.
4. Set the screen to 1920 × 1080 and the browser zoom to 100%. Press F11 for full screen. The page should fit without scrolling.
5. Pick the light or dark theme with the button at the top right. New dashboard tabs use the same theme.
6. Optional: open a terminal with large text for the logs.

   ```bash
   docker compose logs -f --no-log-prefix ingest
   ```

7. Turn off notifications. Do one full practice run, then click **Bring back** and **Start machine**, and reload the page.

## The recording

| Time | Click or show | Speech line |
|---|---|---|
| 0:00 to 0:10 | The full dashboard, everything green. Do not click | "A factory can have thousands of small sensors on a weak network…" |
| 0:10 to 0:26 | Move the mouse slowly over a few machines and the changing numbers | "MQTT is a light messaging protocol made for this. It works like a group chat…" |
| 0:26 to 0:40 | Point at **Running 16**, then at **Readings stored** | "I built a small factory with sixteen machines…" |
| 0:40 to 0:46 | Click **Line 1, Machine 2**, then **Stop machine**. It turns to STOPPED, and the panel says "Confirmed by the machine" | "And I can stop a machine from this dashboard. The machine itself tells me when it has stopped." |
| 0:46 to 0:53 | Click **Line 1, Machine 3** | "Now let me break something." |
| 0:53 to 1:06 | Click **Kill process**. The card turns red. Point at "Last Will: device offline" in the message list | "I kill the process of machine three…" to "Now the machine is red." |
| 1:06 to 1:14 | Click **Open new dashboard**. Point at the red card, then at **Retained state on open** | "Next, I open a new dashboard…" |
| 1:14 to 1:23 | Stay on the new dashboard, or show the architecture diagram in the README | "With many more devices, one broker is not enough…" |
| 1:23 to 1:31 | Back to the dashboard | "My main lesson…" |

### 30-second version

| Time | Click or show | Speech line |
|---|---|---|
| 0:00 to 0:14 | The full dashboard, Line 1, Machine 3 selected | "How do you know when a small sensor…" and "With MQTT…" |
| 0:14 to 0:28 | Click **Kill process**, then **Open new dashboard** | "Here I kill one machine…" |
| 0:28 to 0:35 | Stay on the new dashboard | "This is day fifteen…" |

### Optional extra: the slow failure

Click **Freeze device** on any machine. Nothing happens for several seconds, then it turns red.
Say: "This one did not crash, it just went silent. So the broker waits for the keep-alive time."
It takes about 7 to 8 seconds, so cut the waiting part from the video.

## If something goes wrong

| Problem | What to do |
|---|---|
| The page does not open | Run `docker compose ps`. The broker, ingest and simulator should be "healthy". If not, run `docker compose logs` and read the last lines |
| "port is already allocated" | Copy `.env.example` to `.env`, change the port, and start again |
| "No broker connection" at the top | Port 9001 may be used or blocked. Change `MQTT_WS_PORT` in `.env` and start again |
| **Kill process** is grey | The machine is already offline. Click **Bring back** first |
| **Stop machine** is not there | The machine is already stopped, so the button says **Start machine** |
| A machine shows a red number and an alert by itself | This is normal. The simulator makes a random spike now and then. Keep going |
| The new tab is blocked | Allow pop-ups for localhost, or open http://localhost:8080 in a new tab yourself |
| The buttons fail during recording | Use the terminal: `docker compose exec simulator node scripts/failure-demo.ts kill line1/machine3` |
| Everything is strange | Run `docker compose down -v`, then `docker compose up --build -d` |
