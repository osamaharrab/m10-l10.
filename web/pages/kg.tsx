import { useState } from "react";
import { useRouter } from "next/router";

import { authFetch } from "../lib/api";
import type { KGResponse } from "../lib/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function KgPage() {
  const router = useRouter();
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<KGResponse | null>(null);
  const [error, setError] = useState("");
  const [supportedPatterns, setSupportedPatterns] = useState<string[]>([]);

  async function submit() {
    setError("");
    setSupportedPatterns([]);
    setResult(null);
    try {
      const response = await authFetch(`${API_URL}/kg/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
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
        const body = await response.json();
        setError("Unsupported question.");
        setSupportedPatterns(body.detail?.supported_patterns || []);
        return;
      }
      if (response.status === 503) {
        setError("The knowledge graph backend is not ready.");
        return;
      }
      if (!response.ok) {
        setError(`Request failed with status ${response.status}.`);
        return;
      }

      setResult(await response.json());
    } catch {
      setError("Network error while contacting the API.");
    }
  }

  return (
    <main>
      <h1>Knowledge Graph — Recipe Query</h1>
      <input
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="e.g. Find Sichuan recipes"
      />
      <button onClick={submit} disabled={!question}>Ask</button>
      {error && <p className="error" role="alert">{error}</p>}
      {supportedPatterns.length > 0 && (
        <ul>
          {supportedPatterns.map((pattern) => (
            <li key={pattern}>{pattern}</li>
          ))}
        </ul>
      )}
      {result && (
        <section>
          <h2>Cypher</h2>
          <pre>{result.cypher}</pre>
          <h2>Rows ({result.count})</h2>
          <table>
            <tbody>
              {result.rows.map((row, index) => (
                <tr key={index} data-testid="kg-row">
                  <td><pre>{JSON.stringify(row, null, 2)}</pre></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </main>
  );
}
