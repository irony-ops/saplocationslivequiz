import { isDrawingDataUrl } from "./draw";

export const BASE_POINTS = 1000;
export const BONUS_POINTS = 500;
export const BONUS_MS = 20_000;
export const STALE_MS = 25_000;
export const TAP_INTRO_MS = 4_000;
export const TAP_MS = 10_000;
export const TAP_PRIZES = [500, 300, 200] as const;
export const EMOJIS = ["👋", "🎉", "😂", "❤️", "🔥", "👏", "🚀", "☕"] as const;
export const DRAW_MS = 60_000;

export type Phase =
  | "lobby"
  | "question"
  | "reveal"
  | "tap-intro"
  | "tap-play"
  | "tap-result"
  | "draw-play"
  | "draw-gallery"
  | "done";

export type Player = {
  id: string;
  name: string;
  score: number;
  answered: boolean;
  choice: number | null;
  answeredAt: number | null;
  roundDelta: number;
  lastSeen: number;
  tapCount: number;
};

export type Reflection = { id: string; text: string };

export type HistoryStop = { round: number; reflections: string[] };

export type GameState = {
  phase: Phase;
  reflectionMode: boolean;
  round: number;
  totalRounds: number;
  questionStartedAt: number;
  scored: boolean;
  players: Player[];
  reflections: Reflection[];
  history: HistoryStop[];
  correct: number | null;
  tapIntroAt: number;
  tapStartedAt: number;
  tapScored: boolean;
  tapDone: boolean;
  drawStartedAt: number;
  drawDone: boolean;
  drawings: { id: string; img: string }[];
  drawOrder: string[];
  rev: number;
};

export type PublicPlayer = {
  id: string;
  name: string;
  score: number;
  answered: boolean;
  reflected: boolean;
  roundDelta: number;
  connected: boolean;
  tapCount: number;
};

export type PublicState = {
  t: "state";
  room: string;
  rev: number;
  phase: Phase;
  reflectionMode: boolean;
  round: number;
  totalRounds: number;
  questionStartedAt: number;
  players: PublicPlayer[];
  answeredCount: number;
  correct: number | null;
  counts: number[] | null;
  reflections: string[];
  history: HistoryStop[];
  tapIntroAt: number;
  tapStartedAt: number;
  tapCounts: { id: string; name: string; count: number }[];
  tapAwards: { id: string; name: string; place: number; points: number; count: number }[];
  drawStartedAt: number;
  drawSubmittedCount: number;
  drawSubmittedIds: string[];
  drawImages: string[];
};

export type UpMessage =
  | { t: "join"; id: string; name: string }
  | { t: "ping"; id: string }
  | { t: "answer"; id: string; round: number; choice: number }
  | { t: "reflect"; id: string; round: number; text: string }
  | { t: "emoji"; id: string; emoji: string }
  | { t: "taps"; id: string; count: number }
  | { t: "draw"; id: string; img: string }
  | { t: "draw-part"; id: string; part: number; parts: number; body: string };

export function pointsFor(correct: boolean, elapsedMs: number): number {
  if (!correct) return 0;
  const t = Math.min(Math.max(elapsedMs, 0), BONUS_MS);
  return BASE_POINTS + Math.round(BONUS_POINTS * (1 - t / BONUS_MS));
}

