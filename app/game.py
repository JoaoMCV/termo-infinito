from __future__ import annotations

import random
import unicodedata
from dataclasses import dataclass
from pathlib import Path

WORD_LENGTH = 5
MAX_ATTEMPTS = 6
BASE_DIR = Path(__file__).resolve().parent.parent
WORDLIST_PATH = BASE_DIR / "termoDicio.txt"


def load_words() -> list[str]:
    words: list[str] = []
    for raw_line in WORDLIST_PATH.read_text(encoding="utf-8").splitlines():
        word = raw_line.strip().lower()
        if len(word) == WORD_LENGTH and word.isalpha():
            words.append(word)
    if not words:
        raise RuntimeError(f"No valid words found in {WORDLIST_PATH}")
    return words


WORDS = load_words()


def normalize_word(value: str) -> str:
    normalized = unicodedata.normalize("NFD", value.strip().lower())
    return "".join(character for character in normalized if unicodedata.category(character) != "Mn")


NORMALIZED_WORDS = {normalize_word(word) for word in WORDS}


def validate_guess(guess: str, valid_words: set[str]) -> str:
    normalized = normalize_word(guess)
    if len(normalized) != WORD_LENGTH:
        raise ValueError(f"A palavra precisa ter {WORD_LENGTH} letras")
    if not normalized.isalpha():
        raise ValueError("Use apenas letras")
    if normalized not in valid_words:
        raise ValueError("Palavra inválida")
    return normalized


def select_secret_word() -> str:
    return random.choice(WORDS)


def evaluate_guess(secret: str, guess: str) -> list[dict[str, str]]:
    secret_normalized = normalize_word(secret)
    guess_normalized = normalize_word(guess)

    result = ["absent"] * WORD_LENGTH
    remaining_letters: dict[str, int] = {}

    for index, letter in enumerate(secret_normalized):
        if guess_normalized[index] == letter:
            result[index] = "correct"
        else:
            remaining_letters[letter] = remaining_letters.get(letter, 0) + 1

    for index, letter in enumerate(guess_normalized):
        if result[index] == "correct":
            continue
        if remaining_letters.get(letter, 0) > 0:
            result[index] = "present"
            remaining_letters[letter] -= 1

    return [{"letter": letter, "status": status} for letter, status in zip(guess_normalized, result, strict=True)]


@dataclass(slots=True)
class RoundResult:
    won: bool
    lost: bool
    feedback: list[dict[str, str]]
