import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Quiz, Round } from "./content";
import { chunkDrawing } from "./draw";
import { DrawCanvas, DrawGallery, type DrawCanvasHandle } from "./draw-ui";
import { BONUS_MS, DRAW_MS, TAP_INTRO_MS, TAP_MS, isEmoji, type PublicState } from "./engine";
import { playerLink, type LinkStatus, type PlayerLink } from "./link";
import { EmojiPad, letterStyle, PhotoCarousel } from "./ui";

function demoPublic(phase: "draw-play" | "draw-gallery", t0: number): PublicState {
  return {
    t: "state",
    room: "demo1",
    rev: 1,
    phase,
    reflectionMode: true,
    round: 1,
    totalRounds: 6,
    questionStartedAt: t0,
    players: [],
    answeredCount: 0,
    correct: null,
    counts: null,
    reflections: [],
    history: [],
    tapIntroAt: 0,
    tapStartedAt: 0,
    tapCounts: [],
    tapAwards: [],
    drawStartedAt: t0,
    drawSubmittedCount: phase === "draw-gallery" ? 16 : 0,
    drawSubmittedIds: [],
    drawImages: [],
  };
}

function playerKey(): string {
  const key = "saploc-player-id";
  let id = sessionStorage.getItem(key);
  if (!id) {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    sessionStorage.setItem(key, id);
  }
  return id;
}

function normalizeRoom(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
}

