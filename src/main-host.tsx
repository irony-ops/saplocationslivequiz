import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/700.css";
import "@fontsource/fraunces/600.css";
import "@fontsource/fraunces/700.css";
import "./styles.css";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { loadQuiz, type Quiz } from "./content";
import { HostApp } from "./host";

function Root() {
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    loadQuiz().then(setQuiz).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "Could not load the quiz");
    });
  }, []);
  if (error) {
    return (
      <main className="boot">
        <div>
          <h1>Quiz content didn’t load</h1>
          <p>{error}</p>
        </div>
      </main>
    );
  }
  if (!quiz) return <main className="boot">Loading the journey…</main>;
  return <HostApp quiz={quiz} />;
}

createRoot(document.getElementById("root")!).render(<Root />);
