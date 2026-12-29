# MQTT, from zero

## 1. The problem

Imagine you have 50 friends and you want to know if each one is fine.

You could call every friend every two seconds and ask "any news?". Most of the time the answer is "no".
You waste your time, their battery and the phone network. If a friend's phone dies, you just hear nothing.

A factory has the same problem. It has thousands of small sensors. A **sensor** is a device that measures something, like temperature.
These devices have little memory, sometimes a battery, and often a weak network that drops.
Many programs want their data: a dashboard, a database, an alarm system.
If every sensor had to talk to every program, there would be far too many connections.

## 2. The simple idea

- Put one server in the middle. It is called the **broker**.
- Each device sends its message to the broker once, with a label. The label is called a **topic**.
- Programs tell the broker which topics they want.
- The broker passes on the messages. It can also tell everyone when a device disappears.

It works like a group chat. You post once, and everyone in the group gets it. You do not need to know who is in the group.

**MQTT** is the set of rules (the **protocol**) for this conversation. It runs on top of **TCP**, the normal internet connection that keeps bytes in order.
In this project the broker is **Mosquitto**, a small open-source MQTT broker.

## 3. How it works, step by step

**Publish/subscribe.** To send a message is to **publish**. To ask for messages is to **subscribe**.
A **client** is any program connected to the broker. The sender and the receiver never connect to each other. They only know the broker and the topic.

```mermaid
sequenceDiagram
  participant D as Device (line1/machine3)
  participant B as Broker
  participant U as Dashboard
  D->>B: CONNECT (keep-alive 5 s, Last Will = "offline")
  B-->>D: CONNACK
  D->>B: PUBLISH status "online" (retained)
  U->>B: SUBSCRIBE factory/#35;
  B-->>U: retained status "online"
  loop every 2 seconds
    D->>B: PUBLISH temperature (QoS 0)
    B->>U: PUBLISH temperature
  end
  Note over D: Process is killed. No DISCONNECT is sent.
  B->>U: PUBLISH status "offline" (the Last Will)
  participant N as New dashboard
  N->>B: SUBSCRIBE factory/#35;
  B-->>N: retained status "offline" and last readings
```

### Topics and wildcards

A topic is text with levels, split by `/`. Example: `factory/line1/machine3/temperature`.

A subscriber can use a **wildcard**, a symbol that matches many topics:

| Filter | Matches | Does not match |
|---|---|---|
| `factory/+/+/temperature` | the temperature of every machine | `factory/line1/temperature` |
| `factory/line1/#` | everything about line 1 | `factory/line2/machine1/status` |

`+` means exactly one level. `#` means all levels below, and it must be the last character.
Wildcards are only for subscribing. You cannot publish to a wildcard.

### QoS 0, 1 and 2

**QoS** means Quality of Service. It says how hard two sides try to deliver a message.

| QoS | Promise | How | Packets | We use it for |
|---|---|---|---|---|
| 0 | At most once | Send and forget | PUBLISH | Readings |
| 1 | At least once, maybe twice | Wait for a confirmation. Send again if it did not come | PUBLISH, PUBACK | Alerts, status |
| 2 | Exactly once | Two-step handshake with a message number, so a repeat is recognised | PUBLISH, PUBREC, PUBREL, PUBCOMP | Stop command |

**QoS is not end to end. It is between one client and the broker.** A message makes two separate trips:

```text
ingest --(QoS 2)--> broker --(QoS 2)--> device
        trip 1               trip 2
```

Trip 1 uses the QoS chosen by the **publisher**. Trip 2 uses the **lower** of the published QoS and the QoS the **subscriber** asked for.
So if you publish with QoS 2 and the subscriber asked for QoS 0, the second trip is QoS 0. Our tests prove this with the real broker.

When trip 1 is finished, the publisher knows only that **the broker** has the message.
It does not know if any device got it. There may be no subscriber at all.
If you need to know, the receiver must send its own answer. Our machine does this on its `state` topic.

### Retained messages

Normally, the broker passes a message on and forgets it. If you subscribe later, you missed it.

A **retained** message is different. The broker keeps the **last one** for each topic.
A new subscriber gets it immediately. It is like a note on a notice board: the new note replaces the old one, and anyone who walks in can read it.

