import { useState } from "react";

import type { RAGResponse } from "../lib/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

async function errorMessage(response: Response): Promise<string> {
  if (response.status === 503) {
    return "The backend is starting up -- please try again in a moment.";
  }

  const payload: { detail?: unknown } = await response.json().catch(() => ({}));
  if (response.status === 422 && payload.detail !== undefined) {
    return typeof payload.detail === "string"
      ? payload.detail
      : JSON.stringify(payload.detail);
  }

  return `Request failed with status ${response.status}.`;
}

function renderAnswer(answer: string) {
  return answer.split(/(\[\d+\])/g).map((part, index) => {
    if (/^\[\d+\]$/.test(part)) {
      return (
        <sup data-testid="citation-marker" key={`${part}-${index}`}>
          {part}
        </sup>
      );
    }
    return part;
  });
}

export default function RagPage() {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<RAGResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setLoading(true);
    setError("");
    setResult(null);

    try {
      const response = await fetch(`${API_URL}/rag/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, k: 4 }),
      });

      if (!response.ok) {
        setError(await errorMessage(response));
        return;
      }

      const body: RAGResponse = await response.json();
      setResult(body);
    } catch {
      setError("Could not reach the backend.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <h1>RAG - Cited Answer</h1>
      <input
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="Ask a recipe question..."
      />
      <button onClick={submit} disabled={!question || loading}>
        {loading ? "Asking..." : "Ask"}
      </button>

      {error && <p role="alert">{error}</p>}

      {result && (
        <section>
          <h2>Answer</h2>
          <p>{renderAnswer(result.answer)}</p>

          <h2>Citations</h2>
          {result.citations.length > 0 ? (
            <ul>
              {result.citations.map((citation) => (
                <li key={citation.chunk_id}>
                  chunk_id {citation.chunk_id} score {citation.score.toFixed(2)}
                </li>
              ))}
            </ul>
          ) : (
            <p>No citations.</p>
          )}

          <p>Confidence: {result.confidence.toFixed(2)}</p>
        </section>
      )}
    </main>
  );
}
