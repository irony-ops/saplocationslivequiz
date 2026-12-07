import assert from "node:assert/strict";
import {
  answer,
  createGame,
  join,
  finishDraw,
  finishTap,
  galleryImages,
  next,
  pointsFor,
  reflect,
  reportTaps,
  reveal,
  start,
  startTapPlay,
  submitDrawing,
  tapBattleAwards,
  toPublic,
} from "./engine";
import { chunkDrawing, isDrawingDataUrl, makeAssembler } from "./draw";
import { cloudTokens } from "./cloud";

assert.equal(pointsFor(true, 0), 1500);
assert.equal(pointsFor(true, 10_000), 1250);
assert.equal(pointsFor(true, 20_000), 1000);
assert.equal(pointsFor(true, 40_000), 1000);
assert.equal(pointsFor(false, 0), 0);

const g = createGame(2, true);
join(g, "a", "Mara", 1_000);
join(g, "b", "Jonas", 1_000);
join(g, "a", "Mara K", 1_100);
assert.equal(g.players.length, 2);
assert.equal(g.players[0].name, "Mara K");

start(g, 5_000);
answer(g, "a", 0, 1, 5_000);
answer(g, "a", 0, 0, 6_000);
answer(g, "b", 0, 0, 15_000);
assert.equal(g.players[0].choice, 1);

reveal(g, 1, 20_000);
assert.equal(g.players[0].score, 1500);
assert.equal(g.players[1].score, 0);
reveal(g, 1, 21_000);
assert.equal(g.players[0].score, 1500);

reflect(g, "a", 0, "customers first", 22_000);
reflect(g, "a", 0, "customers always", 23_000);
reflect(g, "b", 0, "closer to customers", 23_000);
const pub = toPublic(g, "room", 23_000);
assert.deepEqual(pub.reflections, ["customers always", "closer to customers"]);
assert.equal(JSON.stringify(pub).includes("Mara"), true);
assert.equal(pub.correct, 1);
assert.equal(pub.players.find((p) => p.id === "a")?.reflected, true);
assert.equal(pub.reflections.some((text) => text.includes("Mara")), false);

next(g, 30_000);
assert.equal(g.phase, "tap-intro");
assert.equal(g.round, 0);
assert.equal(g.history.length, 1);
startTapPlay(g, 31_000);
assert.equal(g.phase, "tap-play");
reportTaps(g, "a", 12, 31_200);
reportTaps(g, "a", 8, 31_400); // lower count ignored
reportTaps(g, "a", 40, 31_600);
reportTaps(g, "b", 22, 31_600);
reportTaps(g, "z", 99, 31_600); // unknown player ignored
finishTap(g, 41_000);
assert.equal(g.phase, "tap-result");
assert.equal(g.players[0].score, 2000); // 1500 + 500
assert.equal(g.players[1].score, 300);
assert.equal(g.players[0].roundDelta, 500);
assert.equal(g.players[1].roundDelta, 300);
next(g, 42_000);
assert.equal(g.phase, "question");
assert.equal(g.round, 1);
assert.equal(g.players[0].score, 2000);
assert.equal(g.players[0].answered, false);
assert.equal(g.players[0].tapCount, 0);

answer(g, "b", 1, 2, 42_000);
reveal(g, 2, 43_000);
assert.equal(g.players[1].score, 1800); // 300 tap prize + 1500 quiz
const TINY_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

next(g, 44_000);
assert.equal(g.phase, "draw-play");
assert.equal(g.history.length, 2);
submitDrawing(g, "a", TINY_JPEG, 44_100);
submitDrawing(g, "a", "data:text/plain;base64,aaaa", 44_150);
submitDrawing(g, "b", TINY_JPEG, 44_200);
submitDrawing(g, "z", TINY_JPEG, 44_200);
assert.equal(g.drawings.length, 2);
const drawn = toPublic(g, "room", 44_200);
assert.equal(drawn.drawSubmittedCount, 2);
assert.deepEqual(drawn.drawImages, []);
assert.equal(drawn.drawSubmittedIds.includes("a"), true);
assert.equal(JSON.stringify(drawn).includes(TINY_JPEG), false);
finishDraw(g, 104_000);
assert.equal(g.phase, "draw-gallery");
assert.equal(galleryImages(g).length, 2);
assert.equal(galleryImages(g).every((img) => img.startsWith("data:image/jpeg")), true);
next(g, 105_000);
assert.equal(g.phase, "done");

const during = createGame(1, true);
join(during, "x", "Xi", 1);
start(during, 1);
answer(during, "x", 0, 0, 2);
const mid = toPublic(during, "r", 3);
assert.equal(mid.correct, null);
assert.equal(mid.counts, null);
assert.equal(mid.reflections.length, 0);
assert.equal(mid.answeredCount, 1);

const tokens = cloudTokens(["customers first", "closer to customers"]);
assert.equal(tokens[0].text, "customers");
assert.equal(tokens[0].n, 2);


const awards = tapBattleAwards([
  { id: "a", count: 30 },
  { id: "b", count: 30 },
  { id: "c", count: 10 },
  { id: "d", count: 0 },
]);
assert.deepEqual(
  awards.map((row) => [row.id, row.place, row.points]),
  [
    ["a", 1, 500],
    ["b", 1, 500],
    ["c", 3, 200],
  ],
);

const solo = tapBattleAwards([
  { id: "x", count: 5 },
  { id: "y", count: 1 },
]);
assert.deepEqual(
  solo.map((row) => [row.id, row.place, row.points]),
  [
    ["x", 1, 500],
    ["y", 2, 300],
  ],
);

assert.deepEqual(tapBattleAwards([{ id: "z", count: 0 }]), []);

// A one-stop quiz skips the tap battle and goes straight to done.
const short = createGame(1, true);
join(short, "a", "Ada", 1);
start(short, 2);
answer(short, "a", 0, 0, 3);
reveal(short, 0, 4);
next(short, 5);
assert.equal(short.phase, "done");

assert.equal(isDrawingDataUrl(TINY_JPEG), true);
assert.equal(isDrawingDataUrl("data:image/png;base64,xxx="), false);
const parts = chunkDrawing("a", "Z".repeat(20_000), 8_000);
assert.equal(parts.length, 3);
assert.equal(parts[0].t, "draw-part");
const assemble = makeAssembler();
let ready: string | null = null;
for (const part of parts) {
  if (part.t === "draw-part") ready = assemble(part.id, part.part, part.parts, part.body);
}
assert.equal(ready, "Z".repeat(20_000));
assert.equal(chunkDrawing("a", TINY_JPEG, 8_000)[0].t, "draw");

console.log("engine ok");
