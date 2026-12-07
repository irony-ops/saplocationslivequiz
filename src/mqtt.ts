/**
 * Minimal MQTT 3.1.1 client over secure websockets.
 * Enough for QoS 0 publish/subscribe against a public broker. No Node polyfills.
 */

const BROKERS = ["wss://broker.hivemq.com:8884/mqtt", "wss://broker.emqx.io:8084/mqtt"];

type Frame = { header: number; body: Uint8Array };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function concat(parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function mqttString(s: string): Uint8Array {
  const bytes = encoder.encode(s);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = bytes.length >> 8;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function encodeRemaining(n: number): Uint8Array {
  const out: number[] = [];
  do {
    let digit = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) digit |= 0x80;
    out.push(digit);
  } while (n > 0);
  return Uint8Array.from(out);
}

function packet(header: number, body: Uint8Array): Uint8Array {
  return concat([Uint8Array.of(header), encodeRemaining(body.length), body]);
}

function readFrames(buffer: Uint8Array): { frames: Frame[]; rest: Uint8Array } {
  const frames: Frame[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    if (offset + 2 > buffer.length) break;
    const header = buffer[offset];
    let multiplier = 1;
    let value = 0;
    let i = offset + 1;
    let encoded = 0;
    let digit = 0;
    let incomplete = false;
    do {
      if (i >= buffer.length) {
        incomplete = true;
        break;
      }
      digit = buffer[i++];
      value += (digit & 127) * multiplier;
      multiplier *= 128;
      encoded += 1;
      if (encoded > 4) throw new Error("bad mqtt length");
    } while (digit & 128);
    if (incomplete) break;
    if (value > 1_000_000) throw new Error("mqtt packet too large");
    if (i + value > buffer.length) break;
    frames.push({ header, body: buffer.slice(i, i + value) });
    offset = i + value;
  }
  return { frames, rest: buffer.slice(offset) };
}

function decodePublish(header: number, body: Uint8Array): { topic: string; payload: string } | null {
  if (body.length < 2) return null;
  const tlen = (body[0] << 8) | body[1];
  if (2 + tlen > body.length) return null;
  const topic = decoder.decode(body.slice(2, 2 + tlen));
  let start = 2 + tlen;
  const qos = (header >> 1) & 0x03;
  if (qos > 0) start += 2;
  if (start > body.length) return null;
  return { topic, payload: decoder.decode(body.slice(start)) };
}

export type MqttHandle = {
  subscribe: (topic: string) => void;
  publish: (topic: string, payload: string, retain?: boolean) => void;
  close: () => void;
};

export function mqttClient(opts: {
  onStatus: (up: boolean, broker: string) => void;
  onMessage: (topic: string, payload: string) => void;
}): MqttHandle {
  const subs = new Set<string>();
  const retained = new Map<string, string>();
  let socket: WebSocket | null = null;
  let buffer = new Uint8Array(0) as Uint8Array<ArrayBufferLike>;
  let alive = true;
  let opened = false;
  let brokerIndex = 0;
  let packetId = 1;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let currentBroker = "";

  function clientId(): string {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    return "sl" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function send(data: Uint8Array) {
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(data);
  }

  function connectPacket(): Uint8Array {
    const body = concat([
      mqttString("MQTT"),
      Uint8Array.of(0x04, 0x02, 0x00, 0x1e),
      mqttString(clientId()),
    ]);
    return packet(0x10, body);
  }

  function subscribePacket(topic: string): Uint8Array {
    const id = packetId++;
    if (packetId > 65535) packetId = 1;
    const body = concat([Uint8Array.of(id >> 8, id & 0xff), mqttString(topic), Uint8Array.of(0)]);
    return packet(0x82, body);
  }

  function publishPacket(topic: string, payload: string, retain: boolean): Uint8Array {
    const body = concat([mqttString(topic), encoder.encode(payload)]);
    return packet(retain ? 0x31 : 0x30, body);
  }

  function flush() {
    for (const topic of subs) send(subscribePacket(topic));
    for (const [topic, payload] of retained) send(publishPacket(topic, payload, true));
  }

  function failOver() {
    opened = false;
    opts.onStatus(false, currentBroker);
    if (!alive) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      brokerIndex = (brokerIndex + 1) % BROKERS.length;
      open();
    }, 800);
  }

  function open() {
    if (!alive) return;
    try {
      socket?.close();
    } catch {
      /* ignore */
    }
    buffer = new Uint8Array(0);
    currentBroker = BROKERS[brokerIndex % BROKERS.length];
    let ws: WebSocket;
    try {
      ws = new WebSocket(currentBroker, ["mqtt"]);
    } catch {
      failOver();
      return;
    }
    socket = ws;
    ws.binaryType = "arraybuffer";
    const timer = setTimeout(() => {
      if (ws.readyState !== WebSocket.OPEN) {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
      }
    }, 7000);
    ws.onopen = () => {
      clearTimeout(timer);
      send(connectPacket());
    };
    ws.onerror = () => {
      clearTimeout(timer);
    };
    ws.onclose = () => {
      clearTimeout(timer);
      clearInterval(pingTimer);
      if (socket === ws) failOver();
    };
    ws.onmessage = (ev) => {
      const chunk = new Uint8Array(ev.data as ArrayBuffer);
      const merged = new Uint8Array(buffer.length + chunk.length);
      merged.set(buffer, 0);
      merged.set(chunk, buffer.length);
      let parsed: { frames: Frame[]; rest: Uint8Array };
      try {
        parsed = readFrames(merged);
      } catch {
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        return;
      }
      buffer = parsed.rest;
      for (const frame of parsed.frames) {
        const kind = frame.header >> 4;
        if (kind === 2) {
          const code = frame.body[1];
          if (code !== 0) {
            ws.close();
            return;
          }
          opened = true;
          opts.onStatus(true, currentBroker);
          flush();
          clearInterval(pingTimer);
          pingTimer = setInterval(() => send(Uint8Array.of(0xc0, 0x00)), 20000);
        } else if (kind === 3) {
          const pub = decodePublish(frame.header, frame.body);
          if (pub) opts.onMessage(pub.topic, pub.payload);
        }
      }
    };
  }

  open();

  return {
    subscribe(topic: string) {
      subs.add(topic);
      if (opened) send(subscribePacket(topic));
    },
    publish(topic: string, payload: string, retain = false) {
      if (retain) retained.set(topic, payload);
      if (opened) send(publishPacket(topic, payload, retain));
    },
    close() {
      alive = false;
      clearTimeout(retryTimer);
      clearInterval(pingTimer);
      try {
        socket?.close();
      } catch {
        /* ignore */
      }
    },
  };
}