export function PlayApp({ quiz }: { quiz: Quiz }) {
  const id = useState(playerKey)[0];
  const [room, setRoom] = useState(() => normalizeRoom(new URLSearchParams(location.search).get("room") ?? ""));
  const [draftRoom, setDraftRoom] = useState("");
  const [name, setName] = useState("");
  const [ready, setReady] = useState(false);
  const [net, setNet] = useState<PublicState | null>(null);
  const [closed, setClosed] = useState(false);
  const [status, setStatus] = useState<LinkStatus>({ relay: "connecting", direct: "off", broker: "" });
  const [pending, setPending] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [sentNote, setSentNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [waited, setWaited] = useState(false);
  const linkRef = useRef<PlayerLink | null>(null);
  const revRef = useRef(-1);
  const emojiTimes = useRef<number[]>([]);
  const tapsRef = useRef(0);
  const sentTaps = useRef(0);
  const [taps, setTaps] = useState(0);
  const [sentDraw, setSentDraw] = useState(false);
  const [gallery, setGallery] = useState<string[]>([]);
  const canvasRef = useRef<DrawCanvasHandle | null>(null);
  const demoKind = useState(() => new URLSearchParams(location.search).get("demo"))[0];
  const isDrawDemo = demoKind === "draw" || demoKind === "draw-gallery";

  useEffect(() => {
    if (!isDrawDemo) return;
    const t0 = Date.now();
    setRoom("demo1");
    setName("Leon");
    setReady(true);
    setStatus({ relay: "up", direct: "off", broker: "demo" });
    setNet(demoPublic(demoKind === "draw-gallery" ? "draw-gallery" : "draw-play", t0));
  }, [isDrawDemo, demoKind]);

  useEffect(() => {
    if (!room) return;
    const saved = sessionStorage.getItem(`saploc-name-${room}`);
    if (saved) {
      setName(saved);
      setReady(true);
    }
  }, [room]);

  useEffect(() => {
    if (!room) return;
    const timer = setTimeout(() => setWaited(true), 8000);
    return () => clearTimeout(timer);
  }, [room]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!room || isDrawDemo) return;
    revRef.current = -1;
    setNet(null);
    setClosed(false);
    const link = playerLink(
      room,
      (message) => {
        if (message.t === "closed") {
          setClosed(true);
          return;
        }
        if (message.t === "gallery-item") {
          setGallery((list) => {
            const next = list.slice();
            next[message.index] = message.img;
            return next;
          });
          return;
        }
        if (message.room !== room || message.rev < revRef.current) return;
        revRef.current = message.rev;
        setNet(message);
      },
      setStatus,
    );
    linkRef.current = link;
    return () => {
      link.close();
      if (linkRef.current === link) linkRef.current = null;
    };
  }, [room]);

  useEffect(() => {
    if (!ready || !room || isDrawDemo) return;
    const sendJoin = () => linkRef.current?.send({ t: "join", id, name });
    sendJoin();
    const timer = setInterval(() => {
      linkRef.current?.send({ t: "ping", id });
      sendJoin();
    }, 7000);
    return () => clearInterval(timer);
  }, [ready, room, id, name]);

  const roundKey = net ? `${net.phase}:${net.round}` : "";
  useEffect(() => {
    setPending(null);
    setNote("");
    setSentNote("");
  }, [roundKey]);

  useEffect(() => {
    if (net?.phase !== "tap-play") {
      tapsRef.current = 0;
      sentTaps.current = 0;
      setTaps(0);
      return;
    }
    const flush = () => {
      if (tapsRef.current === sentTaps.current) return;
      sentTaps.current = tapsRef.current;
      linkRef.current?.send({ t: "taps", id, count: tapsRef.current });
    };
    const timer = setInterval(flush, 400);
    return () => {
      flush();
      clearInterval(timer);
    };
  }, [net?.phase, id]);

  useEffect(() => {
    function bump() {
      if (net?.phase !== "tap-play") return;
      tapsRef.current += 1;
      setTaps(tapsRef.current);
    }
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.code === "Space" || event.key === " ") {
        if (net?.phase === "tap-play") {
          event.preventDefault();
          bump();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [net?.phase]);

  useEffect(() => {
    if (net?.phase === "draw-play") setSentDraw(false);
    if (net?.phase === "draw-play") setGallery([]);
  }, [net?.phase]);

  useEffect(() => {
    if (net?.phase !== "draw-play" || sentDraw) return;
    if (now < net.drawStartedAt + DRAW_MS) return;
    void canvasRef.current?.submit();
  }, [net?.phase, net?.drawStartedAt, now, sentDraw]);

  function sendDrawing(dataUrl: string) {
    if (sentDraw) return;
    setSentDraw(true);
    const parts = chunkDrawing(id, dataUrl);
    for (const part of parts) linkRef.current?.send(part);
  }

  function sendEmoji(emoji: string) {
    if (!isEmoji(emoji)) return;
    const t = Date.now();
    emojiTimes.current = emojiTimes.current.filter((stamp) => t - stamp < 1000);
    if (emojiTimes.current.length >= 3) return;
    emojiTimes.current.push(t);
    linkRef.current?.send({ t: "emoji", id, emoji });
  }

  function bumpTap() {
    if (net?.phase !== "tap-play") return;
    tapsRef.current += 1;
    setTaps(tapsRef.current);
  }

  useEffect(() => {
    if (!ready || !net || net.phase !== "question" || pending == null) return;
    const me = net.players.find((player) => player.id === id);
    if (me?.answered) return;
    const timer = setInterval(() => {
      linkRef.current?.send({ t: "answer", id, round: net.round, choice: pending });
    }, 1200);
    return () => clearInterval(timer);
  }, [ready, net, pending, id]);

  function claimRoom(event: FormEvent) {
    event.preventDefault();
    const code = normalizeRoom(draftRoom);
    if (code.length < 4) return;
    const url = new URL(location.href);
    url.searchParams.set("room", code);
    history.replaceState(null, "", url);
    setRoom(code);
  }

  function claimName(event: FormEvent) {
    event.preventDefault();
    const clean = name.replace(/\s+/g, " ").trim().slice(0, 18);
    if (!clean) return;
    setName(clean);
    sessionStorage.setItem(`saploc-name-${room}`, clean);
    setReady(true);
  }

  function pick(choice: number) {
    if (!net || net.phase !== "question") return;
    const me = net.players.find((player) => player.id === id);
    if (me?.answered) return;
    setPending(choice);
    linkRef.current?.send({ t: "answer", id, round: net.round, choice });
  }

  function sendNote() {
    if (!net) return;
    const text = note.trim();
    if (!text) return;
    linkRef.current?.send({ t: "reflect", id, round: net.round, text });
    setSentNote(text);
  }

  const offline = status.relay !== "up" && status.direct !== "up";
  const round: Round | undefined = net ? quiz.rounds[net.round] : undefined;
  const me = net?.players.find((player) => player.id === id);
  const answered = Boolean(me?.answered) || (pending != null && net?.phase === "question");
  const elapsed = net ? Math.max(0, now - net.questionStartedAt) : 0;
  const bonusLeft = net?.phase === "question" ? Math.max(0, 1 - elapsed / BONUS_MS) : 0;
  const ranked = net
    ? net.players
        .map((player, index) => ({ player, index }))
        .sort((a, b) => b.player.score - a.player.score || a.index - b.index)
    : [];
  const place = ranked.findIndex((item) => item.player.id === id);

  return (
    <main className="player" data-screen={closed ? "closed" : !room ? "code" : !ready ? "name" : (net?.phase ?? "wait")}>
      <header>
        <div>
          <div className="kicker">SAP locations</div>
          <strong>{room ? room.toUpperCase() : "Join"}</strong>
        </div>
        <span className={"pill " + (offline ? "off" : "on")} data-testid="player-link">
          {offline ? "Reconnecting" : "Live"}
        </span>
      </header>

      {offline && waited && (
        <p className="banner">
          This phone cannot see the host yet. Office VPNs often block a direct link. The page is also trying a public
          relay. If this stays up, switch to mobile data or the host’s hotspot and reload.
        </p>
      )}

      {!room && (
        <form className="card" onSubmit={claimRoom}>
          <h1>Type the room code</h1>
          <label>
            Four or five characters from the host screen
            <input
              type="text"
              autoCapitalize="characters"
              autoComplete="off"
              value={draftRoom}
              onChange={(event) => setDraftRoom(event.target.value)}
              data-testid="room-entry"
            />
          </label>
          <button className="btn dark" type="submit" style={{ marginTop: "0.8rem" }}>
            Continue
          </button>
        </form>
      )}

      {room && !ready && (
        <form className="card" onSubmit={claimName}>
          <h1>Your nickname</h1>
          <p>It shows on the leaderboard. Reflection answers stay anonymous.</p>
          <label>
            What should we call you?
            <input
              type="text"
              maxLength={18}
              value={name}
              autoFocus
              onChange={(event) => setName(event.target.value)}
              data-testid="nickname"
            />
          </label>
          <button className="btn dark" type="submit" data-testid="join" style={{ marginTop: "0.8rem" }}>
            Join the room
          </button>
        </form>
      )}

      {room && ready && closed && (
        <section className="card">
          <h1>This room is closed</h1>
          <p>Ask the host for a new code.</p>
        </section>
      )}

      {room && ready && !closed && !net && (
        <section className="card">
          <h1>Finding the host…</h1>
          <p>
            {waited
              ? "Nothing is publishing on this code yet. Check the letters, or ask the host to reopen the lobby."
              : "Hold on while the phone reaches the room."}
          </p>
        </section>
      )}

      {room && ready && net?.phase === "lobby" && (
        <section className="card">
          <h1>You’re in, {name}.</h1>
          <p>
            {net.players.length} {net.players.length === 1 ? "person is" : "people are"} here. Eyes up. The host starts
            the journey.
          </p>
          {net.reflectionMode && <p>After each city there is a short anonymous prompt.</p>}
          <EmojiPad name={name} onSend={sendEmoji} />
        </section>
      )}

      {room && ready && net && (net.phase === "tap-intro" || net.phase === "tap-play" || net.phase === "tap-result") && (
        <section className="card tap-wait" data-testid="tap-player">
          {net.phase === "tap-intro" && (
            <>
              <p className="kicker">Tap battle</p>
              <h1>Get ready</h1>
              <p>Tap the button, or the space bar on a laptop, as fast as you can for 10 seconds.</p>
              <div className="tap-clock">
                {Math.max(1, Math.ceil((TAP_INTRO_MS - (now - net.tapIntroAt)) / 1000))}
              </div>
            </>
          )}
          {net.phase === "tap-play" && (
            <>
              <p className="kicker">{Math.max(0, Math.ceil((net.tapStartedAt + TAP_MS - now) / 1000))}s left</p>
              <button
                type="button"
                className="tap-hit"
                data-testid="tap-button"
                onPointerDown={(event) => {
                  event.preventDefault();
                  bumpTap();
                }}
              >
                <span className="big">{taps}</span>
                <span>Tap!</span>
              </button>
            </>
          )}
          {net.phase === "tap-result" && (
            <>
              <p className="kicker">Tap battle</p>
              <h1>
                {net.players.find((player) => player.id === id)?.roundDelta
                  ? `+${(net.players.find((player) => player.id === id)?.roundDelta ?? 0).toLocaleString("en-US")}`
                  : "Nice try"}
              </h1>
              <p>
                You tapped {net.players.find((player) => player.id === id)?.tapCount ?? taps} times.
                {net.tapAwards[0] ? ` ${net.tapAwards[0].name} won with ${net.tapAwards[0].count}.` : ""}
              </p>
            </>
          )}
        </section>
      )}

      {room && ready && net && (net.phase === "draw-play" || net.phase === "draw-gallery") && (
        <section className="card" data-testid="draw-player">
          {net.phase === "draw-play" && !(sentDraw || net.drawSubmittedIds.includes(id)) && (
            <>
              <p className="kicker" data-testid="draw-timer">
                {Math.max(0, Math.ceil((net.drawStartedAt + DRAW_MS - now) / 1000))}s left
              </p>
              <h1>Draw how your year went</h1>
              <DrawCanvas ref={canvasRef} onSubmit={sendDrawing} />
            </>
          )}
          {net.phase === "draw-play" && (sentDraw || net.drawSubmittedIds.includes(id)) && (
            <>
              <p className="kicker">Sent</p>
              <h1>Got it</h1>
              <p>Look at the host screen. The gallery opens when the minute is up.</p>
            </>
          )}
          {net.phase === "draw-gallery" && (
            <>
              <p className="kicker">Anonymous gallery</p>
              <h1>How the year went</h1>
              {gallery.filter(Boolean).length ? (
                <DrawGallery images={gallery.filter(Boolean)} />
              ) : (
                <p>Look at the host screen for the full gallery.</p>
              )}
            </>
          )}
        </section>
      )}

      {room && ready && net && (net.phase === "question" || net.phase === "reveal") && round && (
        <>
          <PhotoCarousel
            photos={round.photos}
            alt={net.phase === "reveal" ? round.city : "Office photo"}
          />
          <div>
            <div className="kicker">
              Stop {net.round + 1} of {net.totalRounds}
            </div>
            <h1>{net.phase === "reveal" ? round.city : "Where was this?"}</h1>
          </div>
          {net.phase === "question" && (
            <>
              <div className="bonus" aria-hidden="true">
                <span style={{ width: `${bonusLeft * 100}%` }} />
              </div>
              <p className="muted" style={{ color: "var(--muted)", margin: 0 }}>
                {bonusLeft > 0
                  ? "Speed bonus is still open."
                  : "Bonus closed. A correct answer is still worth 1,000."}
              </p>
              <div className="opts">
                {round.options.map((option, index) => {
                  const picked = pending === index;
                  return (
                    <button
                      key={option}
                      className={"opt" + (picked ? " picked" : "")}
                      disabled={Boolean(me?.answered) || pending != null}
                      onClick={() => pick(index)}
                      data-testid={`option-${index}`}
                    >
                      <span className="letter" style={letterStyle(index)}>
                        {String.fromCharCode(65 + index)}
                      </span>
                      <span>{option}</span>
                    </button>
                  );
                })}
              </div>
              {answered && <p>Locked in. Eyes up for the reveal.</p>}
            </>
          )}
          {net.phase === "reveal" && (
            <section className="card">
              <p className="score-hero" data-testid="result">
                {(me?.roundDelta ?? 0) > 0 ? `+${me?.roundDelta.toLocaleString("en-US")}` : me?.answered ? "Not this one" : "No answer in"}
              </p>
              <p>
                {(me?.roundDelta ?? 0) > 0
                  ? `${round.city} is right.`
                  : `It was ${round.city}, ${round.country}.`}
              </p>
              {round.fact ? <p>{round.fact}</p> : null}
              {round.credit && <p className="credit">{round.credit}</p>}
              {net.reflectionMode && (
                <>
                  <p className="prompt">{round.prompt}</p>
                  <label>
                    Anonymous, a few words
                    <textarea
                      maxLength={140}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      data-testid="reflection-input"
                    />
                  </label>
                  <button className="btn dark" type="button" onClick={sendNote} data-testid="reflection-send" style={{ marginTop: "0.6rem" }}>
                    {sentNote ? "Update" : "Send"}
                  </button>
                  {sentNote && <p>Sent. Your name stays off it.</p>}
                </>
              )}
            </section>
          )}
        </>
      )}

      {room && ready && net?.phase === "done" && (
        <section className="card">
          <div className="kicker">{quiz.journeyTitle}</div>
          <h1>{place >= 0 ? `You placed ${place + 1} of ${ranked.length}` : "Journey complete"}</h1>
          <p className="score-hero">{(me?.score ?? 0).toLocaleString("en-US")}</p>
          <p>The host screen has the full board and a word cloud for every stop.</p>
          <ol className="quotes">
            {quiz.rounds.map((stop) => (
              <li key={stop.city}>
                {stop.city}
                {net.reflectionMode ? `: ${stop.prompt}` : ""}
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
