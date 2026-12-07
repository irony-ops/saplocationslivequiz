import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { assetUrl, isLocalHost, joinLink } from "./base";
import type { Quiz } from "./content";
import {
  DRAW_MS,
  TAP_INTRO_MS,
  TAP_MS,
  applyUp,
  createGame,
  finishDraw,
  finishTap,
  galleryImages,
  isEmoji,
  join,
  next,
  reportTaps,
  reveal,
  roomCode,
  setReflectionMode,
  start,
  startTapPlay,
  submitDrawing,
  toPublic,
  type GameState,
} from "./engine";
import { makeAssembler, makeDemoDrawing } from "./draw";
import { hostLink, type HostLink, type LinkStatus } from "./link";
import { DrawGallery } from "./draw-ui";
import { Bars, EmojiLayer, Leaderboard, Photos, TapRace, TapWinner, WordCloud, type FloatingEmoji } from "./ui";

function snapshot(game: GameState): GameState {
  return {
    ...game,
    players: game.players.map((player) => ({ ...player })),
    reflections: game.reflections.map((item) => ({ ...item })),
    history: game.history.map((item) => ({ ...item, reflections: item.reflections.slice() })),
    drawings: (game.drawings ?? []).map((item) => ({ ...item })),
    drawOrder: (game.drawOrder ?? []).slice(),
    drawStartedAt: game.drawStartedAt ?? 0,
    drawDone: game.drawDone ?? false,
  };
}