export function cleanName(name: string): string {
  return name
    .replace(/[\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 18);
}

export function cleanReflection(text: string): string {
  return text
    .replace(/[\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
}

export function createGame(totalRounds: number, reflectionMode = true): GameState {
  return {
    phase: "lobby",
    reflectionMode,
    round: 0,
    totalRounds,
    questionStartedAt: 0,
    scored: false,
    players: [],
    reflections: [],
    history: [],
    correct: null,
    tapIntroAt: 0,
    tapStartedAt: 0,
    tapScored: false,
    tapDone: false,
    drawStartedAt: 0,
    drawDone: false,
    drawings: [],
    drawOrder: [],
    rev: 1,
  };
}

function bump(state: GameState) {
  state.rev += 1;
}

export function setReflectionMode(state: GameState, on: boolean) {
  if (state.phase !== "lobby") return;
  state.reflectionMode = on;
  bump(state);
}

export function join(state: GameState, id: string, rawName: string, now: number) {
  const name = cleanName(rawName);
  if (!id || !name) return;
  if (state.players.length >= 60 && !state.players.some((p) => p.id === id)) return;
  const existing = state.players.find((p) => p.id === id);
  if (existing) {
    existing.name = name;
    existing.lastSeen = now;
  } else {
    state.players.push({
      id,
      name,
      score: 0,
      answered: false,
      choice: null,
      answeredAt: null,
      roundDelta: 0,
      lastSeen: now,
      tapCount: 0,
    });
  }
  bump(state);
}

export function seen(state: GameState, id: string, now: number) {
  const player = state.players.find((p) => p.id === id);
  if (!player) return;
  player.lastSeen = now;
  bump(state);
}

export function answer(state: GameState, id: string, round: number, choice: number, now: number) {
  if (state.phase !== "question" || round !== state.round) return;
  if (!Number.isInteger(choice) || choice < 0 || choice > 3) return;
  const player = state.players.find((p) => p.id === id);
  if (!player || player.answered) return;
  player.answered = true;
  player.choice = choice;
  player.answeredAt = now;
  player.lastSeen = now;
  bump(state);
}

export function reflect(state: GameState, id: string, round: number, raw: string, now: number) {
  if (!state.reflectionMode || state.phase !== "reveal" || round !== state.round) return;
  const player = state.players.find((p) => p.id === id);
  if (!player) return;
  player.lastSeen = now;
  const text = cleanReflection(raw);
  const idx = state.reflections.findIndex((r) => r.id === id);
  if (!text) {
    if (idx >= 0) state.reflections.splice(idx, 1);
  } else if (idx >= 0) {
    state.reflections[idx].text = text;
  } else {
    state.reflections.push({ id, text });
  }
  bump(state);
}

export function start(state: GameState, now: number) {
  if (state.phase !== "lobby") return;
  state.phase = "question";
  state.round = 0;
  state.questionStartedAt = now;
  state.scored = false;
  state.correct = null;
  state.reflections = [];
  for (const p of state.players) {
    p.answered = false;
    p.choice = null;
    p.answeredAt = null;
    p.roundDelta = 0;
  }
  bump(state);
}

export function reveal(state: GameState, correct: number, now: number) {
  if (state.phase !== "question" || state.scored) return;
  if (!Number.isInteger(correct) || correct < 0 || correct > 3) return;
  state.phase = "reveal";
  state.correct = correct;
  state.scored = true;
  for (const p of state.players) {
    if (p.choice == null || p.answeredAt == null) {
      p.roundDelta = 0;
      continue;
    }
    const elapsed = p.answeredAt - state.questionStartedAt;
    const delta = pointsFor(p.choice === correct, elapsed);
    p.roundDelta = delta;
    p.score += delta;
  }
  void now;
  bump(state);
}

function archive(state: GameState) {
  if (state.history.some((h) => h.round === state.round)) return;
  state.history.push({
    round: state.round,
    reflections: state.reflections.map((r) => r.text).filter(Boolean),
  });
}

export type TapAward = { id: string; place: number; points: number; count: number };

/** Competition ranking: tied counts share a place and its prize; later places are skipped. Zero taps get nothing. */
export function tapBattleAwards(rows: { id: string; count: number }[]): TapAward[] {
  const sorted = rows.slice().sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  const out: TapAward[] = [];
  let i = 0;
  let place = 1;
  while (i < sorted.length && place <= 3) {
    const count = sorted[i].count;
    if (count <= 0) break;
    const group: typeof sorted = [];
    while (i < sorted.length && sorted[i].count === count) {
      group.push(sorted[i]);
      i += 1;
    }
    const points = TAP_PRIZES[place - 1] ?? 0;
    if (!points) break;
    for (const row of group) out.push({ id: row.id, place, points, count: row.count });
    place += group.length;
  }
  return out;
}

function beginQuestion(state: GameState, now: number, nextRound: number) {
  state.round = nextRound;
  state.phase = "question";
  state.questionStartedAt = now;
  state.scored = false;
  state.correct = null;
  state.reflections = [];
  state.tapIntroAt = 0;
  state.tapStartedAt = 0;
  state.tapScored = false;
  for (const p of state.players) {
    p.answered = false;
    p.choice = null;
    p.answeredAt = null;
    p.roundDelta = 0;
    p.tapCount = 0;
  }
}

export function next(state: GameState, now: number) {
  if (state.phase === "reveal") {
    archive(state);
    if (state.round === 0 && !state.tapDone && state.totalRounds > 1) {
      state.phase = "tap-intro";
      state.tapIntroAt = now;
      state.tapStartedAt = 0;
      state.tapScored = false;
      for (const p of state.players) {
        p.tapCount = p.tapCount ?? 0;
        p.roundDelta = 0;
      }
      bump(state);
      return;
    }
    if (state.round === 1 && !state.drawDone) {
      beginDraw(state, now);
      return;
    }
    if (state.round + 1 >= state.totalRounds) {
      state.phase = "done";
      bump(state);
      return;
    }
    beginQuestion(state, now, state.round + 1);
    bump(state);
    return;
  }
  if (state.phase === "tap-result") {
    if (state.round + 1 >= state.totalRounds) {
      state.phase = "done";
      bump(state);
      return;
    }
    beginQuestion(state, now, state.round + 1);
    bump(state);
    return;
  }
  if (state.phase === "draw-gallery") {
    if (state.round + 1 >= state.totalRounds) {
      state.phase = "done";
      bump(state);
      return;
    }
    beginQuestion(state, now, state.round + 1);
    bump(state);
  }
}

function beginDraw(state: GameState, now: number) {
  state.phase = "draw-play";
  state.drawStartedAt = now;
  state.drawDone = false;
  state.drawings = [];
  state.drawOrder = [];
  bump(state);
}

export function submitDrawing(state: GameState, id: string, img: string, now: number) {
  if (state.phase !== "draw-play") return;
  const player = state.players.find((p) => p.id === id);
  if (!player) return;
  if (!isSafeDrawing(img)) return;
  const existing = state.drawings.find((item) => item.id === id);
  if (existing) existing.img = img;
  else state.drawings.push({ id, img });
  player.lastSeen = now;
  bump(state);
}

export function finishDraw(state: GameState, now: number) {
  if (state.phase !== "draw-play") return;
  state.phase = "draw-gallery";
  state.drawDone = true;
  void now;
  const ids = state.drawings.map((item) => item.id);
  // Stable shuffle from a simple mix so tests can still inspect length, not order.
  for (let i = ids.length - 1; i > 0; i -= 1) {
    const j = (i * 17 + ids[i].charCodeAt(0)) % (i + 1);
    const tmp = ids[i];
    ids[i] = ids[j];
    ids[j] = tmp;
  }
  state.drawOrder = ids;
  bump(state);
}

export function galleryImages(state: GameState): string[] {
  const byId = new Map(state.drawings.map((item) => [item.id, item.img]));
  const order = state.drawOrder.length ? state.drawOrder : state.drawings.map((item) => item.id);
  return order.map((id) => byId.get(id)).filter((img): img is string => Boolean(img));
}

export function isSafeDrawing(img: string): boolean {
  return isDrawingDataUrl(img);
}

export function startTapPlay(state: GameState, now: number) {
  if (state.phase !== "tap-intro") return;
  state.phase = "tap-play";
  state.tapStartedAt = now;
  bump(state);
}

export function reportTaps(state: GameState, id: string, count: number, now: number) {
  if (state.phase !== "tap-play") return;
  const player = state.players.find((p) => p.id === id);
  if (!player) return;
  const n = Math.floor(Number(count));
  if (!Number.isFinite(n) || n < 0 || n > 2500) return;
  const current = player.tapCount ?? 0;
  if (n < current) return;
  player.tapCount = n;
  player.lastSeen = now;
  bump(state);
}

export function finishTap(state: GameState, now: number) {
  if (state.phase !== "tap-play") return;
  if (state.tapScored) return;
  state.phase = "tap-result";
  state.tapScored = true;
  state.tapDone = true;
  void now;
  const awards = tapBattleAwards(state.players.map((p) => ({ id: p.id, count: p.tapCount ?? 0 })));
  for (const p of state.players) p.roundDelta = 0;
  for (const award of awards) {
    const player = state.players.find((p) => p.id === award.id);
    if (!player) continue;
    player.roundDelta = award.points;
    player.score += award.points;
  }
  bump(state);
}

export function isEmoji(value: string): boolean {
  return (EMOJIS as readonly string[]).includes(value);
}

export function applyUp(state: GameState, msg: UpMessage, now: number) {
  if (msg.t === "join") join(state, msg.id, msg.name, now);
  else if (msg.t === "ping") seen(state, msg.id, now);
  else if (msg.t === "answer") answer(state, msg.id, msg.round, msg.choice, now);
  else if (msg.t === "reflect") reflect(state, msg.id, msg.round, msg.text, now);
  else if (msg.t === "taps") reportTaps(state, msg.id, msg.count, now);
  else if (msg.t === "draw") submitDrawing(state, msg.id, msg.img, now);
}

export function toPublic(state: GameState, room: string, now: number): PublicState {
  const show = state.phase === "reveal" || state.phase === "done";
  const inTap = state.phase === "tap-intro" || state.phase === "tap-play" || state.phase === "tap-result";
  const counts = [0, 0, 0, 0];
  if (show) {
    for (const p of state.players) {
      if (p.choice != null) counts[p.choice] += 1;
    }
  }
  const tapAwards =
    state.phase === "tap-result"
      ? tapBattleAwards(state.players.map((p) => ({ id: p.id, count: p.tapCount ?? 0 }))).map((award) => ({
          ...award,
          name: state.players.find((p) => p.id === award.id)?.name ?? "",
        }))
      : [];
  return {
    t: "state",
    room,
    rev: state.rev,
    phase: state.phase,
    reflectionMode: state.reflectionMode,
    round: state.round,
    totalRounds: state.totalRounds,
    questionStartedAt: state.questionStartedAt,
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      answered: p.answered,
      reflected: state.reflections.some((r) => r.id === p.id),
      roundDelta: show || state.phase === "tap-result" ? p.roundDelta : 0,
      connected: now - p.lastSeen < STALE_MS,
      tapCount: inTap ? p.tapCount ?? 0 : 0,
    })),
    answeredCount: state.players.filter((p) => p.answered).length,
    correct: show ? state.correct : null,
    counts: show ? counts : null,
    reflections: show ? state.reflections.map((r) => r.text) : [],
    history: state.history,
    tapIntroAt: state.tapIntroAt,
    tapStartedAt: state.tapStartedAt,
    tapCounts: inTap
      ? state.players.map((p) => ({ id: p.id, name: p.name, count: p.tapCount ?? 0 }))
      : [],
    tapAwards,
    drawStartedAt: state.drawStartedAt,
    drawSubmittedCount: state.drawings.length,
    drawSubmittedIds: state.phase === "draw-play" || state.phase === "draw-gallery" ? state.drawings.map((item) => item.id) : [],
    // Images stay off the retained state message so a full room does not blow the broker.
    drawImages: [],
  };
}

export function roomCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
