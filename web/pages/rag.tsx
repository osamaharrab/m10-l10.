import { useState } from "react";
import { useRouter } from "next/router";

import { authFetch } from "../lib/api";
import type { RAGResponse } from "../lib/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function RagPage() {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<RAGResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError("");
    setResult(null);
    setLoading(true);
    try {
      const response = await authFetch(`${API_URL}/rag/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, k: 4 }),
      });

      if (response.status === 401) {
        await router.push("/login");
        return;
      }
      if (response.status === 403) {
        setError("Insufficient scope for this action.");
        return;
      }
      if (response.status === 422) {
        setError("Enter a question and choose a retrieval count from 1 to 10.");
        return;
      }
      if (response.status === 503) {
        setError("The RAG backend is not ready.");
        return;
      }
      if (!response.ok) {
        setError(`Request failed with status ${response.status}.`);
        return;
      }

      setResult(await response.json());
    } catch {
      setError("Network error while contacting the API.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <h1>RAG — Cited Answer</h1>
      <input
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="Ask a recipe question..."
      />
      <button onClick={submit} disabled={!question || loading}>
        {loading ? "Asking..." : "Ask"}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <section>
          <h2>Answer</h2>
          <p>{result.answer}</p>
          {result.citations.length > 0 && (
            <p>
              {result.citations.map((citation, index) => (
                <span
                  className="citation-marker"
                  data-testid="citation-marker"
                  key={citation.chunk_id}
                  title={`score ${citation.score.toFixed(2)}`}
                >
                  [{index + 1}] chunk {citation.chunk_id}
                </span>
              ))}
            </p>
          )}
          <p>Confidence: {result.confidence.toFixed(2)}</p>
        </section>
      )}
    </main>
  );
}
