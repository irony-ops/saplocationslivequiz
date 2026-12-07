export const BASE_POINTS = 1000;
export const BONUS_POINTS = 500;
export const BONUS_MS = 20_000;
export const STALE_MS = 25_000;

export type Phase = "lobby" | "question" | "reveal" | "done";

export type Player = {
  id: string;
  name: string;
  score: number;
  answered: boolean;
  choice: number | null;
  answeredAt: number | null;
  roundDelta: number;
  lastSeen: number;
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
};

export type UpMessage =
  | { t: "join"; id: string; name: string }
  | { t: "ping"; id: string }
  | { t: "answer"; id: string; round: number; choice: number }
  | { t: "reflect"; id: string; round: number; text: string };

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

export function next(state: GameState, now: number) {
  if (state.phase !== "reveal") return;
  archive(state);
  if (state.round + 1 >= state.totalRounds) {
    state.phase = "done";
    bump(state);
    return;
  }
  state.round += 1;
  state.phase = "question";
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

export function applyUp(state: GameState, msg: UpMessage, now: number) {
  if (msg.t === "join") join(state, msg.id, msg.name, now);
  else if (msg.t === "ping") seen(state, msg.id, now);
  else if (msg.t === "answer") answer(state, msg.id, msg.round, msg.choice, now);
  else if (msg.t === "reflect") reflect(state, msg.id, msg.round, msg.text, now);
}

export function toPublic(state: GameState, room: string, now: number): PublicState {
  const show = state.phase === "reveal" || state.phase === "done";
  const counts = [0, 0, 0, 0];
  if (show) {
    for (const p of state.players) {
      if (p.choice != null) counts[p.choice] += 1;
    }
  }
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
      roundDelta: show ? p.roundDelta : 0,
      connected: now - p.lastSeen < STALE_MS,
    })),
    answeredCount: state.players.filter((p) => p.answered).length,
    correct: show ? state.correct : null,
    counts: show ? counts : null,
    reflections: show ? state.reflections.map((r) => r.text) : [],
    history: state.history,
  };
}

export function roomCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
