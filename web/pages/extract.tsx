import { useState } from "react";

import type { Entity, ExtractResponse } from "../lib/types";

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

function renderHighlightedText(text: string, entities: Entity[]) {
  const parts = [];
  let cursor = 0;

  for (const entity of entities) {
    if (entity.start > cursor) {
      parts.push(text.slice(cursor, entity.start));
    }
    parts.push(
      <mark
        className="entity-span"
        data-testid="entity-span"
        key={`${entity.start}-${entity.end}-${entity.label}`}
        title={entity.label}
      >
        {text.slice(entity.start, entity.end)}
      </mark>
    );
    cursor = Math.max(cursor, entity.end);
  }

  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }

  return parts;
}

export default function ExtractPage() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<ExtractResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit() {
    setLoading(true);
    setError("");
    setResult(null);

    try {
      const response = await fetch(`${API_URL}/extract`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });

      if (!response.ok) {
        setError(await errorMessage(response));
        return;
      }

      const body: ExtractResponse = await response.json();
      setResult(body);
    } catch {
      setError("Could not reach the backend.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <h1>Extract - Named Entity Recognition</h1>
      <textarea value={text} onChange={(e) => setText(e.target.value)} />
      <button onClick={submit} disabled={!text || loading}>
        {loading ? "Extracting..." : "Extract"}
      </button>

      {error && <p role="alert">{error}</p>}

      {result && (
        <section>
          <h2>Entities</h2>
          {result.entities.length > 0 ? (
            <p>{renderHighlightedText(text, result.entities)}</p>
          ) : (
            <p>No entities found.</p>
          )}
        </section>
      )}
    </main>
  );
}
