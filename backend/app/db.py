from __future__ import annotations

import os
import sqlite3
from pathlib import Path

DB_PATH = Path(os.environ.get("FIREPLAN_DB_PATH", "fireplan.sqlite3"))


def connect():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def init_db():
    with connect() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS projects(project_id TEXT PRIMARY KEY,name TEXT NOT NULL,rule_config_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS layout_versions(layout_version_id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(project_id),version_label TEXT NOT NULL CHECK(version_label IN ('A','B')),layout_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS revision_diffs(diff_id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(project_id),layout_a_version_id TEXT NOT NULL REFERENCES layout_versions(layout_version_id),layout_b_version_id TEXT NOT NULL REFERENCES layout_versions(layout_version_id),diff_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS rule_findings(finding_id TEXT PRIMARY KEY,finding_key TEXT NOT NULL,project_id TEXT NOT NULL REFERENCES projects(project_id),layout_version_id TEXT NOT NULL REFERENCES layout_versions(layout_version_id),finding_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS proposals(proposal_id TEXT PRIMARY KEY,finding_id TEXT NOT NULL REFERENCES rule_findings(finding_id),proposal_json TEXT NOT NULL,iteration INTEGER,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS verifications(verification_id TEXT PRIMARY KEY,proposal_id TEXT NOT NULL REFERENCES proposals(proposal_id),verification_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS approvals(approval_id TEXT PRIMARY KEY,verification_id TEXT NOT NULL REFERENCES verifications(verification_id),decision TEXT NOT NULL CHECK(decision IN ('APPROVED','REJECTED')),reviewer_note TEXT NOT NULL DEFAULT '',decided_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
        """)
        proposal_columns = {
            row["name"] for row in db.execute("PRAGMA table_info(proposals)")
        }
        if "iteration" not in proposal_columns:
            db.execute("ALTER TABLE proposals ADD COLUMN iteration INTEGER")

        # Backfill attempts from older local databases, preserving the existing
        # deterministic creation/ID ordering used in reports.
        proposal_rows = db.execute(
            "SELECT proposal_id, finding_id, iteration FROM proposals "
            "ORDER BY created_at ASC, proposal_id ASC"
        ).fetchall()
        next_iteration_by_finding: dict[str, int] = {}
        for row in proposal_rows:
            finding_id = row["finding_id"]
            next_iteration = next_iteration_by_finding.get(finding_id, 0) + 1
            next_iteration_by_finding[finding_id] = next_iteration
            if row["iteration"] is None:
                db.execute(
                    "UPDATE proposals SET iteration = ? WHERE proposal_id = ?",
                    (next_iteration, row["proposal_id"]),
                )

