import { relayOnly } from "./base";
import type { PublicState, UpMessage } from "./engine";
import { mqttClient, type MqttHandle } from "./mqtt";

export type LinkStatus = {
  relay: "connecting" | "up" | "down";
  direct: "connecting" | "up" | "down" | "off";
  broker: string;
};

export type GalleryItem = { t: "gallery-item"; room: string; index: number; total: number; img: string };
export type DownMessage = PublicState | { t: "closed"; room: string } | GalleryItem;

type PeerLike = { destroy: () => void };

type PeerConn = {
  open: boolean;
  send: (data: string) => void;
  on: (ev: string, cb: (data?: unknown) => void) => void;
};

type PeerHost = PeerLike & {
  on: (ev: string, cb: (conn?: PeerConn) => void) => void;
};

type PeerPlayer = PeerLike & {
  on: (ev: string, cb: () => void) => void;
  connect: (id: string, opts?: object) => PeerConn;
};

function topics(room: string) {
  const root = `saploc/v1/${room}`;
  return { up: `${root}/up`, state: `${root}/state` };
}

function parse(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

async function openHostPeer(
  room: string,
  sends: Set<(data: string) => void>,
  onMessage: (msg: UpMessage) => void,
  onDirect: (state: LinkStatus["direct"]) => void,
): Promise<PeerLike | null> {
  try {
    const mod = (await import("peerjs")) as unknown as { default: new (id?: string, opts?: object) => PeerHost };
    const peer = new mod.default(`saploc-${room}`, { debug: 0 });
    peer.on("open", () => onDirect("up"));
    peer.on("error", () => onDirect("down"));
    peer.on("connection", (conn) => {
      if (!conn) return;
      const send = (data: string) => {
        if (conn.open) conn.send(data);
      };
      sends.add(send);
      conn.on("data", (data) => {
        const msg = typeof data === "string" ? parse(data) : data;
        if (msg && typeof msg === "object" && "t" in (msg as object)) onMessage(msg as UpMessage);
      });
      conn.on("close", () => sends.delete(send));
      conn.on("error", () => sends.delete(send));
    });
    return peer;
  } catch {
    onDirect("down");
    return null;
  }
}

export function hostLink(
  room: string,
  onMessage: (msg: UpMessage) => void,
  onStatus: (status: LinkStatus) => void,
) {
  const status: LinkStatus = {
    relay: "connecting",
    direct: relayOnly() ? "off" : "connecting",
    broker: "",
  };
  const emit = () => onStatus({ ...status });
  const { up, state } = topics(room);
  const sends = new Set<(data: string) => void>();
  let peer: PeerLike | null = null;

  const mqtt: MqttHandle = mqttClient({
    onStatus: (upNow, broker) => {
      status.relay = upNow ? "up" : "down";
      status.broker = broker;
      emit();
    },
    onMessage: (_topic, payload) => {
      const msg = parse(payload);
      if (msg && typeof msg === "object" && "t" in msg) onMessage(msg as UpMessage);
    },
  });
  mqtt.subscribe(up);

  if (!relayOnly()) {
    void openHostPeer(room, sends, onMessage, (direct) => {
      status.direct = direct;
      emit();
    }).then((handle) => {
      peer = handle;
    });
  }

  function publishRaw(raw: string) {
    mqtt.publish(state, raw, true);
    for (const send of sends) {
      try {
        send(raw);
      } catch {
        sends.delete(send);
      }
    }
  }

  return {
    publishState(next: PublicState) {
      publishRaw(JSON.stringify(next));
    },
    publishEvent(msg: GalleryItem) {
      const raw = JSON.stringify(msg);
      mqtt.publish(state, raw, false);
      for (const send of sends) {
        try {
          send(raw);
        } catch {
          sends.delete(send);
        }
      }
    },
    closeRoom() {
      publishRaw(JSON.stringify({ t: "closed", room }));
    },
    close() {
      mqtt.close();
      try {
        peer?.destroy();
      } catch {
        /* ignore */
      }
    },
  };
}

export type HostLink = ReturnType<typeof hostLink>;

export function playerLink(
  room: string,
  onMessage: (msg: DownMessage) => void,
  onStatus: (status: LinkStatus) => void,
) {
  const status: LinkStatus = {
    relay: "connecting",
    direct: relayOnly() ? "off" : "connecting",
    broker: "",
  };
  const emit = () => onStatus({ ...status });
  const { up, state } = topics(room);
  let peerSend: ((data: string) => void) | null = null;
  let peer: PeerLike | null = null;

  const mqtt = mqttClient({
    onStatus: (upNow, broker) => {
      status.relay = upNow ? "up" : "down";
      status.broker = broker;
      emit();
    },
    onMessage: (topic, payload) => {
      if (topic !== state) return;
      const msg = parse(payload) as DownMessage | null;
      if (msg && (msg.t === "state" || msg.t === "closed" || msg.t === "gallery-item")) onMessage(msg);
    },
  });
  mqtt.subscribe(state);

  if (!relayOnly()) {
    void (async () => {
      try {
        const mod = (await import("peerjs")) as unknown as { default: new (id?: string, opts?: object) => PeerPlayer };
        const node = new mod.default(undefined, { debug: 0 });
        peer = node;
        node.on("error", () => {
          status.direct = "down";
          emit();
        });
        node.on("open", () => {
          const conn = node.connect(`saploc-${room}`, { reliable: true });
          const giveUp = setTimeout(() => {
            if (status.direct === "connecting") {
              status.direct = "down";
              emit();
            }
          }, 8000);
          conn.on("open", () => {
            clearTimeout(giveUp);
            status.direct = "up";
            peerSend = (data: string) => conn.send(data);
            emit();
          });
          conn.on("data", (data) => {
            const msg = (typeof data === "string" ? parse(data) : data) as DownMessage | null;
            if (msg && (msg.t === "state" || msg.t === "closed" || msg.t === "gallery-item")) onMessage(msg);
          });
          conn.on("error", () => {
            status.direct = "down";
            peerSend = null;
            emit();
          });
          conn.on("close", () => {
            peerSend = null;
            if (status.direct === "up") {
              status.direct = "down";
              emit();
            }
          });
        });
      } catch {
        status.direct = "down";
        emit();
      }
    })();
  }

  return {
    send(msg: UpMessage) {
      const raw = JSON.stringify(msg);
      mqtt.publish(up, raw, false);
      try {
        peerSend?.(raw);
      } catch {
        peerSend = null;
      }
    },
    close() {
      mqtt.close();
      try {
        peer?.destroy();
      } catch {
        /* ignore */
      }
    },
  };
}

export type PlayerLink = ReturnType<typeof playerLink>;
