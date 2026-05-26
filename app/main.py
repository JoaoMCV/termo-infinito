from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.game import MAX_ATTEMPTS, NORMALIZED_WORDS, WORD_LENGTH, evaluate_guess, normalize_word, select_secret_word, validate_guess
from app.storage import (
    create_session,
    get_leaderboard,
    get_session,
    get_session_guesses,
    increment_attempts,
    initialize_database,
    record_guess,
    reset_session_round,
    update_leaderboard,
)

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

app = FastAPI(title="Termo Infinito")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


class SessionCreateRequest(BaseModel):
    username: str = Field(min_length=1, max_length=32)


class GuessRequest(BaseModel):
    session_id: str = Field(min_length=1)
    guess: str = Field(min_length=1, max_length=16)


@app.on_event("startup")
def startup() -> None:
    initialize_database()


@app.get("/", response_class=HTMLResponse)
def index() -> str:
    return (STATIC_DIR / "index.html").read_text(encoding="utf-8")


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/session/start")
def start_session(request: SessionCreateRequest) -> dict[str, object]:
    username = request.username.strip()
    if not username:
        raise HTTPException(status_code=400, detail="Nome de usuário obrigatório")

    session_id = create_session(username=username, secret=select_secret_word())
    return build_state(session_id)


@app.get("/api/session/{session_id}")
def session_state(session_id: str) -> dict[str, object]:
    session = get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Sessão não encontrada")
    return build_state(session_id)


@app.post("/api/guess")
def submit_guess(request: GuessRequest) -> dict[str, object]:
    session = get_session(request.session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Sessão não encontrada")

    if not session["active"]:
        raise HTTPException(status_code=409, detail="Rodada encerrada. Reinicie a sessão.")

    secret = str(session["current_secret"])
    current_round = int(session["current_round"])

    try:
        guess = validate_guess(request.guess, NORMALIZED_WORDS)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

    turn_number = increment_attempts(request.session_id)
    feedback = evaluate_guess(secret, guess)
    record_guess(request.session_id, current_round, turn_number, guess, feedback)

    won = normalize_word(guess) == normalize_word(secret)
    lost = turn_number >= MAX_ATTEMPTS and not won
    round_over: dict[str, object] | None = None

    if won or lost:
        update_leaderboard(str(session["username"]), won=won)
        round_over = {
            "outcome": "win" if won else "loss",
            "secret": secret,
            "turns": turn_number,
        }
        reset_session_round(request.session_id, select_secret_word())

    return {
        "session": build_state(request.session_id),
        "feedback": feedback,
        "won": won,
        "lost": lost,
        "round_over": round_over,
    }


@app.get("/api/leaderboard")
def leaderboard(limit: int = 10) -> dict[str, object]:
    rows = get_leaderboard(limit=limit)
    return {
        "items": [
            {
                "username": row["username"],
                "wins": row["wins"],
                "games": row["games"],
            }
            for row in rows
        ]
    }


def build_state(session_id: str) -> dict[str, object]:
    session = get_session(session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Sessão não encontrada")

    guesses = get_session_guesses(session_id, int(session["current_round"]))
    board = [
        {
            "guess": row["guess"],
            "feedback": json.loads(row["feedback_json"]),
            "turn_number": row["turn_number"],
        }
        for row in guesses
    ]

    return {
        "session_id": session["session_id"],
        "username": session["username"],
        "current_round": session["current_round"],
        "attempts_used": session["attempts_used"],
        "max_attempts": MAX_ATTEMPTS,
        "word_length": WORD_LENGTH,
        "board": board,
        "active": bool(session["active"]),
    }
