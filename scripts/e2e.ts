import { chromium, type Page } from "playwright";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";

const base = process.env.E2E_URL ?? "http://127.0.0.1:4317";
const outDir = process.env.SHOTS ?? "/opt/cursor/artifacts";
const quiz = JSON.parse(readFileSync(new URL("../public/content/rounds.json", import.meta.url), "utf8")) as {
  rounds: { options: string[]; correct: number }[];
};

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const hostContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const host = await hostContext.newPage();
host.on("pageerror", (error) => console.log("host error", error.message));

await host.goto(`${base}/?via=relay`, { waitUntil: "networkidle" });
await host.getByTestId("open-lobby").click();
await host.getByTestId("relay").filter({ hasText: "Relay on" }).waitFor({ timeout: 25000 });
const code = (await host.getByTestId("room-code").innerText()).trim();
console.log("room", code);

async function join(name: string): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log(name, error.message));
  await page.goto(`${base}/play.html?room=${encodeURIComponent(code)}&via=relay`, { waitUntil: "networkidle" });
  await page.getByTestId("nickname").fill(name);
  await page.getByTestId("join").click();
  await page.getByRole("heading", { name: new RegExp(name) }).waitFor({ timeout: 25000 });
  return page;
}

const mara = await join("Mara");
const jonas = await join("Jonas");
await host.getByTestId("player-row").nth(1).waitFor({ timeout: 15000 });
await host.getByTestId("start").click();
await mara.getByRole("heading", { name: "Where was this?" }).waitFor({ timeout: 15000 });
await mara.screenshot({ path: `${outDir}/phone-view.png` });

const first = quiz.rounds[0];
await mara.getByTestId(`option-${first.correct}`).click();
const wrong = first.correct === 0 ? 1 : 0;
await jonas.getByTestId(`option-${wrong}`).click();
await host.getByTestId("vote-count").filter({ hasText: "2" }).waitFor({ timeout: 15000 });
await host.screenshot({ path: `${outDir}/host-question.png` });

await host.getByTestId("reveal").click();
await host.getByTestId("city").waitFor();
await host.getByTestId("leaderboard").waitFor();
await host.screenshot({ path: `${outDir}/host-reveal.png` });

await mara.getByTestId("reflection-input").fill("customers first");
await mara.getByTestId("reflection-send").click();
await jonas.getByTestId("reflection-input").fill("closer to customers");
await jonas.getByTestId("reflection-send").click();
await host.getByText("Customers", { exact: true }).waitFor({ timeout: 15000 });
await host.getByTestId("word-cloud").scrollIntoViewIfNeeded();
await host.screenshot({ path: `${outDir}/host-wordcloud.png` });
console.log("word cloud visible");

for (let stop = 0; stop < quiz.rounds.length - 1; stop++) {
  await host.getByTestId("next").click();
  await host.getByTestId("reveal").click();
  await host.getByTestId("city").waitFor();
}
await host.getByTestId("next").click();
await host.getByRole("heading", { name: "Our 2026 journey" }).waitFor({ timeout: 10000 });
await host.getByText("Mara").first().waitFor();
await host.getByText("Jonas").first().waitFor();
const maraScore = await host.getByTestId("leaderboard").innerText();
if (!/Mara[\s\S]{0,40}1,\d{3}/.test(maraScore)) {
  throw new Error(`expected Mara's score on the final board, saw:\n${maraScore}`);
}
console.log("journey complete");
await browser.close();
