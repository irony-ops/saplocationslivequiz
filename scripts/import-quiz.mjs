import fs from "node:fs";
import path from "node:path";

const htmlPath = process.argv[2];
const outRoot = process.argv[3] || "public";
if (!htmlPath) {
  console.error("Usage: npm run import -- path/to/sap-locations-quiz-en.html [output-dir]");
  process.exit(1);
}

const html = fs.readFileSync(htmlPath, "utf8");
const photoDir = path.join(outRoot, "photos");
fs.mkdirSync(photoDir, { recursive: true });
fs.mkdirSync(path.join(outRoot, "content"), { recursive: true });

function matchBracket(source, start) {
  const open = source[start];
  const close = open === "[" ? "]" : "}";
  let depth = 0;
  let quote = "";
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseArray(text) {
  const relaxed = text.replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(relaxed);
}

function findAssignedArray(source) {
  const markers = [/rounds\s*[:=]\s*\[/gi, /questions\s*[:=]\s*\[/gi, /QUIZ\s*[:=]\s*\[/g, /stops\s*[:=]\s*\[/gi];
  for (const re of markers) {
    for (const match of source.matchAll(re)) {
      const start = match.index + match[0].length - 1;
      const end = matchBracket(source, start);
      if (end < 0) continue;
      try {
        const value = parseArray(source.slice(start, end + 1));
        if (Array.isArray(value) && value.length) return value;
      } catch {
        /* try the next assignment */
      }
    }
  }
  return null;
}

let imageSerial = 0;
function storeImage(value, roundIndex) {
  if (typeof value !== "string") return null;
  const data = /^data:image\/(png|jpe?g|webp);base64,([a-z0-9+/=\s]+)$/i.exec(value.trim());
  if (data) {
    imageSerial += 1;
    const ext = data[1].toLowerCase() === "jpeg" ? "jpg" : data[1].toLowerCase();
    const name = `round-${String(roundIndex + 1).padStart(2, "0")}-${imageSerial}.${ext}`;
    fs.writeFileSync(path.join(photoDir, name), Buffer.from(data[2].replace(/\s/g, ""), "base64"));
    return `photos/${name}`;
  }
  if (value.startsWith("photos/") || value.startsWith("./photos/")) return value.replace(/^\.\//, "");
  return null;
}

function pick(obj, keys) {
  for (const key of keys) {
    if (obj[key] != null && obj[key] !== "") return obj[key];
  }
  return undefined;
}

function asOptions(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (typeof item === "string") return { label: item, correct: false };
    const label = String(pick(item, ["label", "text", "city", "name", "value"]) ?? "");
    const correct = Boolean(pick(item, ["correct", "isCorrect", "answer"]));
    return { label, correct };
  }).filter((item) => item.label);
}

function imageEntries(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map((item) => {
      if (typeof item === "string") return { src: item, credit: "", alt: "" };
      if (item && typeof item === "object") {
        return {
          src: String(item.src || item.url || ""),
          credit: String(item.credit || item.attribution || ""),
          alt: String(item.alt || ""),
        };
      }
      return null;
    })
    .filter((item) => item && item.src);
}

function normalize(raw, index) {
  const city = String(pick(raw, ["city", "answer", "location", "correctCity", "place", "name"]) ?? "").trim();
  let options = asOptions(pick(raw, ["options", "choices", "cities", "answers"]));
  let correct = pick(raw, ["correct", "correctIndex", "answerIndex"]);
  if (typeof correct === "string" && Number.isNaN(Number(correct))) {
    const found = options.findIndex((item) => item.label === correct);
    if (found >= 0) correct = found;
    else if (city) {
      options = [{ label: city, correct: true }, ...options.filter((item) => item.label !== city)].slice(0, 4);
      while (options.length < 4) options.push({ label: `Option ${options.length + 1}`, correct: false });
      correct = 0;
    }
  }
  if (options.some((item) => item.correct)) correct = options.findIndex((item) => item.correct);
  const labels = options.map((item) => item.label);
  if (!labels.length && !city) return null;
  if ((correct == null || correct === "") && city) {
    const found = labels.indexOf(city);
    correct = found >= 0 ? found : 0;
  }
  const correctIndex = Number(correct);
  const entries = imageEntries(pick(raw, ["photos", "images", "imgs", "image"]));
  const photos = entries.map((image) => storeImage(image.src, index)).filter(Boolean);
  const credits = [...new Set(entries.map((image) => image.credit.trim()).filter(Boolean))];
  const ownCredit = String(pick(raw, ["credit", "credits", "photoCredit", "attribution"]) ?? "").trim();
  return {
    city: city || labels[correctIndex] || labels[0],
    country: String(pick(raw, ["country", "region"]) ?? ""),
    theme: String(pick(raw, ["theme"]) ?? ""),
    options: labels.slice(0, 4),
    correct: Number.isInteger(correctIndex) ? correctIndex : 0,
    fact: String(pick(raw, ["fact", "funFact", "fun_fact", "trivia", "blurb"]) ?? ""),
    credit: ownCredit || credits.join(" · "),
    creditUrl: String(pick(raw, ["creditUrl", "source", "sourceUrl"]) ?? ""),
    prompt: String(pick(raw, ["prompt", "reflection", "reflectionPrompt", "journey", "journeyPrompt"]) ?? "One word for this stop"),
    photos,
  };
}

function findJsonScript(source) {
  const re = /<script\b[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const match of source.matchAll(re)) {
    try {
      const value = JSON.parse(match[1].trim());
      if (Array.isArray(value) && value.length && (value[0].answer || value[0].options || value[0].fact)) return value;
    } catch {
      /* the next script tag may be the rounds */
    }
  }
  return null;
}

function fromHtml(source) {
  const chunks = source.split(/<(?:section|article)\b/i).slice(1);
  const rounds = [];
  chunks.forEach((chunk, index) => {
    const images = [...chunk.matchAll(/src\s*=\s*["'](data:image\/[^"']+)["']/gi)].map((match) => match[1]);
    const buttons = [...chunk.matchAll(/<(?:button|li)\b([^>]*)>([\s\S]*?)<\/(?:button|li)>/gi)].map((match) => ({
      label: match[2].replace(/<[^>]+>/g, "").trim(),
      correct: /correct|answer|data-correct\s*=\s*["']true["']/i.test(match[1] + match[2]),
    })).filter((item) => item.label);
    const text = (className) => {
      const re = new RegExp(`<[^>]*class\\s*=\\s*["'][^"']*${className}[^"']*["'][^>]*>([\\s\\S]*?)</`, "i");
      const match = re.exec(chunk);
      return match ? match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
    };
    if (!buttons.length && !images.length) return;
    rounds.push(
      normalize(
        {
          options: buttons,
          fact: text("fact"),
          credit: text("credit"),
          prompt: text("prompt") || text("reflection"),
          images,
        },
        index,
      ),
    );
  });
  return rounds.filter(Boolean);
}

function shuffleOptions(round) {
  const labels = round.options.slice();
  const answer = labels[round.correct];
  if (!answer || labels.length < 2) return;
  let seed = 2166136261;
  for (const ch of `${round.city}\0${labels.join("|")}`) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  const rand = () => {
    seed >>>= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = labels.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [labels[i], labels[j]] = [labels[j], labels[i]];
  }
  round.options = labels;
  round.correct = labels.indexOf(answer);
}

let rawRounds = findJsonScript(html) || findAssignedArray(html);
let rounds = rawRounds ? rawRounds.map((round, index) => normalize(round, index)).filter(Boolean) : [];
if (!rounds.length) rounds = fromHtml(html);
if (!rounds.length) {
  console.error("Could not find rounds in that HTML. Expected a rounds = [...] array, or sections with options and data-url images.");
  process.exit(1);
}

for (const round of rounds) shuffleOptions(round);

const looseImages = [...html.matchAll(/data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/=\s]+/gi)].map((match) => match[0]);
let cursor = 0;
for (const round of rounds) {
  if (round.photos.length) continue;
  if (cursor < looseImages.length) round.photos.push(storeImage(looseImages[cursor++], rounds.indexOf(round)));
}

const quiz = {
  title: "SAP office locations",
  journeyTitle: "Our 2026 journey",
  note: `Imported from ${path.basename(htmlPath)}`,
  rounds,
};
fs.writeFileSync(path.join(outRoot, "content", "rounds.json"), JSON.stringify(quiz, null, 2));
console.log(`Imported ${rounds.length} rounds into ${path.join(outRoot, "content", "rounds.json")}`);