Retained is not history. There is only one message per topic. To delete it, publish an empty retained message to that topic.

### Keep-alive and Last Will

How does the broker know a device is gone?

**Keep-alive** is a time limit that the device chooses when it connects. The device must send something within this time.
If it has nothing to say, it sends a tiny ping (PINGREQ). If the broker hears nothing for **1.5 times** the keep-alive, it closes the connection.

The **Last Will** is a message the device gives to the broker when it connects. It says: "publish this if I disappear."
It is like a letter you leave with a friend. If you come home safely and say goodbye, the friend throws it away.
In MQTT, the goodbye is the DISCONNECT packet.

### Persistent sessions

A **session** is what the broker remembers about one client: its subscriptions and the messages waiting for it.

With a **clean** session, everything is forgotten when the client leaves.
With a **persistent** session, the broker keeps the subscriptions and stores QoS 1 and 2 messages while the client is away.
The client needs the same **client ID** (its unique name) when it returns. In MQTT 5, the client also says how long the session should be kept.

Do not mix this up with retained messages. Retained: the last value, for anyone. Persistent session: all waiting messages, for one known client.

### Small packets

Every MQTT packet starts with a **fixed header** that can be as small as **2 bytes**. A ping is only 2 bytes in total.
A PUBLISH also carries the topic name, a few more bytes and your data.

We compared one of our readings (33 bytes of data) in both formats:

| | Total | Extra bytes around the data |
|---|---|---|
| MQTT PUBLISH, QoS 0 | 72 bytes | 39 bytes, and 34 of them are the topic name |
| Small HTTP POST request | 161 bytes | 128 bytes, before any response |

Repeat it with `docker compose exec simulator npm run packet-size`. TCP/IP headers are not counted.
Notice that a long topic name costs more than the MQTT header. MQTT 5 has **topic aliases**, short numbers that replace the name after the first message.

## 4. How our code does it

**The topic layout is in one file**, `shared/topics.ts`, used by the device, the backend and the browser:

```ts
export function topicFor(line: string, machine: string, channel: Channel): string {
  return `factory/${line}/${machine}/${channel}`;
}
```

**The device gives its Last Will when it connects**, in `simulator/device.ts`. Each device is its own process, so we can really kill it:

```ts
keepalive: config.keepAliveSeconds,
will: { topic: statusTopic, payload: Buffer.from(JSON.stringify(lastWill)), qos: 1, retain: true },
```

The will is retained and uses the same topic as "online". So it replaces the old "online" note.
When the device returns, it publishes "online" again and replaces "offline".

**Readings use QoS 0 and are retained**, also in `simulator/device.ts`:

```ts
client.publish(topicFor(line, machine, sensor), JSON.stringify(reading), { qos: 0, retain: true });
```

**The backend subscribes with `+` and uses a persistent session**, in `ingest/mqtt.ts`:

```ts
clientId: "ingest-service",
clean: false,
properties: { sessionExpiryInterval: 3600 },
```

If the backend restarts, it still gets every status change that happened while it was away.
It does not get the QoS 0 readings from that time. They are lost, and we accept that.

**An alert is raised once per problem**, in `ingest/alerts.ts`. The value must fall clearly below the limit before a new alert is possible.
The alert has a unique ID. The dashboard drops an alert if it already has that ID, because QoS 1 can deliver twice.

**The stop command** goes like this:

1. The browser sends an HTTP request to `ingest/main.ts`. If the machine is offline, the answer is an error (409).
2. `ingest/mqtt.ts` publishes the command with QoS 2: `client.publishAsync(topicFor(line, machine, "cmd"), JSON.stringify(command), { qos: 2 })`
3. The device subscribed to `cmd` with QoS 2, so trip 2 is also QoS 2.
4. The device stops and publishes its `state` with the same command ID.
5. The button changes from "Stopping…" only when the browser sees that ID. This is the real end-to-end confirmation.

**The dashboard talks to the broker directly**, in `dashboard/src/useFactory.ts`. Browsers cannot open raw TCP connections, so it uses MQTT inside a **WebSocket**, a two-way connection that browsers support:

```ts
c.subscribe("factory/#", { qos: 2 });
```

It counts messages with `packet.retain` set to true. These are the stored copies, and this is the "Retained state on open" number.

