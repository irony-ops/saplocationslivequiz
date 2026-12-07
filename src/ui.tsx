import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { assetUrl } from "./base";
import { cloudLabel, cloudTokens } from "./cloud";
import type { PublicPlayer } from "./engine";

const INK = ["#0070F2", "#00144A", "#256F3A", "#E76500", "#7858FF"];

export function Photos({
  photos,
  alt,
  credit,
  children,
}: {
  photos: string[];
  alt: string;
  credit?: string;
  children?: ReactNode;
}) {
  const count = Math.min(4, photos.length);
  const layout = count <= 1 ? "one" : count === 2 ? "two" : count === 3 ? "three" : "four";
  const tiles = photos.slice(0, count);
  return (
    <div className={"photo-wrap collage collage-" + layout}>
      {tiles.map((src, i) => (
        <img
          key={src}
          className={"tile tile-" + i}
          src={assetUrl(src)}
          alt={i === 0 ? alt : ""}
        />
      ))}
      {credit ? <p className="collage-credit">{credit}</p> : null}
      {children}
    </div>
  );
}

export function PhotoCarousel({ photos, alt }: { photos: string[]; alt: string }) {
  const [index, setIndex] = useState(0);
  const startX = useRef<number | null>(null);
  const key = photos.join("|");
  useEffect(() => setIndex(0), [key]);
  useEffect(() => {
    if (photos.length < 2) return;
    const timer = setInterval(() => setIndex((n) => (n + 1) % photos.length), 3000);
    return () => clearInterval(timer);
  }, [key, photos.length, index]);
  const src = assetUrl(photos[Math.min(index, photos.length - 1)] ?? photos[0]);
  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    startX.current = event.clientX;
  }
  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (startX.current == null || photos.length < 2) return;
    const dx = event.clientX - startX.current;
    startX.current = null;
    if (dx > 40) setIndex((n) => (n - 1 + photos.length) % photos.length);
    else if (dx < -40) setIndex((n) => (n + 1) % photos.length);
  }
  return (
    <div
      className="phone-photo"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        startX.current = null;
      }}
    >
      <img className="photo-backdrop" src={src} alt="" aria-hidden="true" />
      <img className="photo-main" src={src} alt={alt} />
      {photos.length > 1 && (
        <div className="dots dots-abs">
          {photos.map((_, i) => (
            <button
              key={i}
              className={i === index ? "on" : ""}
              aria-label={`Photo ${i + 1}`}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function WordCloud({ answers }: { answers: string[] }) {
  const tokens = cloudTokens(answers);
  if (tokens.length === 0) {
    return (
      <p className="waiting" data-testid="word-cloud">
        Waiting for the first thought…
      </p>
    );
  }
  const max = tokens[0].n;
  return (
    <div className="cloud" data-testid="word-cloud">
      {tokens.map((token) => {
        let hash = 0;
        for (const ch of token.text) hash = (hash * 33 + ch.charCodeAt(0)) >>> 0;
        const tilt = (hash % 7) - 3;
        const size = 0.95 + (token.n / max) * 2.05;
        return (
          <span
            key={token.text}
            style={{
              fontSize: `${size}rem`,
              color: INK[hash % INK.length],
              transform: `rotate(${tilt}deg)`,
            }}
          >
            {cloudLabel(token.text)}
          </span>
        );
      })}
    </div>
  );
}

export function Leaderboard({ players, showDelta }: { players: PublicPlayer[]; showDelta: boolean }) {
  const ranked = players
    .map((player, index) => ({ player, index }))
    .sort((a, b) => b.player.score - a.player.score || a.index - b.index);
  if (ranked.length === 0) {
    return <p className="empty-board">Nicknames land here as people join.</p>;
  }
  return (
    <ol className="board-list" data-testid="leaderboard">
      {ranked.map(({ player }, rank) => (
        <li key={player.id} data-testid="player-row" className={player.connected ? "" : "dim"}>
          <span className="rank">{rank + 1}</span>
          <span className="who">{player.name}</span>
          <span className="pts">{player.score.toLocaleString("en-US")}</span>
          {showDelta && (
            <span className={"delta" + (player.roundDelta > 0 ? " up" : "")}>
              {!player.answered && player.roundDelta === 0
                ? "no answer"
                : player.roundDelta > 0
                  ? `+${player.roundDelta.toLocaleString("en-US")}`
                  : "0"}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

export function Bars({
  options,
  counts,
  correct,
}: {
  options: string[];
  counts: number[];
  correct: number;
}) {
  const max = Math.max(1, ...counts);
  const total = counts.reduce((sum, n) => sum + n, 0);
  return (
    <div className="bars" data-testid="bars">
      {options.map((label, index) => {
        const count = counts[index] ?? 0;
        const pct = total === 0 ? 0 : Math.round((count / total) * 100);
        return (
          <div className={"bar-row" + (index === correct ? " is-correct" : "")} key={label + index}>
            <div className="bar-meta">
              <span>
                {String.fromCharCode(65 + index)} · {label}
              </span>
              <span>
                {count} · {pct}%
              </span>
            </div>
            <div className="bar-track">
              <div className="bar-fill" style={{ width: `${(count / max) * 100}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const LETTERS = [
  { background: "#0070F2", color: "#FFFFFF" },
  { background: "#F0AB00", color: "#12171C" },
  { background: "#188918", color: "#FFFFFF" },
  { background: "#7858FF", color: "#FFFFFF" },
];

export function letterStyle(index: number): { background: string; color: string } {
  return LETTERS[index] ?? LETTERS[0];
}

export function letterColor(index: number): string {
  return letterStyle(index).background;
}

export type FloatingEmoji = { id: number; emoji: string; name: string; left: number };

export function EmojiLayer({ items }: { items: FloatingEmoji[] }) {
  return (
    <div className="emoji-layer" data-testid="emoji-layer" aria-hidden="true">
      {items.map((item) => (
        <div key={item.id} className="emoji-float" style={{ left: `${item.left}%` }}>
          <div className="glyph">{item.emoji}</div>
          <div className="who">{item.name}</div>
        </div>
      ))}
    </div>
  );
}

export const LOBBY_EMOJIS = ["👋", "🎉", "😂", "❤️", "🔥", "👏", "🚀", "☕"] as const;

export function EmojiPad({
  name,
  onSend,
}: {
  name: string;
  onSend: (emoji: string) => void;
}) {
  return (
    <div className="emoji-pad" data-testid="emoji-pad">
      <p className="muted">Send a wave to the host screen.</p>
      <div className="emoji-bar">
        {LOBBY_EMOJIS.map((emoji) => (
          <button key={emoji} type="button" className="emoji-btn" onClick={() => onSend(emoji)} aria-label={`Send ${emoji}`}>
            {emoji}
          </button>
        ))}
      </div>
      <button type="button" className="btn dark hi-btn" onClick={() => onSend("👋")}>
        Hi from {name}
      </button>
    </div>
  );
}

export function TapRace({
  rows,
}: {
  rows: { id: string; name: string; count: number }[];
}) {
  const max = Math.max(10, ...rows.map((row) => row.count));
  const ranked = rows.slice().sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return (
    <div className="tap-bars" data-testid="tap-race">
      {ranked.map((row) => (
        <div className="tap-row" key={row.id}>
          <span className="tap-name">{row.name}</span>
          <div className="tap-track">
            <div className="tap-fill" style={{ width: `${Math.max(2, (row.count / max) * 100)}%` }} />
          </div>
          <span className="tap-n">{row.count}</span>
        </div>
      ))}
    </div>
  );
}

export function TapWinner({
  awards,
  rows,
}: {
  awards: { id: string; name: string; place: number; points: number; count: number }[];
  rows: { id: string; name: string; count: number }[];
}) {
  const gold = awards.find((a) => a.place === 1);
  return (
    <div className="tap-win" data-testid="tap-winner">
      {gold ? (
        <>
          <p className="kicker">Winner</p>
          <h2>{gold.name}</h2>
          <p className="lede">
            {gold.count} taps · +{gold.points.toLocaleString("en-US")} points
          </p>
        </>
      ) : (
        <>
          <p className="kicker">Tap battle</p>
          <h2>No taps this time</h2>
        </>
      )}
      <ol className="tap-prizes">
        {awards.map((award) => (
          <li key={award.id}>
            <span className="place">{award.place === 1 ? "1st" : award.place === 2 ? "2nd" : "3rd"}</span>
            <strong>{award.name}</strong>
            <span>{award.count} taps</span>
            <span className="pts">+{award.points.toLocaleString("en-US")}</span>
          </li>
        ))}
      </ol>
      <TapRace rows={rows} />
    </div>
  );
}
