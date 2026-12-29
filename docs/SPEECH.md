# Speech

Word count: 228 words (about 1.5 minutes)

A factory can have thousands of small sensors on a weak network. If one goes silent, how do you know? Maybe nothing changed. Maybe it is dead.

MQTT is a light messaging protocol made for this. It works like a group chat. Each sensor posts its message once, to a server in the middle, called a broker. Anyone who joined that topic gets it.

I built a small factory with sixteen machines and forty-eight simulated sensors. If a normal reading is lost, that is fine, the next one comes soon. Alerts are sent until the broker confirms them. And I can stop a machine from this dashboard. The machine itself tells me when it has stopped.

Now let me break something. I kill the process of machine three. It has no time to say goodbye. But when it connected, it left a message with the broker: if I disappear, tell everyone. That is called the Last Will. Now the machine is red.

Next, I open a new dashboard. It shows the same offline machine right away, because the broker kept the last state.

With many more devices, one broker is not enough. You need a group of brokers, and often Kafka behind them to store the history.

My main lesson: when the broker has my message, the machine may not have it yet. So the machine must confirm.

---

# 30-second version

Word count: 87 words

How do you know when a small sensor in a big factory dies?

With MQTT, every device talks to a server in the middle, called a broker. When it connects, it leaves a message: if I disappear, tell everyone.

Here I kill one machine. It cannot say goodbye, but the broker tells everyone, and it turns red. I open a new dashboard, and it already knows, because the broker keeps the last state.

This is day fifteen of my backend series. The code is in the post.
