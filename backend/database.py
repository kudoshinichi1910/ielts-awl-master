"""SQLite database configuration and schema initialization."""
from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Iterator
from zoneinfo import ZoneInfo

TZ = ZoneInfo("Asia/Ho_Chi_Minh")
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "awl.db"


def now_vn() -> datetime:
    """Return current datetime in Asia/Ho_Chi_Minh timezone."""
    return datetime.now(TZ)


def today_vn_str() -> str:
    """Return current YYYY-MM-DD in Asia/Ho_Chi_Minh timezone."""
    return now_vn().strftime("%Y-%m-%d")


def get_connection() -> sqlite3.Connection:
    """Create a configured SQLite connection with Row factory and WAL mode."""
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False, timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    """Context manager yielding a SQLite connection with auto-commit/rollback."""
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    headword TEXT NOT NULL UNIQUE,
    ipa TEXT DEFAULT '',
    pos TEXT DEFAULT '',
    sublist INTEGER NOT NULL DEFAULT 1,
    meaning_vi TEXT NOT NULL,
    definition_en TEXT DEFAULT '',
    related_forms TEXT DEFAULT '[]',
    example_en TEXT DEFAULT '',
    example_vi TEXT DEFAULT '',
    tags TEXT DEFAULT '',
    notes TEXT DEFAULT '',
    source TEXT DEFAULT 'awl_csv',
    status TEXT NOT NULL DEFAULT 'new',
    ease_factor REAL NOT NULL DEFAULT 2.5,
    interval_days REAL NOT NULL DEFAULT 0.0,
    repetitions INTEGER NOT NULL DEFAULT 0,
    lapses INTEGER NOT NULL DEFAULT 0,
    next_review_at TEXT,
    last_reviewed_at TEXT,
    first_learned_date TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cards_sublist ON cards(sublist);
CREATE INDEX IF NOT EXISTS idx_cards_status ON cards(status);
CREATE INDEX IF NOT EXISTS idx_cards_next_review ON cards(next_review_at);
CREATE INDEX IF NOT EXISTS idx_cards_first_learned ON cards(first_learned_date);

CREATE TABLE IF NOT EXISTS review_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL,
    rating INTEGER NOT NULL,
    was_new INTEGER NOT NULL DEFAULT 0,
    interval_before REAL NOT NULL DEFAULT 0.0,
    interval_after REAL NOT NULL DEFAULT 0.0,
    reviewed_at TEXT NOT NULL,
    review_date TEXT NOT NULL,
    FOREIGN KEY(card_id) REFERENCES cards(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_review_logs_date ON review_logs(review_date);
CREATE INDEX IF NOT EXISTS idx_review_logs_card ON review_logs(card_id);

CREATE TABLE IF NOT EXISTS quiz_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    word_ids TEXT NOT NULL DEFAULT '[]',
    words TEXT NOT NULL DEFAULT '[]',
    mode TEXT NOT NULL DEFAULT 'fallback',
    questions_json TEXT NOT NULL,
    answers_json TEXT DEFAULT '{}',
    score INTEGER DEFAULT 0,
    total INTEGER DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roadmap_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phase_num INTEGER NOT NULL,
    phase_title TEXT NOT NULL,
    phase_dates TEXT NOT NULL,
    phase_band_target TEXT NOT NULL,
    month_label TEXT NOT NULL,
    week_label TEXT NOT NULL,
    ielts_task TEXT NOT NULL,
    supporting_context TEXT DEFAULT '',
    is_completed INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS band_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recorded_date TEXT NOT NULL,
    listening REAL NOT NULL,
    reading REAL NOT NULL,
    writing REAL NOT NULL,
    speaking REAL NOT NULL,
    overall REAL NOT NULL,
    note TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS calendar_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    day_of_week INTEGER NOT NULL UNIQUE,
    day_label TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    skill_tags TEXT DEFAULT '[]',
    calendar_event_id TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS keyword_conversions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_test TEXT NOT NULL,
    question_keyword TEXT NOT NULL,
    passage_paraphrase TEXT NOT NULL,
    note TEXT DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    category TEXT NOT NULL,
    sub_category TEXT DEFAULT '',
    description TEXT DEFAULT '',
    extra_links TEXT DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'todo',
    is_favorite INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_resources_cat ON resources(category);
CREATE INDEX IF NOT EXISTS idx_resources_subcat ON resources(sub_category);
CREATE INDEX IF NOT EXISTS idx_resources_url ON resources(url);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

DEFAULT_SETTINGS = {
    "daily_new_goal": "3",
    "reminder_times": json.dumps(["19:30", "21:30", "13:30"]),
    "notifications_enabled": "true",
    "sound_enabled": "true",
    "exam_date": "2027-08-25",
    "gemini_model": "gemini-4-hydrogen",
    "gemini_api_key": "",
    "gsheets_spreadsheet_id": "",
    "user_name": "Nhân Trần",
    "target_overall": "7.0",
    "target_listening": "7.5",
    "target_reading": "7.5",
    "target_writing": "6.5",
    "target_speaking": "6.5",
}


def init_db() -> None:
    """Initialize SQLite tables and default settings."""
    with db_session() as conn:
        conn.executescript(SCHEMA_SQL)
        for key, value in DEFAULT_SETTINGS.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, value),
            )