**Passwords and rules** are in `broker/`. `setup.sh` creates a random password for each user, and `acl` says who may read or write each topic.
An **ACL** is an access control list. The browser's user can only read.

## 5. What happens when things fail

| Failure | What happens | In this project |
|---|---|---|
| Device process is killed | The operating system closes its TCP connection. The broker sees this at once and publishes the Last Will | "Kill process": about 45 ms in our runs |
| Device hangs, loses power, or its cable is cut | Nobody closes the connection. The broker waits 1.5 times the keep-alive, then publishes the Last Will | "Freeze device": 7 to 8 s in our runs, with a 5 s keep-alive |
| Device shuts down properly | It publishes "offline" itself and sends DISCONNECT. The broker throws the will away | `docker compose stop simulator` |
| A reading is lost | Nothing. The next one comes 2 seconds later | QoS 0 |
| A confirmation (PUBACK) is lost with the connection | After reconnecting, the sender sends the message again, so the receiver may see it twice | The alert ID lets us drop the copy |
| Backend restarts | The broker keeps its QoS 1 messages | Persistent session, one hour |
| A stop command is sent to an offline machine | We refuse it. Devices use a clean session, so an old "stop" or "start" cannot arrive hours later | HTTP error 409 |
| A stop command is sent to a device that just froze | It still looks online for a few seconds, so we send the command. No confirmation comes, and the dashboard says so after 8 s | "No confirmation from the machine" |
| Broker restarts | No messages move for a moment. Clients reconnect. Retained messages and sessions come back from disk | `persistence true` in `mosquitto.conf` |

The first two rows are the most important. **A kill is found fast because TCP is closed. A silent device is found slowly, by keep-alive.**

A freeze takes up to about 1.5 times the keep-alive, counted from the last packet the broker got.
The broker checks timeouts about once per second, so it is not exact.

A shorter keep-alive finds problems sooner, but it uses more data and battery, and a slow network can cause false alarms.

If the broker crashes and cannot save, Mosquitto can lose recent retained messages and waiting messages. We save every 30 seconds.

## 6. With many servers and many users

**One broker is a single point of failure.** This means: if it stops, everything stops. It is also a limit on size.
The open-source Mosquitto we use runs as one broker. Brokers such as EMQX, HiveMQ and VerneMQ can run as a **cluster**, a group of servers that work as one.
Clients connect through a **load balancer**, which spreads connections over the servers.

**One backend may be too slow.** If you start two normal copies of our ingest service, both get every message, and every reading is stored twice.
MQTT 5 has **shared subscriptions** for this. The copies subscribe to `$share/ingest/factory/+/+/temperature`, and each message goes to only one of them.
They also need different client IDs. If two clients use the same ID, the broker closes the older one.
The alert rule keeps its memory inside one process, so it would need a shared store, or all messages of one machine must go to the same copy.

**Everyone reconnects together.** After a broker restart, thousands of devices connect at the same moment. This is called a **reconnect storm**.
Devices should wait a random time before they retry.

**Slow subscribers.** The broker stores waiting messages in memory. You must set limits, or one slow client can fill it.

**Many dashboards.** Sending all raw data to every browser does not scale. Subscribe only to the line on the screen, and let the backend send summaries.

**Long history.** MQTT does not store history. Put the data in a time-series database, or in Kafka.

## 7. When to use it

**Good for:** many small devices, weak or expensive networks, live updates to many receivers, commands to devices behind a home or factory router. The device opens the connection, so the router needs no open port.

**Not good for:** replaying old messages, big files, request and response APIs, or heavy data pipelines between servers.

| | MQTT | Kafka | HTTP polling | WebSocket | RabbitMQ (AMQP) |
|---|---|---|---|---|---|
| Main idea | Light pub/sub for devices | Stored log of events | Ask again and again | Open two-way pipe | Queues for work between services |
| Typical clients | Very many small devices | Fewer, strong servers | Anything | Browsers and apps | Backend services |
| Keeps history | No, only the last retained message | Yes, for a time you choose | No | No | Usually until a message is processed |
| Replay old messages | No | Yes | No | No | Not with normal queues |
| Finds dead devices | Yes, keep-alive and Last Will | Not made for it | No | You build it | Partly, with heartbeats |
| Client size | Very small | Large | Small | Small | Medium |

