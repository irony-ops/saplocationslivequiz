const STOP = new Set(
  "a an the and or of to in on for our we it is was were be this that with from at as my your you i so too not just into onto than then them they their its it's".split(
    " ",
  ),
);

export type CloudToken = { text: string; n: number };

export function cloudTokens(answers: string[]): CloudToken[] {
  const counts = new Map<string, number>();
  for (const raw of answers) {
    const clean = raw
      .trim()
      .toLowerCase()
      .replace(/[’]/g, "'")
      .replace(/[.!?,;:]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) continue;
    const rawWords = clean
      .split(" ")
      .map((w) => w.replace(/[^a-z0-9+'-]/g, ""))
      .filter(Boolean);
    const words = rawWords.filter((w) => w.length > 2 && !STOP.has(w));
    const keys = new Set<string>();
    if (rawWords.length > 0 && rawWords.length <= 4) keys.add(rawWords.join(" "));
    for (const w of words) keys.add(w);
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([text, n]) => ({ text, n }))
    .sort((a, b) => b.n - a.n || b.text.length - a.text.length || a.text.localeCompare(b.text))
    .slice(0, 36);
}

export function cloudLabel(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
