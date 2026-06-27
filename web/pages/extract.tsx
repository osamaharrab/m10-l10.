import { useState } from "react";
import { useRouter } from "next/router";

import { authFetch } from "../lib/api";
import type { ExtractResponse } from "../lib/types";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export default function ExtractPage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [result, setResult] = useState<ExtractResponse | null>(null);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    setResult(null);
    try {
      const response = await authFetch(`${API_URL}/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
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
        setError("Enter text between 1 and 5000 characters.");
        return;
      }
      if (response.status === 503) {
        setError("The extraction backend is not ready.");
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
      <h1>Extract — Named Entity Recognition</h1>
      <textarea value={text} onChange={(e) => setText(e.target.value)} />
      <button onClick={submit} disabled={!text}>Extract</button>
      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <section>
          <h2>Entities</h2>
          {result.entities.length === 0 ? (
            <p>No entities found.</p>
          ) : (
            <ul>
              {result.entities.map((entity, index) => (
                <li key={`${entity.start}-${entity.end}-${index}`}>
                  <span className="entity-span" data-testid="entity-span">
                    {entity.text}
                  </span>{" "}
                  <code>{entity.label}</code>{" "}
                  <small>{entity.start}-{entity.end}</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