export function HostApp({ quiz }: { quiz: Quiz }) {
  const [room, setRoom] = useState<string | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [status, setStatus] = useState<LinkStatus>({ relay: "connecting", direct: "off", broker: "" });
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState("");
  const [showList, setShowList] = useState(false);
  const [resume, setResume] = useState<{ code: string; game: GameState } | null>(null);
  const [floats, setFloats] = useState<FloatingEmoji[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const roomRef = useRef<string | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const linkRef = useRef<HostLink | null>(null);
  const floatId = useRef(0);
  const tapDirty = useRef(false);
  const assembleDraw = useRef(makeAssembler());

  useEffect(() => {
    const code = sessionStorage.getItem("saploc-host-active");
    if (!code) return;
    const raw = sessionStorage.getItem(`saploc-host:${code}`);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as GameState;
      if (saved && saved.phase !== "done") setResume({ code, game: saved });
    } catch {
      /* ignore broken storage */
    }
  }, []);

  useEffect(() => {
    if (!room) return;
    let cancel = false;
    void QRCode.toDataURL(joinLink(room), {
      margin: 1,
      width: 360,
      color: { dark: "#00144A", light: "#FFFFFF" },
    }).then((url) => {
      if (!cancel) setQr(url);
    });
    return () => {
      cancel = true;
    };
  }, [room]);

  useEffect(() => {
    const timer = setInterval(() => {
      const current = gameRef.current;
      const code = roomRef.current;
      if (!current || !code || !linkRef.current) return;
      current.rev += 1;
      linkRef.current.publishState(toPublic(current, code, Date.now()));
      setGame(snapshot(current));
    }, 2000);
    return () => clearInterval(timer);
  }, []);

  function spawnEmoji(emoji: string, name: string) {
    const id = ++floatId.current;
    const left = 12 + Math.random() * 76;
    setFloats((list) => [...list.slice(-24), { id, emoji, name, left }]);
    window.setTimeout(() => {
      setFloats((list) => list.filter((item) => item.id !== id));
    }, 2900);
  }

  useEffect(() => {
    if (!game || (game.phase !== "tap-intro" && game.phase !== "tap-play" && game.phase !== "draw-play")) return;
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [game?.phase]);

  useEffect(() => {
    const current = gameRef.current;
    if (!current) return;
    if (current.phase === "tap-intro") {
      const wait = Math.max(0, TAP_INTRO_MS - (Date.now() - current.tapIntroAt));
      const timer = setTimeout(() => {
        const nextGame = gameRef.current;
        if (!nextGame || nextGame.phase !== "tap-intro") return;
        startTapPlay(nextGame, Date.now());
        commit(nextGame);
      }, wait);
      return () => clearTimeout(timer);
    }
    if (current.phase === "tap-play") {
      const wait = Math.max(0, current.tapStartedAt + TAP_MS - Date.now());
      const finish = setTimeout(() => {
        const nextGame = gameRef.current;
        if (!nextGame || nextGame.phase !== "tap-play") return;
        finishTap(nextGame, Date.now());
        commit(nextGame);
      }, wait);
      const pub = setInterval(() => {
        const nextGame = gameRef.current;
        const code = roomRef.current;
        if (!nextGame || !code || nextGame.phase !== "tap-play") return;
        if (!tapDirty.current) return;
        tapDirty.current = false;
        nextGame.rev += 1;
        linkRef.current?.publishState(toPublic(nextGame, code, Date.now()));
        setGame(snapshot(nextGame));
      }, 300);
      return () => {
        clearTimeout(finish);
        clearInterval(pub);
      };
    }
    if (current.phase === "draw-play") {
      const wait = Math.max(0, current.drawStartedAt + DRAW_MS - Date.now()) + 1500;
      const timer = setTimeout(() => {
        const nextGame = gameRef.current;
        if (!nextGame || nextGame.phase !== "draw-play") return;
        finishDraw(nextGame, Date.now());
        commit(nextGame);
        broadcastGallery(nextGame);
      }, wait);
      return () => clearTimeout(timer);
    }
  }, [game?.phase, game?.tapIntroAt, game?.tapStartedAt, game?.drawStartedAt]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.key === "r" || event.key === "R") doReveal();
      if (event.key === "n" || event.key === "N") {
        const phase = gameRef.current?.phase;
        if (phase === "reveal" || phase === "tap-result" || phase === "draw-play" || phase === "draw-gallery") {
          event.preventDefault();
          doNext();
        }
      }
      if (event.key === " " && gameRef.current?.phase === "reveal") {
        event.preventDefault();
        doNext();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function commit(nextGame: GameState, code = roomRef.current) {
    gameRef.current = nextGame;
    setGame(snapshot(nextGame));
    if (code) {
      sessionStorage.setItem("saploc-host-active", code);
      sessionStorage.setItem(`saploc-host:${code}`, JSON.stringify(nextGame));
      linkRef.current?.publishState(toPublic(nextGame, code, Date.now()));
    }
  }

  function open(existing?: { code: string; game: GameState }) {
    linkRef.current?.close();
    const code = existing?.code ?? roomCode();
    const nextGame = existing?.game ?? createGame(quiz.rounds.length, true);
    roomRef.current = code;
    gameRef.current = nextGame;
    setRoom(code);
    setGame(snapshot(nextGame));
    const link = hostLink(
      code,
      (message) => {
        const current = gameRef.current;
        if (!current) return;
        if (message.t === "emoji") {
          if (current.phase !== "lobby" || !isEmoji(message.emoji)) return;
          const who = current.players.find((player) => player.id === message.id)?.name ?? "Guest";
          spawnEmoji(message.emoji, who);
          return;
        }
        if (message.t === "taps") {
          reportTaps(current, message.id, message.count, Date.now());
          gameRef.current = current;
          setGame(snapshot(current));
          tapDirty.current = true;
          return;
        }
        if (message.t === "draw-part") {
          const img = assembleDraw.current(message.id, message.part, message.parts, message.body);
          if (!img) return;
          submitDrawing(current, message.id, img, Date.now());
          commit(current, code);
          return;
        }
        applyUp(current, message, Date.now());
        commit(current, code);
      },
      setStatus,
    );
    linkRef.current = link;
    link.publishState(toPublic(nextGame, code, Date.now()));
    sessionStorage.setItem("saploc-host-active", code);
    sessionStorage.setItem(`saploc-host:${code}`, JSON.stringify(nextGame));
  }

  function fresh() {
    const code = roomRef.current;
    linkRef.current?.closeRoom();
    linkRef.current?.close();
    linkRef.current = null;
    if (code) sessionStorage.removeItem(`saploc-host:${code}`);
    sessionStorage.removeItem("saploc-host-active");
    roomRef.current = null;
    gameRef.current = null;
    setRoom(null);
    setGame(null);
    setResume(null);
    setQr("");
  }

  function doReveal() {
    const current = gameRef.current;
    if (!current || current.phase !== "question") return;
    const round = quiz.rounds[current.round];
    if (!round) return;
    reveal(current, round.correct, Date.now());
    commit(current);
  }

  function broadcastGallery(current: GameState) {
    const code = roomRef.current;
    if (!code) return;
    const images = galleryImages(current);
    images.forEach((img, index) => {
      window.setTimeout(() => {
        linkRef.current?.publishEvent({ t: "gallery-item", room: code, index, total: images.length, img });
      }, index * 40);
    });
  }

  function doNext() {
    const current = gameRef.current;
    if (!current) return;
    if (current.phase === "draw-play") {
      finishDraw(current, Date.now());
      commit(current);
      broadcastGallery(current);
      return;
    }
    if (current.phase !== "reveal" && current.phase !== "tap-result" && current.phase !== "draw-gallery") return;
    next(current, Date.now());
    setShowList(false);
    commit(current);
  }

  function toggleMode() {
    const current = gameRef.current;
    if (!current) return;
    setReflectionMode(current, !current.reflectionMode);
    commit(current);
  }

  useEffect(() => {
    const kind = new URLSearchParams(location.search).get("demo");
    if (kind !== "emoji" && kind !== "tap" && kind !== "tap-win" && kind !== "draw" && kind !== "draw-gallery") return;
    const people: [string, string][] = [
      ["d1", "Mara"],
      ["d2", "Jonas"],
      ["d3", "Luisa"],
      ["d4", "Omar"],
    ];
    const t0 = Date.now();
    const demoGame = createGame(quiz.rounds.length, true);
    for (const [id, name] of people) join(demoGame, id, name, t0);
    if (kind === "draw" || kind === "draw-gallery") {
      const doodles = Array.from({ length: kind === "draw-gallery" ? 16 : 2 }, (_, index) => ({
        id: `g${index + 1}`,
        img: makeDemoDrawing(index + 4),
      }));
      if (kind === "draw") {
        demoGame.phase = "draw-play";
        demoGame.drawStartedAt = t0;
        demoGame.drawings = doodles;
      } else {
        demoGame.phase = "draw-play";
        demoGame.drawStartedAt = t0;
        demoGame.drawings = doodles;
        finishDraw(demoGame, t0);
      }
    }
    if (kind === "tap" || kind === "tap-win") {
      start(demoGame, t0);
      const correct = quiz.rounds[0]?.correct ?? 0;
      for (const [id] of people) {
        const player = demoGame.players.find((item) => item.id === id);
        if (!player) continue;
        player.answered = true;
        player.choice = correct;
        player.answeredAt = t0;
      }
      reveal(demoGame, correct, t0 + 1);
      next(demoGame, t0 + 2);
      startTapPlay(demoGame, t0 + 3);
      reportTaps(demoGame, "d1", 12, t0 + 3);
      reportTaps(demoGame, "d2", 9, t0 + 3);
      reportTaps(demoGame, "d3", 18, t0 + 3);
      reportTaps(demoGame, "d4", 7, t0 + 3);
      if (kind === "tap-win") {
        reportTaps(demoGame, "d1", 42, t0 + 4);
        reportTaps(demoGame, "d2", 37, t0 + 4);
        reportTaps(demoGame, "d3", 51, t0 + 4);
        reportTaps(demoGame, "d4", 28, t0 + 4);
        finishTap(demoGame, t0 + 5);
      }
    }
    open({ code: "demo1", game: demoGame });
    const emojis = ["👋", "🎉", "😂", "❤️", "🔥", "👏", "🚀", "☕"];
    const emojiTimer =
      kind === "emoji"
        ? window.setInterval(() => {
            const person = people[Math.floor(Math.random() * people.length)];
            spawnEmoji(emojis[Math.floor(Math.random() * emojis.length)], person[1]);
          }, 650)
        : 0;
    const tapTimer =
      kind === "tap"
        ? window.setInterval(() => {
            const current = gameRef.current;
            if (!current || current.phase !== "tap-play") return;
            for (const [id] of people) {
              const count = (current.players.find((item) => item.id === id)?.tapCount ?? 0) + 2 + Math.floor(Math.random() * 5);
              reportTaps(current, id, count, Date.now());
            }
            setGame(snapshot(current));
          }, 280)
        : 0;
    return () => {
      if (emojiTimer) window.clearInterval(emojiTimer);
      if (tapTimer) window.clearInterval(tapTimer);
    };
    // Boot once for screenshot/demo flags.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied("");
    }
  }

  const link = room ? joinLink(room) : "";
  const round = game ? quiz.rounds[game.round] : undefined;
  const screen = game?.phase ?? "intro";

  return (
    <div className="host" data-screen={screen} data-phase={game?.phase ?? "intro"}>
      <header className="topbar">
        <div className="brand">
          <strong>SAP office locations</strong>
          <span>
            {game?.phase === "question" || game?.phase === "reveal"
              ? `Stop ${game.round + 1} of ${quiz.rounds.length}`
              : game?.phase === "tap-intro" || game?.phase === "tap-play" || game?.phase === "tap-result"
                ? "Tap battle"
                : game?.phase === "draw-play" || game?.phase === "draw-gallery"
                  ? "Draw how your year went"
                : game?.phase === "done"
                  ? quiz.journeyTitle
                  : "Host screen · share this tab"}
          </span>
        </div>
        <div className="pills">
          <span className={"pill " + (status.relay === "up" ? "on" : "off")} data-testid="relay">
            {status.relay === "up" ? "Relay on" : status.relay === "connecting" ? "Relay looking" : "Relay down"}
          </span>
          <span className={"pill " + (status.direct === "up" ? "on" : status.direct === "off" ? "" : "off")} data-testid="direct">
            {status.direct === "up"
              ? "Direct on"
              : status.direct === "connecting"
                ? "Direct looking"
                : status.direct === "off"
                  ? "Direct off"
                  : "Direct unavailable"}
          </span>
          {game && <span className="pill">{game.players.length} joined</span>}
        </div>
      </header>

      {!room || !game ? (
        <section className="lobby">
          <div className="lobby-copy">
            <p className="kicker">Team retro</p>
            <h1>Where in the SAP world?</h1>
            <p className="lede">
              {quiz.rounds.length} stops, four cities each. Phones join with a nickname, vote A–D, and pick up points for a right answer
              plus a small speed bonus. Turn reflections on and the room writes the year in its own words.
            </p>
            {resume && (
              <p className="warn">
                This browser still has room {resume.code.toUpperCase()} in progress.
                <span className="actions" style={{ marginTop: "0.6rem" }}>
                  <button className="btn" onClick={() => open(resume)}>
                    Resume {resume.code.toUpperCase()}
                  </button>
                </span>
              </p>
            )}
            <div className="actions" style={{ marginTop: "1rem" }}>
              <button className="btn" data-testid="open-lobby" onClick={() => open()}>
                Open the lobby
              </button>
            </div>
            <details className="caveat">
              <summary>If phones cannot connect</summary>
              <p>
                Votes travel over a public relay on port 443, which usually passes an office proxy. The page also tries a
                direct phone-to-phone link. SAP VPN often blocks that direct link. If both fail, join a phone hotspot and
                reload. The QR code only works when this address itself is reachable. An internal GitHub Pages site is
                invisible off the SAP network.
              </p>
            </details>
          </div>
        </section>
      ) : game.phase === "lobby" ? (
        <section className="lobby">
          <EmojiLayer items={floats} />
          <div className="ticket">
            {qr ? <img src={qr} alt="QR code that opens the join page" /> : <div />}
            <div>
              <div className="kicker">Join code</div>
              <p className="code" data-testid="room-code">
                {room.toUpperCase()}
              </p>
              <div className="linkline">{link}</div>
              <div className="row">
                <button className="btn dark" onClick={() => void copy(link, "link")}>
                  {copied === "link" ? "Copied" : "Copy link"}
                </button>
                <button className="btn ghost" onClick={() => void copy(room.toUpperCase(), "code")}>
                  {copied === "code" ? "Copied" : "Copy code"}
                </button>
              </div>
            </div>
          </div>
          <div className="lobby-copy">
            <h1>Point a phone at the code.</h1>
            <p className="lede">
              1,000 points for the right city, plus up to 500 if the answer lands in the first 20 seconds. Nicknames go on
              the board. Reflection answers stay anonymous.
            </p>
            <label className="toggle">
              <input
                type="checkbox"
                checked={game.reflectionMode}
                onChange={toggleMode}
                data-testid="reflection-toggle"
              />
              <span>
                <strong>Our 2026 journey</strong>
                <br />
                After each reveal, phones get a short prompt. This screen builds a live word cloud, and you can open the
                list of answers.
              </span>
            </label>
            {isLocalHost() && (
              <p className="warn">
                This QR points at this computer. Phones on the call cannot open localhost. Use the GitHub Pages address,
                or your machine’s LAN address, before the meeting.
              </p>
            )}
            {status.relay !== "up" && status.direct !== "up" && (
              <p className="warn">No live channel yet. If this stays red, try another network or a phone hotspot.</p>
            )}
            <div className="actions">
              <button className="btn" data-testid="start" onClick={() => {
                const current = gameRef.current;
                if (!current) return;
                start(current, Date.now());
                commit(current);
              }}>
                Start the journey
              </button>
              <button className="btn ghost" onClick={fresh}>
                New code
              </button>
            </div>
            <div className="board" style={{ marginTop: "1rem", border: "1px solid var(--line)", borderRadius: 16 }}>
              <h2>In the room</h2>
              <Leaderboard players={toPublic(game, room, Date.now()).players} showDelta={false} />
            </div>
          </div>
        </section>
      ) : game.phase === "tap-intro" || game.phase === "tap-play" || game.phase === "tap-result" ? (
        <section className="tap-arena">
          {game.phase === "tap-intro" && (
            <div className="tap-wait" data-testid="tap-intro">
              <p className="kicker">Between stop 1 and stop 2</p>
              <h1>Tap battle</h1>
              <p className="lede">Everyone taps as fast as they can for 10 seconds. First place 500, second 300, third 200.</p>
              <div className="tap-clock">
                {Math.max(1, Math.ceil((TAP_INTRO_MS - (now - game.tapIntroAt)) / 1000))}
              </div>
            </div>
          )}
          {game.phase === "tap-play" && (
            <>
              <p className="kicker">Tap! {Math.max(0, Math.ceil((game.tapStartedAt + TAP_MS - now) / 1000))}s left</p>
              <h1>Go!</h1>
              <TapRace rows={game.players.map((player) => ({ id: player.id, name: player.name, count: player.tapCount ?? 0 }))} />
            </>
          )}
          {game.phase === "tap-result" && (
            <TapWinner
              awards={toPublic(game, room, now).tapAwards}
              rows={game.players.map((player) => ({ id: player.id, name: player.name, count: player.tapCount ?? 0 }))}
            />
          )}
        </section>
      ) : game.phase === "draw-play" || game.phase === "draw-gallery" ? (
        <section className="draw-stage">
          {game.phase === "draw-play" && (
            <div data-testid="draw-host">
              <p className="kicker">After Walldorf</p>
              <h1>Draw how your year went</h1>
              <p className="lede">One minute. No names on the gallery, just the drawings.</p>
              <div className="tap-clock" data-testid="draw-timer">
                {Math.max(0, Math.ceil((game.drawStartedAt + DRAW_MS - now) / 1000))}
              </div>
              <p className="draw-count" data-testid="draw-count">
                {game.drawings.length} submitted
              </p>
            </div>
          )}
          {game.phase === "draw-gallery" && (
            <>
              <p className="kicker">Anonymous gallery</p>
              <h1>How the year went</h1>
              <DrawGallery images={galleryImages(game)} />
            </>
          )}
        </section>
      ) : game.phase === "done" ? (
        <section className="stage done-layout">
          <aside className="board">
            <h2>Final board</h2>
            <Leaderboard players={toPublic(game, room, Date.now()).players} showDelta={false} />
          </aside>
          <div className="paper">
            <p className="kicker">Recap</p>
            <h2>{quiz.journeyTitle}</h2>
            <div className="podium" data-testid="podium">
              {toPublic(game, room, Date.now())
                .players
                .slice()
                .sort((a, b) => b.score - a.score)
                .slice(0, 3)
                .map((player, index) => (
                  <div key={player.id}>
                    <span>{index + 1}</span>
                    <strong>{player.name}</strong>
                    <span>{player.score.toLocaleString("en-US")}</span>
                  </div>
                ))}
            </div>
            <div className="journey">
              {quiz.rounds.map((stop, index) => {
                const notes = game.history.find((item) => item.round === index)?.reflections ?? [];
                return (
                  <article className="stop" key={stop.city}>
                    <img src={assetUrl(stop.photos[0])} alt="" />
                    <div>
                      <h3>
                        {index + 1}. {stop.city}
                      </h3>
                      {stop.theme && <p className="kicker">{stop.theme}</p>}
                      <p className="prompt">{stop.prompt}</p>
                      {game.reflectionMode ? <WordCloud answers={notes} /> : <p className="waiting">Reflections were off.</p>}
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="actions" style={{ marginTop: "1rem" }}>
              <button className="btn paper" onClick={fresh}>
                Close and start over
              </button>
            </div>
          </div>
        </section>
      ) : (
        <section className={"stage" + (game.phase === "reveal" ? " reveal-layout" : "")}>
          <Photos
            photos={round?.photos ?? []}
            alt={game.phase === "reveal" ? (round?.city ?? "Office") : `Office photo, stop ${game.round + 1}`}
            credit={round?.credit}
          >
            {game.phase === "question" && round && (
              <div className="photo-shade">
                <div>
                  <div className="kicker">Where was this taken?</div>
                  <div className="options-strip">
                    {round.options.map((option, index) => (
                      <span className="chip" key={option}>
                        {String.fromCharCode(65 + index)} {option}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="vote" data-testid="vote-count">
                  {game.players.filter((player) => player.answered).length}
                  <small>answered</small>
                </div>
              </div>
            )}
          </Photos>
          {game.phase === "reveal" && round && (
            <div className="paper" data-testid="reveal-panel">
              <p className="kicker">Stop {game.round + 1}</p>
              <h2 data-testid="city">{round.city}</h2>
              <p className="country">{round.country}</p>
              <Bars options={round.options} counts={toPublic(game, room, Date.now()).counts ?? [0, 0, 0, 0]} correct={round.correct} />
              {round.theme && <p className="kicker">{round.theme}</p>}
              {round.fact ? <p className="fact">{round.fact}</p> : null}
              {round.credit && (
                <p className="credit">
                  {round.credit}
                  {round.creditUrl ? (
                    <>
                      {" "}
                      <a href={round.creditUrl} target="_blank" rel="noreferrer">
                        Source
                      </a>
                    </>
                  ) : null}
                </p>
              )}
              {game.reflectionMode && (
                <>
                  <p className="prompt">{round.prompt}</p>
                  <WordCloud answers={toPublic(game, room, Date.now()).reflections} />
                  <button className="btn ghost" onClick={() => setShowList((v) => !v)}>
                    {showList ? "Hide the list" : "Show the list"}
                  </button>
                  {showList && (
                    <ol className="quotes" data-testid="answer-list">
                      {toPublic(game, room, Date.now()).reflections.map((text, index) => (
                        <li key={index}>{text}</li>
                      ))}
                    </ol>
                  )}
                </>
              )}
            </div>
          )}
          <aside className="board">
            <h2>Board</h2>
            <Leaderboard players={toPublic(game, room, Date.now()).players} showDelta={game.phase === "reveal"} />
          </aside>
        </section>
      )}

      {game && game.phase !== "lobby" && game.phase !== "done" && (
        <footer className="dock">
          <span className="muted">
            {game.phase === "question"
              ? "Let the votes land, then reveal. R reveals, N goes on."
              : game.phase === "tap-intro" || game.phase === "tap-play"
                ? "Phones and laptops tap as fast as they can. Scores land at the end."
                : game.phase === "tap-result"
                  ? "Bonus points are on the board. N or the button moves on to stop 2."
                  : game.phase === "draw-play"
                    ? "Drawings come in silently. The gallery opens when the minute is up, or press N."
                    : game.phase === "draw-gallery"
                      ? "Drawings are anonymous. N or the button moves on."
                  : game.reflectionMode
                    ? "Reflections are anonymous. N or the button moves on."
                    : "N or the button moves on."}
          </span>
          {game.phase === "question" ? (
            <button className="btn" data-testid="reveal" onClick={doReveal}>
              Reveal the city
            </button>
          ) : game.phase === "tap-intro" || game.phase === "tap-play" ? (
            <button className="btn" disabled>
              Tapping…
            </button>
          ) : game.phase === "draw-play" ? (
            <button className="btn" data-testid="next" onClick={doNext}>
              Show gallery
            </button>
          ) : (
            <button className="btn" data-testid="next" onClick={doNext}>
              {game.round + 1 >= quiz.rounds.length ? "See the journey" : "Next stop"}
            </button>
          )}
        </footer>
      )}
    </div>
  );
}
