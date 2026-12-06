"""Export sanitized static seed data (data/seed.json) from data/awl.db."""
from __future__ import annotations

import json
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from backend.database import DATA_DIR, db_session, init_db  # noqa: E402


def main() -> None:
    init_db()
    with db_session() as conn:
        cards_rows = conn.execute(
            """
            SELECT id, headword, ipa, pos, sublist, meaning_vi, definition_en,
                   related_forms, example_en, example_vi, tags, source
            FROM cards
            WHERE source = 'awl_csv'
            ORDER BY sublist ASC, id ASC
            """
        ).fetchall()
        cards = []
        for r in cards_rows:
            d = dict(r)
            try:
                d["related_forms"] = json.loads(d.get("related_forms") or "[]")
            except Exception:
                d["related_forms"] = []
            d.update({
                "notes": "",
                "status": "new",
                "ease_factor": 2.5,
                "interval_days": 0.0,
                "repetitions": 0,
                "lapses": 0,
                "next_review_at": None,
                "last_reviewed_at": None,
                "first_learned_date": None,
            })
            cards.append(d)

        milestones = []
        for r in conn.execute(
            """
            SELECT id, phase_num, phase_title, phase_dates, phase_band_target,
                   month_label, week_label, ielts_task, supporting_context, sort_order
            FROM roadmap_milestones
            ORDER BY sort_order ASC
            """
        ).fetchall():
            d = dict(r)
            d["is_completed"] = 0
            milestones.append(d)

        band_scores = [
            {
                "id": 1,
                "recorded_date": "2026-11-25",
                "listening": 4.5,
                "reading": 4.5,
                "writing": 4.0,
                "speaking": 4.5,
                "overall": 4.5,
                "note": "Mốc khởi đầu Giai đoạn 1 (theo Lộ trình 11 tháng)",
            }
        ]

        calendar_blocks = []
        for r in conn.execute(
            """
            SELECT id, day_of_week, day_label, start_time, end_time,
                   title, description, skill_tags
            FROM calendar_blocks
            ORDER BY day_of_week ASC
            """
        ).fetchall():
            d = dict(r)
            try:
                d["skill_tags"] = json.loads(d.get("skill_tags") or "[]")
            except Exception:
                d["skill_tags"] = []
            calendar_blocks.append(d)

        keyword_conversions = [
            dict(r)
            for r in conn.execute(
                "SELECT id, source_test, question_keyword, passage_paraphrase, note, created_at FROM keyword_conversions ORDER BY id ASC"
            ).fetchall()
        ]

        resources = []
        for r in conn.execute(
            """
            SELECT id, title, url, category, sub_category, description,
                   extra_links, status, is_favorite, created_at
            FROM resources
            ORDER BY id ASC
            """
        ).fetchall():
            d = dict(r)
            try:
                d["extra_links"] = json.loads(d.get("extra_links") or "[]")
            except Exception:
                d["extra_links"] = []
            resources.append(d)

        settings = {
            "daily_new_goal": 3,
            "reminder_times": ["19:30", "21:30", "13:30"],
            "notifications_enabled": True,
            "sound_enabled": True,
            "exam_date": "2027-08-25",
            "gemini_model": "gemini-4-hydrogen",
            "gemini_api_key": "",
            "gsheets_spreadsheet_id": "",
            "user_name": "Nhân Trần",
            "target_overall": 7.0,
            "target_listening": 7.5,
            "target_reading": 7.5,
            "target_writing": 6.5,
            "target_speaking": 6.5,
        }

    seed_payload = {
        "cards": cards,
        "roadmap_milestones": milestones,
        "band_scores": band_scores,
        "calendar_blocks": calendar_blocks,
        "keyword_conversions": keyword_conversions,
        "resources": resources,
        "settings": settings,
    }

    out_path = DATA_DIR / "seed.json"
    out_path.write_text(json.dumps(seed_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Exported {out_path} ({out_path.stat().st_size // 1024} KB): "
        f"cards={len(cards)}, milestones={len(milestones)}, "
        f"calendar_blocks={len(calendar_blocks)}, resources={len(resources)}"
    )


if __name__ == "__main__":
    main()
