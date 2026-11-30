"""db.py - SQLite connection handling, schema creation and small query helpers."""

from __future__ import annotations

import sqlite3
from pathlib import Path

from flask import current_app, g

BASE_DIR = Path(__file__).resolve().parent.parent
SCHEMA_PATH = BASE_DIR / "database" / "schema.sql"
DEFAULT_DB_PATH = BASE_DIR / "database" / "taskflow.db"


def connect(path) -> sqlite3.Connection:
    conn = sqlite3.connect(path, detect_types=0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def get_db() -> sqlite3.Connection:
    """One connection per request, closed automatically at teardown."""
    if "db" not in g:
        g.db = connect(current_app.config["DATABASE"])
    return g.db


def close_db(_exc=None) -> None:
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    conn.commit()


def rows(cursor_or_list) -> list[dict]:
    return [dict(r) for r in cursor_or_list]


def query(sql: str, params=()) -> list[dict]:
    return rows(get_db().execute(sql, params).fetchall())


def query_one(sql: str, params=()) -> dict | None:
    row = get_db().execute(sql, params).fetchone()
    return dict(row) if row else None


def log_activity(action: str, entity: str, message: str) -> None:
    get_db().execute("INSERT INTO activity_log (action, entity, message) VALUES (?, ?, ?)",
                     (action, entity, message))


def init_app(app) -> None:
    """Create the database (and sample data) on first run."""
    from .seed import seed_if_empty

    app.teardown_appcontext(close_db)
    db_path = Path(app.config["DATABASE"])
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = connect(db_path)
    try:
        init_schema(conn)
        seed_if_empty(conn)
    finally:
        conn.close()
