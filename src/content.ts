import { assetUrl } from "./base";

export type Round = {
  city: string;
  country: string;
  theme?: string;
  options: string[];
  correct: number;
  fact?: string;
  credit: string;
  creditUrl?: string;
  prompt: string;
  photos: string[];
};

export type Quiz = {
  title: string;
  journeyTitle: string;
  rounds: Round[];
};

export async function loadQuiz(): Promise<Quiz> {
  const res = await fetch(assetUrl("content/rounds.json"), { cache: "no-cache" });
  if (!res.ok) throw new Error("The quiz file did not load. Check that content/rounds.json is next to this page.");
  const data = (await res.json()) as Quiz;
  if (!Array.isArray(data.rounds) || data.rounds.length === 0) throw new Error("The quiz has no rounds.");
  return data;
}
