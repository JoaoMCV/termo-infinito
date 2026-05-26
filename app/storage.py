from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator
from uuid import uuid4

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "termo_infinito.sqlite3"


def connect() -> sqlite3.Connection:
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database() -> None:
    with connect() as connection:
        connection.executescript(
            """
            PRAGMA journal_mode = WAL;

            CREATE TABLE IF NOT EXISTS sessions (
                session_id TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                current_secret TEXT NOT NULL,
                current_round INTEGER NOT NULL DEFAULT 1,
                attempts_used INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS guesses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                round_number INTEGER NOT NULL,
                turn_number INTEGER NOT NULL,
                guess TEXT NOT NULL,
                feedback_json TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (session_id) REFERENCES sessions(session_id)
            );

            CREATE TABLE IF NOT EXISTS leaderboard (
                username TEXT PRIMARY KEY,
                wins INTEGER NOT NULL DEFAULT 0,
                games INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            """
        )


@contextmanager
def transaction() -> Iterator[sqlite3.Connection]:
    with connect() as connection:
        try:
            yield connection
            connection.commit()
        except Exception:
            connection.rollback()
            raise


def create_session(username: str, secret: str) -> str:
    session_id = str(uuid4())
    with transaction() as connection:
        connection.execute(
            """
            INSERT INTO sessions (session_id, username, current_secret)
            VALUES (?, ?, ?)
            """,
            (session_id, username, secret),
        )
        connection.execute(
            """
            INSERT INTO leaderboard (username, wins, games)
            VALUES (?, 0, 0)
            ON CONFLICT(username) DO NOTHING
            """,
            (username,),
        )
    return session_id


def get_session(session_id: str) -> sqlite3.Row | None:
    with connect() as connection:
        return connection.execute(
            "SELECT * FROM sessions WHERE session_id = ?",
            (session_id,),
        ).fetchone()


def reset_session_round(session_id: str, secret: str) -> None:
    with transaction() as connection:
        connection.execute(
            """
            UPDATE sessions
            SET current_secret = ?, current_round = current_round + 1, attempts_used = 0, active = 1, updated_at = CURRENT_TIMESTAMP
            WHERE session_id = ?
            """,
            (secret, session_id),
        )


def record_guess(session_id: str, round_number: int, turn_number: int, guess: str, feedback: list[dict[str, str]]) -> None:
    with transaction() as connection:
        connection.execute(
            """
            INSERT INTO guesses (session_id, round_number, turn_number, guess, feedback_json)
            VALUES (?, ?, ?, ?, ?)
            """,
            (session_id, round_number, turn_number, guess, json.dumps(feedback, ensure_ascii=False)),
        )


def increment_attempts(session_id: str) -> int:
    with transaction() as connection:
        connection.execute(
            "UPDATE sessions SET attempts_used = attempts_used + 1, updated_at = CURRENT_TIMESTAMP WHERE session_id = ?",
            (session_id,),
        )
        row = connection.execute(
            "SELECT attempts_used FROM sessions WHERE session_id = ?",
            (session_id,),
        ).fetchone()
        return int(row["attempts_used"])


def update_leaderboard(username: str, won: bool) -> None:
    with transaction() as connection:
        connection.execute(
            """
            INSERT INTO leaderboard (username, wins, games, updated_at)
            VALUES (?, ?, 1, CURRENT_TIMESTAMP)
            ON CONFLICT(username) DO UPDATE SET
                wins = wins + excluded.wins,
                games = games + 1,
                updated_at = CURRENT_TIMESTAMP
            """,
            (username, 1 if won else 0),
        )


def get_leaderboard(limit: int = 10) -> list[sqlite3.Row]:
    with connect() as connection:
        return connection.execute(
            """
            SELECT username, wins, games
            FROM leaderboard
            ORDER BY wins DESC, games ASC, username COLLATE NOCASE ASC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()


def get_session_guesses(session_id: str, round_number: int) -> list[sqlite3.Row]:
    with connect() as connection:
        return connection.execute(
            """
            SELECT guess, feedback_json, turn_number
            FROM guesses
            WHERE session_id = ? AND round_number = ?
            ORDER BY turn_number ASC
            """,
            (session_id, round_number),
        ).fetchall()
