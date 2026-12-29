🚀 Day 15/21 (Advanced Backend & System Design) — MQTT → Factory Sensor Monitoring

Problem:
A factory can have thousands of small sensors on a weak network. If one goes silent, is everything fine, or is it dead?

sensors --> broker --> dashboard
                   --> backend --> database
stop button --> backend --> broker --> machine

How MQTT helps:
1. Devices publish to a broker. Programs subscribe by topic. They never connect to each other.
2. QoS sets how hard we try: 0 for readings, 1 for alerts, 2 for the stop command.
3. QoS is between a client and the broker, not end to end. So the machine confirms the stop itself.
4. Retained messages give a new dashboard the last known state right away.
5. Last Will: a device leaves a message with the broker, sent only if it disappears without a goodbye.

Definitions:
• Broker: the server in the middle that passes messages on
• Topic: the label of a message, like factory/line1/machine3/temperature
• Keep-alive: how long a device may be silent before the broker starts to give up on it
• QoS: at most once (0), at least once (1), exactly once (2)

The Project:
16 machines, 48 simulated sensors, a Mosquitto broker, a Node.js + TypeScript backend, and a React dashboard.
I kill one device process. The broker publishes its Last Will and the dashboard shows it offline. Then I open a new dashboard, and it already knows.

Real log lines (the sensor data is simulated):
[COMMAND]  Sending "stop" to line1/machine2 with QoS 2 (command 6028a854)
[STATE]    line1/machine2 confirms: stopped (command 6028a854)
[LWT]      line1/machine3 is OFFLINE: the broker published its Last Will
[ONLINE]   line1/machine3 connected

What I learned: a fast kill and a silent device are different failures. In my test, the kill was found in about 45 ms. The frozen device took 7 to 8 seconds, because the broker had to wait for the keep-alive.

💼 Open to Backend & Distributed Systems opportunities

Code -> https://github.com/Tejas-lab-source/day15-advancedbackend-systemdesign

#MQTT #SystemDesign #BackendDevelopment #IoT #NodeJS #DistributedSystems