### MQTT and Kafka together

They solve different problems, and factories often use both.

```text
sensors --MQTT--> broker --bridge--> Kafka --> database, analytics, machine learning
        edge (factory floor)         backend (data centre)
```

The **edge** is the place where the devices are. MQTT works well there: thousands of connections, tiny packets, Last Will.
Kafka is good in the backend. It stores all events in order inside each **partition** (one part of a topic), and many services can read them again later.
A **bridge** is a small program, such as a Kafka Connect connector, that copies messages from MQTT to Kafka.
Use the machine name as the Kafka key, so the messages of one machine stay in order.

This project has no Kafka. 48 sensors do not need it.

## 8. Common mistakes and wrong beliefs

- **"QoS 2 means the device got it."** No. QoS is between a client and the broker. Ask the device to confirm.
- **"QoS 2 is best, use it everywhere."** It needs four packets for each trip. Use QoS 0 when the next message replaces this one.
- **"QoS 2 means my action runs exactly once."** It covers delivery only. If the program crashes in the middle of its work, that is your problem. Make the action safe to repeat. "Stop" is safe to repeat. "Move 5 cm" is not.
- **"The Last Will is sent at once in every failure."** Only if TCP closes. If the network goes silent, the broker waits for the keep-alive.
- **"The Last Will is sent on every disconnect."** Not after a normal DISCONNECT.
- **"Retained messages are history."** Only the last message for each topic.
- **Retaining commands.** A device that restarts would get the old command again.
- **Forgetting to publish "online" after a reconnect.** The retained "offline" would stay there.
- **Two clients with the same client ID.** They keep pushing each other out.
- **"MQTT is safe by default."** It has a username and password, but without TLS they travel as plain text.
- **"MQTT is a message queue."** The old name suggests it, but it is publish/subscribe. By default, every subscriber gets a copy.

## 9. Interview questions

**1. What is MQTT, and why not just use HTTP?**
A light publish/subscribe protocol over TCP. The device keeps one connection open and sends small packets. The broker can push messages to it at any time. With HTTP, the device would have to keep asking.

**2. Explain the three QoS levels.**
0 is at most once. 1 is at least once, so duplicates are possible. 2 is exactly once, with a four-packet handshake. Each one is between a client and the broker, not end to end.

**3. A publisher uses QoS 2 and a subscriber uses QoS 0. What happens?**
The publisher's trip uses QoS 2. The subscriber's trip uses the lower one, QoS 0. So the message can still be lost on the second trip.

**4. How do you detect a dead device?**
With keep-alive and a retained Last Will on a status topic. If TCP closes without DISCONNECT, the will is published at once. If the device is silent, it is published after 1.5 times the keep-alive.

**5. What is the difference between a retained message and a persistent session?**
Retained: the last message on a topic, for any new subscriber. Persistent session: all missed QoS 1 and 2 messages, for one client that returns with the same ID.

**6. How do you know a machine really stopped?**
QoS 2 only says the broker has the command. The machine publishes its new state with the command ID, and we wait for that.

**7. How would you scale this to a million devices?**
A clustered broker behind a load balancer, shared subscriptions for the backend, random reconnect delays, and Kafka behind the broker to store and replay data. I would load test before I promise a number.

**8. MQTT or Kafka?**
MQTT to connect many small devices on weak networks. Kafka to store and process large streams between servers. Often both, with a bridge between them.

## 10. Read this just before recording

1. MQTT is a light messaging protocol for small devices on weak networks.
2. Devices publish to a broker. Programs subscribe by topic. They never connect to each other.
3. `+` matches one level, `#` matches everything below.
4. QoS 0 can lose a message, QoS 1 can repeat it, QoS 2 delivers it once.
5. QoS is between a client and the broker, not end to end. The machine confirms the stop itself.
6. A retained message is the last value, kept by the broker for new subscribers.
7. The Last Will is a message left with the broker, published if the device disappears.
8. A killed process is found at once because TCP closes. A frozen one needs 1.5 times the keep-alive.
9. A persistent session keeps missed QoS 1 and 2 messages for one client.
10. At scale: a broker cluster, shared subscriptions, and Kafka behind MQTT for history.
