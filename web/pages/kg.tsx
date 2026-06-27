import { useState } from "react";

import type { KGResponse } from "../lib/types";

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

function formatCell(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }
  return String(value);
}

export default function KgPage() {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<KGResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setLoading(true);
    setError("");
    setResult(null);

    try {
      const response = await fetch(`${API_URL}/kg/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });

      if (!response.ok) {
        setError(await errorMessage(response));
        return;
      }

      const body: KGResponse = await response.json();
      setResult(body);
    } catch {
      setError("Could not reach the backend.");
    } finally {
      setLoading(false);
    }
  }

  const columns = result
    ? Array.from(new Set(result.rows.flatMap((row) => Object.keys(row))))
    : [];

  return (
    <main>
      <h1>Knowledge Graph - Recipe Query</h1>
      <input
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="e.g. Find Sichuan recipes"
      />
      <button onClick={submit} disabled={!question || loading}>
        {loading ? "Asking..." : "Ask"}
      </button>

      {error && <p role="alert">{error}</p>}

      {result && (
        <section>
          <h2>Cypher</h2>
          <pre>{result.cypher}</pre>

          <h2>Rows ({result.count})</h2>
          {result.rows.length > 0 ? (
            <table>
              <thead>
                <tr>
                  {columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, rowIndex) => (
                  <tr data-testid="kg-row" key={rowIndex}>
                    {columns.map((column) => (
                      <td key={column}>{formatCell(row[column])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>No rows returned.</p>
          )}
        </section>
      )}
    </main>
  );
}
