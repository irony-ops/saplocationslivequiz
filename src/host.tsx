import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { assetUrl, isLocalHost, joinLink } from "./base";
import type { Quiz } from "./content";
import {
  applyUp,
  createGame,
  next,
  reveal,
  roomCode,
  setReflectionMode,
  start,
  toPublic,
  type GameState,
} from "./engine";
import { hostLink, type HostLink, type LinkStatus } from "./link";
import { Bars, Leaderboard, Photos, WordCloud } from "./ui";

function snapshot(game: GameState): GameState {
  return {
    ...game,
    players: game.players.map((player) => ({ ...player })),
    reflections: game.reflections.map((item) => ({ ...item })),
    history: game.history.map((item) => ({ ...item, reflections: item.reflections.slice() })),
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
  const roomRef = useRef<string | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const linkRef = useRef<HostLink | null>(null);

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

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.key === "r" || event.key === "R") doReveal();
      if (event.key === "n" || event.key === "N" || event.key === " ") {
        if (gameRef.current?.phase === "reveal") {
          event.preventDefault();
          doNext();
        }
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

  function doNext() {
    const current = gameRef.current;
    if (!current || current.phase !== "reveal") return;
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
                reload. The QR code only works when this address itself is reachable — an internal GitHub Pages site is
                invisible off the SAP network.
              </p>
            </details>
          </div>
        </section>
      ) : game.phase === "lobby" ? (
        <section className="lobby">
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
              : game.reflectionMode
                ? "Reflections are anonymous. N or the button moves on."
                : "N or the button moves on."}
          </span>
          {game.phase === "question" ? (
            <button className="btn" data-testid="reveal" onClick={doReveal}>
              Reveal the city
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
