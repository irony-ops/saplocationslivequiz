import { mqttClient } from "../src/mqtt.ts";

const topic = `saploc/v1/smoke${Date.now().toString(36)}/state`;

await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => {
    client.close();
    reject(new Error("MQTT relay did not echo a message within 20s"));
  }, 20000);
  const client = mqttClient({
    onStatus: (up, broker) => {
      console.log(up ? `relay up ${broker}` : `relay down ${broker}`);
      if (!up) return;
      client.subscribe(topic);
      setTimeout(() => client.publish(topic, JSON.stringify({ t: "ping", n: 1 }), false), 400);
    },
    onMessage: (got, payload) => {
      if (got === topic && payload.includes("ping")) {
        clearTimeout(timer);
        client.close();
        console.log("mqtt ok");
        resolve();
      }
    },
  });
});
