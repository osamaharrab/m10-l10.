"""FastAPI application for the recipe service."""

import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from neo4j import GraphDatabase
import spacy
import weaviate

from .deps import get_embedder, get_generator, get_nlp, get_session, get_weaviate
from .kg import UnsupportedQueryError, wrap_kg_query
from .m8_rag import load_generator
from .models import (
    ExtractRequest,
    ExtractResponse,
    HealthResponse,
    KGRequest,
    KGResponse,
    RAGRequest,
    RAGResponse,
    ReadyDetail,
    UnsupportedQueryDetail,
)
from .nlp import extract_entities
from .rag import compose_rag
from .w9b_mapper.shapes import SUPPORTED_PATTERNS

SentenceTransformer = None


def _sentence_transformer_class():
    """Load sentence-transformers only when lifespan starts."""

    global SentenceTransformer
    if SentenceTransformer is None:
        from sentence_transformers import SentenceTransformer as _SentenceTransformer

        SentenceTransformer = _SentenceTransformer
    return SentenceTransformer


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Construct shared clients/models once per process."""

    app.state.neo4j_driver = GraphDatabase.driver(
        os.getenv("NEO4J_URI", "bolt://localhost:7687"),
        auth=(
            os.getenv("NEO4J_USER", "neo4j"),
            os.getenv("NEO4J_PASSWORD", "password"),
        ),
    )
    app.state.weaviate_client = weaviate.Client(
        os.getenv("WEAVIATE_URL", "http://localhost:8080")
    )
    app.state.nlp = spacy.load("en_core_web_sm")
    app.state.generator = load_generator()
    app.state.embedder = _sentence_transformer_class()(
        "sentence-transformers/all-MiniLM-L6-v2"
    )

    try:
        yield
    finally:
        driver = getattr(app.state, "neo4j_driver", None)
        if driver is not None:
            driver.close()


app = FastAPI(title="M10 Recipe Service", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("WEB_ORIGIN", "http://localhost:3000")],
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.post("/extract", response_model=ExtractResponse)
def extract(req: ExtractRequest, nlp=Depends(get_nlp)) -> ExtractResponse:
    """Run spaCy NER on the input text."""

    entities = extract_entities(req.text, nlp)
    return ExtractResponse(entities=entities)


@app.post("/kg/query", response_model=KGResponse)
def kg_query(req: KGRequest, session=Depends(get_session)) -> KGResponse:
    """Map a supported question to Cypher and execute it."""

    try:
        cypher, params = wrap_kg_query(req.question)
    except UnsupportedQueryError as exc:
        detail = UnsupportedQueryDetail(
            reason="unsupported_question",
            supported_patterns=list(SUPPORTED_PATTERNS),
        )
        raise HTTPException(status_code=422, detail=detail.model_dump()) from exc

    results = session.run(cypher, **params)
    rows = [record.data() for record in results]
    return KGResponse(cypher=cypher, rows=rows, count=len(rows))


@app.post("/rag/answer", response_model=RAGResponse)
def rag_answer(
    req: RAGRequest,
    weaviate_client=Depends(get_weaviate),
    generator=Depends(get_generator),
    embedder=Depends(get_embedder),
) -> RAGResponse:
    """Retrieve, generate, cite, and refuse ungrounded answers."""

    result = compose_rag(req.question, embedder, weaviate_client, generator, req.k)
    return RAGResponse.model_validate(result)


@app.get("/healthz", response_model=HealthResponse)
def healthz() -> HealthResponse:
    """Liveness probe. Must NOT touch Neo4j or Weaviate."""

    return HealthResponse(status="ok")


@app.get("/readyz", response_model=ReadyDetail)
def readyz(
    session=Depends(get_session), weaviate_client=Depends(get_weaviate)
) -> ReadyDetail:
    """Probe Neo4j and Weaviate readiness."""

    detail = ReadyDetail(neo4j="ok", weaviate="ok")

    try:
        session.run("RETURN 1 AS ok").single()
    except Exception:
        detail.neo4j = "error"

    try:
        if not weaviate_client.is_ready():
            detail.weaviate = "error"
    except Exception:
        detail.weaviate = "error"

    if detail.neo4j != "ok" or detail.weaviate != "ok":
        raise HTTPException(status_code=503, detail=detail.model_dump())

    return detail
