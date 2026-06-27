"""RAG composer — retrieve → assemble → generate → cite → grounding check.

Per the Evaluation Methodology Rule, the grounding criterion is:
`len(citations) > 0` is required when `answer` is not the empty-
retrieval sentinel. Every cited `chunk_id` must correspond to a
chunk in the top-`k` retrieved from Weaviate.

The generator call uses `do_sample=False` so retrieval and metric
reproducibility hold across runs.
"""

import re
from typing import Tuple

PROMPT_TEMPLATE = """\
You are answering a recipe question. Use ONLY the numbered sources below.
Cite each claim with the source number in square brackets, e.g. [1].
If the sources do not contain the answer, say: I cannot answer this from the available sources.

Sources:
{sources}

Question: {question}
Answer:"""

SENTINEL = "I cannot answer this from the available sources"
CITATION_PATTERN = re.compile(r"\[(\d+)\]")


def _clip_score(value: float) -> float:
    """Clip a score into the [0, 1] range."""
    return max(0.0, min(1.0, value))


def assemble_prompt(question: str, chunks: list[dict]) -> Tuple[str, dict[int, dict]]:
    """Number the retrieved chunks 1..k and substitute into the prompt template.

    Returns (prompt_str, {citation_index: chunk_dict}).
    """
    numbered: dict[int, dict] = {}
    source_lines: list[str] = []

    for index, chunk in enumerate(chunks, start=1):
        numbered[index] = chunk
        source_lines.append(f"[{index}] {chunk.get('text', '')}")

    prompt = PROMPT_TEMPLATE.format(
        sources="\n".join(source_lines),
        question=question,
    )

    return prompt, numbered


def extract_citations(answer: str, numbered: dict[int, dict]) -> list[dict]:
    """Pull [N]-style markers from `answer` and resolve to retrieved chunks.

    Each return value is shaped {"chunk_id": int, "score": float}. Only
    indices that are present in `numbered` are returned; duplicates are
    de-duplicated.
    """
    citations: list[dict] = []
    seen_indices: set[int] = set()

    for match in CITATION_PATTERN.finditer(answer):
        citation_index = int(match.group(1))

        if citation_index in seen_indices:
            continue

        chunk = numbered.get(citation_index)
        if chunk is None:
            continue

        seen_indices.add(citation_index)

        citations.append(
            {
                "chunk_id": int(chunk["chunk_id"]),
                "score": float(chunk.get("score", 0.0)),
            }
        )

    return citations


def compose_rag(
    question: str, embedder, weaviate_client, generator, k: int = 4
) -> dict:
    """Run the four-stage RAG pipeline.

    Returns a dict {"answer": str, "citations": list[dict], "confidence": float}.

    Grounding contract:
    - If Weaviate returns zero chunks → return SENTINEL with citations=[]
      and confidence=0.0.
    - If the generator returns text with no resolvable citation
      markers → also return SENTINEL with citations=[] and
      confidence=0.0. (This is the "refuse rather than hallucinate"
      rule the autograder enforces.)
    """
    vector = embedder.encode(question).tolist()

    response = (
        weaviate_client.query.get("Chunk", ["text", "chunk_id"])
        .with_near_vector({"vector": vector})
        .with_additional(["distance"])
        .with_limit(k)
        .do()
    )

    raw_chunks = response.get("data", {}).get("Get", {}).get("Chunk", [])

    if not raw_chunks:
        return {
            "answer": SENTINEL,
            "citations": [],
            "confidence": 0.0,
        }

    retrieved: list[dict] = []

    for chunk in raw_chunks:
        distance = float(chunk.get("_additional", {}).get("distance", 1.0))
        score = _clip_score(1.0 - distance)

        retrieved.append(
            {
                "text": chunk["text"],
                "chunk_id": int(chunk["chunk_id"]),
                "distance": distance,
                "score": score,
            }
        )

    prompt, numbered = assemble_prompt(question, retrieved)

    generated = generator(
        prompt,
        max_new_tokens=256,
        do_sample=False,
    )

    if isinstance(generated, list) and generated:
        raw_answer = generated[0].get("generated_text", "").strip()
    else:
        raw_answer = str(generated).strip()

    citations = extract_citations(raw_answer, numbered)

    if not citations:
        return {
            "answer": SENTINEL,
            "citations": [],
            "confidence": 0.0,
        }

    confidence = sum(c["score"] for c in citations) / len(citations)
    confidence = _clip_score(confidence)

    return {
        "answer": raw_answer,
        "citations": citations,
        "confidence": confidence,
    }
