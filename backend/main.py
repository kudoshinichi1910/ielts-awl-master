"""FastAPI backend for AWL Mastery & IELTS 7.0 Command Center."""
from __future__ import annotations

import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from backend.ai_service import evaluate_ielts_sentence, generate_ielts_quiz, get_active_gemini_key
from backend.database import BASE_DIR, TZ, db_session, init_db, now_vn, today_vn_str
from backend.importers import (
    build_daily_tracker_csv,
    build_keywords_csv,
    build_vocab_csv,
    parse_chrome_bookmarks_file,
    sync_calendar_cli,
    sync_gsheets_cli,
)
from backend.models import (
    BandScoreCreateRequest,
    CreateWordRequest,
    EvaluateSentenceRequest,
    GenerateQuizRequest,
    GSheetsSyncRequest,
    KeywordCreateRequest,
    MilestoneToggleRequest,
    ResourceCreateRequest,
    ResourceUpdateRequest,
    ReviewRequest,
    SettingsUpdateRequest,
    SubmitQuizRequest,
    UpdateWordRequest,
)
from backend.srs import compute_sm2_transition, preview_intervals

FRONTEND_DIR = BASE_DIR / "frontend"

app = FastAPI(title="AWL Mastery — IELTS 7.0 Command Center", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def on_startup() -> None:
    init_db()


def _load_settings(conn) -> dict[str, str]:
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    return {r["key"]: r["value"] for r in rows}


def _serialize_card(row, include_preview: bool = False) -> dict[str, Any]:
    d = dict(row)
    try:
        d["related_forms"] = json.loads(d.get("related_forms") or "[]")
    except Exception:
        d["related_forms"] = []
    if include_preview:
        d["interval_previews"] = preview_intervals(d)
    return d


def _compute_streak(conn, daily_goal: int) -> tuple[int, int]:
    """Compute current streak and longest streak of meeting daily_new_goal (or reviewing)."""
    rows = conn.execute(
        """
        SELECT review_date,
               SUM(CASE WHEN was_new = 1 THEN 1 ELSE 0 END) AS new_cnt,
               COUNT(*) AS total_cnt
        FROM review_logs
        GROUP BY review_date
        ORDER BY review_date ASC
        """
    ).fetchall()
    qualified_dates = {
        r["review_date"] for r in rows if (r["new_cnt"] >= daily_goal or r["total_cnt"] >= daily_goal)
    }
    if not qualified_dates:
        return 0, 0

    today = now_vn().date()
    cur_streak = 0
    cursor = today if today.isoformat() in qualified_dates else (today - timedelta(days=1))
    while cursor.isoformat() in qualified_dates:
        cur_streak += 1
        cursor -= timedelta(days=1)

    sorted_days = sorted(datetime.strptime(d, "%Y-%m-%d").date() for d in qualified_dates)
    longest = 0
    run = 0
    prev = None
    for dt in sorted_days:
        if prev is not None and (dt - prev).days == 1:
            run += 1
        else:
            run = 1
        longest = max(longest, run)
        prev = dt
    return cur_streak, longest


def _get_today_stats(conn, settings: dict[str, str]) -> dict[str, Any]:
    today_str = today_vn_str()
    now_iso = now_vn().isoformat()
    goal = int(settings.get("daily_new_goal") or 3)

    learned_today_rows = conn.execute(
        """
        SELECT c.*
        FROM cards c
        WHERE c.first_learned_date = ?
        ORDER BY c.last_reviewed_at ASC
        """,
        (today_str,),
    ).fetchall()

    reviews_today = conn.execute(
        "SELECT COUNT(*) FROM review_logs WHERE review_date = ?",
        (today_str,),
    ).fetchone()[0]

    new_today_count = len(learned_today_rows)
    due_count = conn.execute(
        """
        SELECT COUNT(*) FROM cards
        WHERE status != 'new' AND next_review_at IS NOT NULL AND next_review_at <= ?
        """,
        (now_iso,),
    ).fetchone()[0]

    return {
        "date": today_str,
        "daily_new_goal": goal,
        "new_learned_today": new_today_count,
        "remaining_new_today": max(0, goal - new_today_count),
        "reviews_today": reviews_today,
        "due_count": due_count,
        "goal_completed": new_today_count >= goal,
        "words_today": [_serialize_card(r) for r in learned_today_rows],
    }


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "time": now_vn().isoformat()}


@app.get("/api/dashboard")
def get_dashboard() -> dict[str, Any]:
    with db_session() as conn:
        settings = _load_settings(conn)
        today_stats = _get_today_stats(conn, settings)
        goal = today_stats["daily_new_goal"]
        now = now_vn()
        now_iso = now.isoformat()
        next_24h_iso = (now + timedelta(hours=24)).isoformat()

        counts_rows = conn.execute(
            "SELECT status, COUNT(*) AS cnt FROM cards GROUP BY status"
        ).fetchall()
        status_counts = {r["status"]: r["cnt"] for r in counts_rows}
        total_cards = sum(status_counts.values())

        upcoming_24h = conn.execute(
            """
            SELECT COUNT(*) FROM cards
            WHERE status != 'new' AND next_review_at > ? AND next_review_at <= ?
            """,
            (now_iso, next_24h_iso),
        ).fetchone()[0]

        sublist_rows = conn.execute(
            """
            SELECT sublist,
                   COUNT(*) AS total,
                   SUM(CASE WHEN status IN ('learning', 'review', 'mastered') THEN 1 ELSE 0 END) AS learned,
                   SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) AS mastered
            FROM cards
            WHERE sublist BETWEEN 1 AND 10
            GROUP BY sublist
            ORDER BY sublist ASC
            """
        ).fetchall()

        cur_streak, longest_streak = _compute_streak(conn, goal)

        # Today's calendar block
        wd = now.weekday()
        cal_row = conn.execute(
            "SELECT * FROM calendar_blocks WHERE day_of_week = ?",
            (wd,),
        ).fetchone()
        today_block = None
        if cal_row:
            today_block = dict(cal_row)
            today_block["skill_tags"] = json.loads(today_block.get("skill_tags") or "[]")

        # 84-day (12 weeks) heatmap + 30-day activity series
        start_84 = (now.date() - timedelta(days=83)).isoformat()
        log_rows = conn.execute(
            """
            SELECT review_date,
                   SUM(CASE WHEN was_new = 1 THEN 1 ELSE 0 END) AS new_cnt,
                   SUM(CASE WHEN was_new = 0 THEN 1 ELSE 0 END) AS rev_cnt,
                   COUNT(*) AS total_cnt
            FROM review_logs
            WHERE review_date >= ?
            GROUP BY review_date
            """,
            (start_84,),
        ).fetchall()
        log_map = {r["review_date"]: dict(r) for r in log_rows}

        heatmap = []
        for offset in range(83, -1, -1):
            d_str = (now.date() - timedelta(days=offset)).isoformat()
            item = log_map.get(d_str, {"new_cnt": 0, "rev_cnt": 0, "total_cnt": 0})
            heatmap.append({
                "date": d_str,
                "new_count": item["new_cnt"],
                "review_count": item["rev_cnt"],
                "total": item["total_cnt"],
                "goal_met": item["new_cnt"] >= goal,
            })

        chart_30 = heatmap[-30:]

        # Exam countdown
        exam_date_str = settings.get("exam_date", "2027-08-25")
        try:
            exam_dt = datetime.strptime(exam_date_str, "%Y-%m-%d").date()
            days_until_exam = max(0, (exam_dt - now.date()).days)
        except Exception:
            days_until_exam = 260

        latest_band = conn.execute(
            "SELECT * FROM band_scores ORDER BY recorded_date DESC, id DESC LIMIT 1"
        ).fetchone()

        milestone_stats = conn.execute(
            "SELECT COUNT(*) AS total, SUM(is_completed) AS done FROM roadmap_milestones"
        ).fetchone()

        has_gemini = bool(get_active_gemini_key(settings))

        return {
            "today": today_stats,
            "total_cards": total_cards,
            "status_counts": {
                "new": status_counts.get("new", 0),
                "learning": status_counts.get("learning", 0),
                "review": status_counts.get("review", 0),
                "mastered": status_counts.get("mastered", 0),
            },
            "upcoming_24h": upcoming_24h,
            "streak": cur_streak,
            "longest_streak": longest_streak,
            "sublists": [dict(r) for r in sublist_rows],
            "today_block": today_block,
            "heatmap": heatmap,
            "chart_30": chart_30,
            "exam_date": exam_date_str,
            "days_until_exam": days_until_exam,
            "latest_band": dict(latest_band) if latest_band else None,
            "target_bands": {
                "overall": float(settings.get("target_overall") or 7.0),
                "listening": float(settings.get("target_listening") or 7.5),
                "reading": float(settings.get("target_reading") or 7.5),
                "writing": float(settings.get("target_writing") or 6.5),
                "speaking": float(settings.get("target_speaking") or 6.5),
            },
            "milestones_total": milestone_stats["total"] or 0,
            "milestones_done": milestone_stats["done"] or 0,
            "has_gemini_key": has_gemini,
            "user_name": settings.get("user_name", "Nhân Trần"),
        }


@app.get("/api/flashcards/queue")
def get_flashcard_queue(
    mode: str = Query(default="daily"),
    sublist: int = Query(default=1, ge=0, le=10),
    extra_new: int = Query(default=0, ge=0, le=20),
) -> dict[str, Any]:
    with db_session() as conn:
        settings = _load_settings(conn)
        today_stats = _get_today_stats(conn, settings)
        now_iso = now_vn().isoformat()

        due_rows = conn.execute(
            """
            SELECT * FROM cards
            WHERE status != 'new' AND next_review_at IS NOT NULL AND next_review_at <= ?
            ORDER BY next_review_at ASC
            """,
            (now_iso,),
        ).fetchall()

        queue_cards: list[dict[str, Any]] = []
        if mode == "review":
            queue_cards = [_serialize_card(r, include_preview=True) for r in due_rows]
        elif mode == "sublist":
            sub_rows = conn.execute(
                """
                SELECT * FROM cards
                WHERE sublist = ?
                ORDER BY
                    CASE WHEN status = 'learning' THEN 0
                         WHEN status = 'review' AND next_review_at <= ? THEN 1
                         WHEN status = 'new' THEN 2
                         ELSE 3 END,
                    id ASC
                LIMIT 30
                """,
                (sublist, now_iso),
            ).fetchall()
            queue_cards = [_serialize_card(r, include_preview=True) for r in sub_rows]
        else:
            # Daily mode: due reviews first + remaining daily new quota (plus optional extra_new)
            new_quota = today_stats["remaining_new_today"] + extra_new
            new_rows = []
            if new_quota > 0:
                new_rows = conn.execute(
                    """
                    SELECT * FROM cards
                    WHERE status = 'new'
                    ORDER BY CASE WHEN sublist = 0 THEN 99 ELSE sublist END ASC, id ASC
                    LIMIT ?
                    """,
                    (new_quota,),
                ).fetchall()
            queue_cards = (
                [_serialize_card(r, include_preview=True) for r in due_rows]
                + [_serialize_card(r, include_preview=True) for r in new_rows]
            )

        return {
            "mode": mode,
            "today": today_stats,
            "due_count": len(due_rows),
            "queue": queue_cards,
        }


@app.post("/api/flashcards/{card_id}/review")
def review_flashcard(card_id: int, req: ReviewRequest) -> dict[str, Any]:
    with db_session() as conn:
        settings = _load_settings(conn)
        row = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Không tìm thấy thẻ từ vựng")

        before_stats = _get_today_stats(conn, settings)
        card = dict(row)
        now = now_vn()
        transition = compute_sm2_transition(card, req.rating, now=now)

        conn.execute(
            """
            UPDATE cards SET
                status = ?,
                ease_factor = ?,
                interval_days = ?,
                repetitions = ?,
                lapses = ?,
                next_review_at = ?,
                last_reviewed_at = ?,
                first_learned_date = ?
            WHERE id = ?
            """,
            (
                transition["status"],
                transition["ease_factor"],
                transition["interval_days"],
                transition["repetitions"],
                transition["lapses"],
                transition["next_review_at"],
                transition["last_reviewed_at"],
                transition["first_learned_date"],
                card_id,
            ),
        )

        conn.execute(
            """
            INSERT INTO review_logs (
                card_id, rating, was_new, interval_before, interval_after, reviewed_at, review_date
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                card_id,
                req.rating,
                transition["was_new"],
                transition["interval_before"],
                transition["interval_after"],
                transition["last_reviewed_at"],
                today_vn_str(),
            ),
        )

        updated_row = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
        after_stats = _get_today_stats(conn, settings)
        just_completed_goal = (
            not before_stats["goal_completed"] and after_stats["goal_completed"]
        )

        return {
            "card": _serialize_card(updated_row, include_preview=True),
            "next_review_label": transition["label"],
            "today": after_stats,
            "just_completed_daily_goal": just_completed_goal,
        }


@app.get("/api/words")
def list_words(
    search: str = "",
    sublist: str = "",
    status: str = "",
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=50, ge=1, le=200),
) -> dict[str, Any]:
    with db_session() as conn:
        clauses = []
        params: list[Any] = []
        if search.strip():
            like = f"%{search.strip()}%"
            clauses.append("(headword LIKE ? OR meaning_vi LIKE ? OR definition_en LIKE ? OR related_forms LIKE ?)")
            params.extend([like, like, like, like])
        if sublist.strip() != "":
            clauses.append("sublist = ?")
            params.append(int(sublist))
        if status.strip():
            clauses.append("status = ?")
            params.append(status.strip())

        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        total = conn.execute(f"SELECT COUNT(*) FROM cards {where_sql}", params).fetchone()[0]
        offset = (page - 1) * limit
        rows = conn.execute(
            f"""
            SELECT * FROM cards {where_sql}
            ORDER BY CASE WHEN sublist = 0 THEN 99 ELSE sublist END ASC, headword ASC
            LIMIT ? OFFSET ?
            """,
            params + [limit, offset],
        ).fetchall()

        return {
            "total": total,
            "page": page,
            "limit": limit,
            "items": [_serialize_card(r) for r in rows],
        }


@app.post("/api/words")
def create_word(req: CreateWordRequest) -> dict[str, Any]:
    hw = req.headword.strip()
    with db_session() as conn:
        existing = conn.execute("SELECT id FROM cards WHERE LOWER(headword) = LOWER(?)", (hw,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail=f"Từ '{hw}' đã tồn tại trong kho từ vựng.")
        now_iso = now_vn().isoformat()
        cur = conn.execute(
            """
            INSERT INTO cards (
                headword, ipa, pos, sublist, meaning_vi, definition_en,
                related_forms, example_en, example_vi, notes, tags, source,
                status, ease_factor, interval_days, repetitions, lapses, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Custom', 'custom', 'new', 2.5, 0.0, 0, 0, ?)
            """,
            (
                hw,
                req.ipa.strip(),
                req.pos.strip(),
                req.sublist,
                req.meaning_vi.strip(),
                req.definition_en.strip(),
                json.dumps(req.related_forms, ensure_ascii=False),
                req.example_en.strip(),
                req.example_vi.strip(),
                req.notes.strip(),
                now_iso,
            ),
        )
        row = conn.execute("SELECT * FROM cards WHERE id = ?", (cur.lastrowid,)).fetchone()
        return _serialize_card(row, include_preview=True)


@app.patch("/api/words/{card_id}")
def update_word(card_id: int, req: UpdateWordRequest) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Không tìm thấy từ")
        updates = {}
        for field in ("notes", "meaning_vi", "definition_en", "example_en", "example_vi", "ipa", "pos"):
            val = getattr(req, field)
            if val is not None:
                updates[field] = val
        if updates:
            set_clause = ", ".join(f"{k} = ?" for k in updates)
            conn.execute(f"UPDATE cards SET {set_clause} WHERE id = ?", list(updates.values()) + [card_id])
        updated = conn.execute("SELECT * FROM cards WHERE id = ?", (card_id,)).fetchone()
        return _serialize_card(updated, include_preview=True)


@app.delete("/api/words/{card_id}")
def delete_word(card_id: int) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT source FROM cards WHERE id = ?", (card_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Không tìm thấy từ")
        if row["source"] != "custom":
            raise HTTPException(status_code=400, detail="Chỉ có thể xóa từ vựng do bạn tự thêm")
        conn.execute("DELETE FROM cards WHERE id = ?", (card_id,))
        return {"deleted": True, "id": card_id}


# --- AI Practice Lab ---

@app.post("/api/ai/generate-quiz")
def api_generate_quiz(req: GenerateQuizRequest) -> dict[str, Any]:
    with db_session() as conn:
        settings = _load_settings(conn)
        today_str = today_vn_str()
        if req.card_ids:
            placeholders = ",".join("?" for _ in req.card_ids)
            rows = conn.execute(
                f"SELECT * FROM cards WHERE id IN ({placeholders})",
                req.card_ids,
            ).fetchall()
        else:
            # Default: today's learned words, else most recently reviewed, else first 3 AWL Sublist 1 words
            rows = conn.execute(
                "SELECT * FROM cards WHERE first_learned_date = ? ORDER BY last_reviewed_at DESC LIMIT 5",
                (today_str,),
            ).fetchall()
            if not rows:
                rows = conn.execute(
                    "SELECT * FROM cards WHERE status != 'new' ORDER BY last_reviewed_at DESC LIMIT 3"
                ).fetchall()
            if not rows:
                rows = conn.execute(
                    "SELECT * FROM cards WHERE sublist = 1 ORDER BY id ASC LIMIT 3"
                ).fetchall()

        target_cards = [_serialize_card(r) for r in rows]
        pool_rows = conn.execute(
            "SELECT * FROM cards ORDER BY RANDOM() LIMIT 30"
        ).fetchall()
        distractor_pool = [_serialize_card(r) for r in pool_rows]

        payload, mode, warning = generate_ielts_quiz(
            target_cards=target_cards,
            distractor_pool=distractor_pool,
            settings=settings,
            difficulty=req.difficulty,
        )

        questions = payload.get("questions", [])
        mcq_total = sum(1 for q in questions if q.get("type") != "writing_prompt")
        word_ids = [c["id"] for c in target_cards]
        words = [c["headword"] for c in target_cards]
        now_iso = now_vn().isoformat()

        cur = conn.execute(
            """
            INSERT INTO quiz_sessions (word_ids, words, mode, questions_json, total, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                json.dumps(word_ids),
                json.dumps(words, ensure_ascii=False),
                mode,
                json.dumps(payload, ensure_ascii=False),
                mcq_total,
                now_iso,
            ),
        )
        return {
            "quiz_id": cur.lastrowid,
            "mode": mode,
            "warning": warning,
            "words": words,
            "word_ids": word_ids,
            "title": payload.get("title", "Bài luyện tập AI"),
            "questions": questions,
            "mcq_total": mcq_total,
        }


@app.post("/api/ai/submit-quiz/{quiz_id}")
def api_submit_quiz(quiz_id: int, req: SubmitQuizRequest) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM quiz_sessions WHERE id = ?", (quiz_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Không tìm thấy phiên quiz")
        payload = json.loads(row["questions_json"])
        questions = payload.get("questions", [])

        score = 0
        mcq_total = 0
        results = []
        weak_words = set()
        for q in questions:
            qid = q["id"]
            user_ans = req.answers.get(qid, "")
            if q["type"] != "writing_prompt":
                mcq_total += 1
                is_correct = user_ans.strip() == (q.get("correct_answer") or "").strip()
                if is_correct:
                    score += 1
                else:
                    weak_words.add(q.get("target_word", ""))
                results.append({
                    "id": qid,
                    "is_correct": is_correct,
                    "user_answer": user_ans,
                    "correct_answer": q.get("correct_answer", ""),
                    "explanation_vi": q.get("explanation_vi", ""),
                    "ielts_tip": q.get("ielts_tip", ""),
                    "target_word": q.get("target_word", ""),
                })

        conn.execute(
            "UPDATE quiz_sessions SET answers_json = ?, score = ?, total = ? WHERE id = ?",
            (json.dumps(req.answers, ensure_ascii=False), score, mcq_total, quiz_id),
        )

        # Schedule weak cards for sooner review if requested
        if req.weak_card_ids:
            soon = (now_vn() + timedelta(minutes=15)).isoformat()
            placeholders = ",".join("?" for _ in req.weak_card_ids)
            conn.execute(
                f"UPDATE cards SET next_review_at = ? WHERE id IN ({placeholders}) AND status != 'new'",
                [soon] + req.weak_card_ids,
            )

        return {
            "quiz_id": quiz_id,
            "score": score,
            "total": mcq_total,
            "weak_words": sorted(w for w in weak_words if w),
            "results": results,
        }


@app.post("/api/ai/evaluate-sentence")
def api_evaluate_sentence(req: EvaluateSentenceRequest) -> dict[str, Any]:
    with db_session() as conn:
        settings = _load_settings(conn)
    evaluation, mode, warning = evaluate_ielts_sentence(
        words=req.words,
        prompt_text=req.prompt,
        sentence=req.sentence,
        settings=settings,
    )
    return {
        "mode": mode,
        "warning": warning,
        "evaluation": evaluation,
    }


@app.get("/api/ai/history")
def api_quiz_history() -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT id, words, mode, score, total, created_at, questions_json FROM quiz_sessions ORDER BY id DESC LIMIT 20"
        ).fetchall()
        items = []
        for r in rows:
            q_payload = json.loads(r["questions_json"])
            items.append({
                "id": r["id"],
                "title": q_payload.get("title", "Bài luyện tập"),
                "words": json.loads(r["words"]),
                "mode": r["mode"],
                "score": r["score"],
                "total": r["total"],
                "created_at": r["created_at"],
            })
        return {"items": items}


# --- Notifications & Tracker ---

@app.get("/api/notifications/due")
def get_notifications_due() -> dict[str, Any]:
    with db_session() as conn:
        settings = _load_settings(conn)
        today_stats = _get_today_stats(conn, settings)
        now = now_vn()
        now_iso = now.isoformat()

        overdue_cards = conn.execute(
            """
            SELECT id, headword, ipa, meaning_vi, next_review_at
            FROM cards
            WHERE status != 'new' AND next_review_at IS NOT NULL AND next_review_at <= ?
            ORDER BY next_review_at ASC
            LIMIT 10
            """,
            (now_iso,),
        ).fetchall()

        wd = now.weekday()
        block_row = conn.execute(
            "SELECT * FROM calendar_blocks WHERE day_of_week = ?",
            (wd,),
        ).fetchone()
        upcoming_block = None
        minutes_to_block = None
        if block_row:
            upcoming_block = dict(block_row)
            hh, mm = map(int, upcoming_block["start_time"].split(":"))
            block_start = now.replace(hour=hh, minute=mm, second=0, microsecond=0)
            minutes_to_block = round((block_start - now).total_seconds() / 60)

        alerts = []
        if today_stats["due_count"] > 0:
            alerts.append({
                "id": "srs_due",
                "type": "warning",
                "title": f"{today_stats['due_count']} thẻ đến hạn ôn Spaced Repetition",
                "body": "Ôn ngay để tối ưu trí nhớ dài hạn theo thuật toán SM-2.",
                "action_view": "flashcards",
            })
        if not today_stats["goal_completed"]:
            alerts.append({
                "id": "daily_goal",
                "type": "info",
                "title": f"Mục tiêu hôm nay: {today_stats['new_learned_today']}/{today_stats['daily_new_goal']} từ mới",
                "body": f"Còn {today_stats['remaining_new_today']} từ nữa để giữ vững streak AWL!",
                "action_view": "flashcards",
            })
        if upcoming_block and minutes_to_block is not None and -180 <= minutes_to_block <= 90:
            when_txt = (
                f"bắt đầu sau {minutes_to_block} phút"
                if minutes_to_block > 0
                else "đang trong khung giờ học!"
            )
            alerts.append({
                "id": "calendar_block",
                "type": "calendar",
                "title": f"Lịch Google Calendar: {upcoming_block['title']}",
                "body": f"Khung {upcoming_block['start_time']}–{upcoming_block['end_time']} ({when_txt}).",
                "action_view": "roadmap",
            })

        return {
            "due_count": today_stats["due_count"],
            "overdue_preview": [dict(r) for r in overdue_cards],
            "today": today_stats,
            "upcoming_block": upcoming_block,
            "minutes_to_block": minutes_to_block,
            "reminder_times": json.loads(settings.get("reminder_times") or '["19:30","21:30"]'),
            "notifications_enabled": settings.get("notifications_enabled", "true") == "true",
            "sound_enabled": settings.get("sound_enabled", "true") == "true",
            "alerts": alerts,
        }


@app.get("/api/tracker/history")
def get_tracker_history(date: str = "") -> dict[str, Any]:
    target_date = date.strip() or today_vn_str()
    with db_session() as conn:
        settings = _load_settings(conn)
        goal = int(settings.get("daily_new_goal") or 3)

        day_logs = conn.execute(
            """
            SELECT rl.*, c.headword, c.ipa, c.pos, c.meaning_vi, c.sublist
            FROM review_logs rl
            JOIN cards c ON c.id = rl.card_id
            WHERE rl.review_date = ?
            ORDER BY rl.reviewed_at DESC
            """,
            (target_date,),
        ).fetchall()

        learned_on_date = conn.execute(
            "SELECT * FROM cards WHERE first_learned_date = ? ORDER BY last_reviewed_at ASC",
            (target_date,),
        ).fetchall()

        total_reviews = conn.execute("SELECT COUNT(*) FROM review_logs").fetchone()[0]
        good_reviews = conn.execute("SELECT COUNT(*) FROM review_logs WHERE rating >= 3").fetchone()[0]
        retention = round((good_reviews / total_reviews) * 100, 1) if total_reviews else 100.0

        recent_days = conn.execute(
            """
            SELECT review_date,
                   SUM(CASE WHEN was_new = 1 THEN 1 ELSE 0 END) AS new_count,
                   SUM(CASE WHEN was_new = 0 THEN 1 ELSE 0 END) AS review_count,
                   COUNT(*) AS total_count
            FROM review_logs
            GROUP BY review_date
            ORDER BY review_date DESC
            LIMIT 30
            """
        ).fetchall()

        return {
            "selected_date": target_date,
            "daily_new_goal": goal,
            "learned_on_date": [_serialize_card(r) for r in learned_on_date],
            "logs_on_date": [dict(r) for r in day_logs],
            "retention_rate": retention,
            "total_reviews_all_time": total_reviews,
            "recent_days": [dict(r) for r in recent_days],
        }


# --- Roadmap, Band Scores, Calendar & Keyword Table ---

@app.get("/api/roadmap")
def get_roadmap() -> dict[str, Any]:
    with db_session() as conn:
        settings = _load_settings(conn)
        milestones = [dict(r) for r in conn.execute("SELECT * FROM roadmap_milestones ORDER BY sort_order ASC").fetchall()]
        bands = [dict(r) for r in conn.execute("SELECT * FROM band_scores ORDER BY recorded_date ASC, id ASC").fetchall()]
        cal_blocks = []
        for r in conn.execute("SELECT * FROM calendar_blocks ORDER BY day_of_week ASC").fetchall():
            item = dict(r)
            item["skill_tags"] = json.loads(item.get("skill_tags") or "[]")
            cal_blocks.append(item)

        goal = int(settings.get("daily_new_goal") or 3)
        remaining_new = conn.execute("SELECT COUNT(*) FROM cards WHERE status = 'new'").fetchone()[0]
        learned_total = conn.execute("SELECT COUNT(*) FROM cards WHERE status != 'new'").fetchone()[0]
        days_needed = (remaining_new + goal - 1) // goal if goal > 0 else 0
        finish_date = (now_vn().date() + timedelta(days=days_needed)).isoformat()

        return {
            "milestones": milestones,
            "band_scores": bands,
            "calendar_blocks": cal_blocks,
            "target_bands": {
                "overall": float(settings.get("target_overall") or 7.0),
                "listening": float(settings.get("target_listening") or 7.5),
                "reading": float(settings.get("target_reading") or 7.5),
                "writing": float(settings.get("target_writing") or 6.5),
                "speaking": float(settings.get("target_speaking") or 6.5),
            },
            "exam_date": settings.get("exam_date", "2027-08-25"),
            "awl_pacing": {
                "daily_goal": goal,
                "learned_total": learned_total,
                "remaining_new": remaining_new,
                "days_needed": days_needed,
                "projected_finish_date": finish_date,
            },
        }


@app.patch("/api/roadmap/milestones/{milestone_id}")
def toggle_milestone(milestone_id: int, req: MilestoneToggleRequest) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT id FROM roadmap_milestones WHERE id = ?", (milestone_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Không tìm thấy cột mốc")
        conn.execute(
            "UPDATE roadmap_milestones SET is_completed = ? WHERE id = ?",
            (1 if req.is_completed else 0, milestone_id),
        )
        updated = conn.execute("SELECT * FROM roadmap_milestones WHERE id = ?", (milestone_id,)).fetchone()
        return dict(updated)


@app.post("/api/roadmap/band-scores")
def add_band_score(req: BandScoreCreateRequest) -> dict[str, Any]:
    raw_avg = (req.listening + req.reading + req.writing + req.speaking) / 4.0
    # Official IELTS rounding to nearest 0.5
    overall = round(raw_avg * 2) / 2.0
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO band_scores (recorded_date, listening, reading, writing, speaking, overall, note)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (req.recorded_date, req.listening, req.reading, req.writing, req.speaking, overall, req.note.strip()),
        )
        row = conn.execute("SELECT * FROM band_scores WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(row)


@app.get("/api/keywords")
def list_keywords() -> dict[str, Any]:
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM keyword_conversions ORDER BY id DESC").fetchall()
        return {"items": [dict(r) for r in rows]}


@app.post("/api/keywords")
def create_keyword(req: KeywordCreateRequest) -> dict[str, Any]:
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO keyword_conversions (source_test, question_keyword, passage_paraphrase, note, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (req.source_test.strip(), req.question_keyword.strip(), req.passage_paraphrase.strip(), req.note.strip(), now_vn().isoformat()),
        )
        row = conn.execute("SELECT * FROM keyword_conversions WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(row)


@app.delete("/api/keywords/{kw_id}")
def delete_keyword(kw_id: int) -> dict[str, Any]:
    with db_session() as conn:
        conn.execute("DELETE FROM keyword_conversions WHERE id = ?", (kw_id,))
        return {"deleted": True, "id": kw_id}


# --- IELTS Resource Hub & Chrome Bookmark Importer ---

@app.get("/api/resources")
def list_resources(
    category: str = "",
    sub_category: str = "",
    search: str = "",
    status: str = "",
    favorite: str = "",
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=40, ge=1, le=200),
) -> dict[str, Any]:
    with db_session() as conn:
        clauses = []
        params: list[Any] = []
        if category.strip():
            clauses.append("category = ?")
            params.append(category.strip())
        if sub_category.strip():
            clauses.append("sub_category = ?")
            params.append(sub_category.strip())
        if status.strip():
            clauses.append("status = ?")
            params.append(status.strip())
        if favorite == "true":
            clauses.append("is_favorite = 1")
        if search.strip():
            like = f"%{search.strip()}%"
            clauses.append("(title LIKE ? OR description LIKE ? OR sub_category LIKE ? OR url LIKE ?)")
            params.extend([like, like, like, like])

        where_sql = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        total = conn.execute(f"SELECT COUNT(*) FROM resources {where_sql}", params).fetchone()[0]
        offset = (page - 1) * limit
        rows = conn.execute(
            f"""
            SELECT * FROM resources {where_sql}
            ORDER BY is_favorite DESC, id ASC
            LIMIT ? OFFSET ?
            """,
            params + [limit, offset],
        ).fetchall()

        items = []
        for r in rows:
            d = dict(r)
            try:
                d["extra_links"] = json.loads(d.get("extra_links") or "[]")
            except Exception:
                d["extra_links"] = []
            items.append(d)

        cat_counts = {
            r["category"]: r["cnt"]
            for r in conn.execute("SELECT category, COUNT(*) AS cnt FROM resources GROUP BY category").fetchall()
        }
        subcats_sql = "SELECT DISTINCT sub_category FROM resources" + (" WHERE category = ?" if category.strip() else "") + " ORDER BY sub_category ASC"
        subcats = [
            r["sub_category"]
            for r in conn.execute(subcats_sql, [category.strip()] if category.strip() else []).fetchall()
            if r["sub_category"]
        ]

        return {
            "total": total,
            "page": page,
            "limit": limit,
            "category_counts": cat_counts,
            "sub_categories": subcats,
            "items": items,
        }


@app.post("/api/resources")
def create_resource(req: ResourceCreateRequest) -> dict[str, Any]:
    with db_session() as conn:
        now_iso = now_vn().isoformat()
        cur = conn.execute(
            """
            INSERT INTO resources (title, url, category, sub_category, description, extra_links, status, is_favorite, created_at)
            VALUES (?, ?, ?, ?, ?, '[]', 'todo', 0, ?)
            """,
            (req.title.strip(), req.url.strip(), req.category.strip(), req.sub_category.strip(), req.description.strip(), now_iso),
        )
        row = conn.execute("SELECT * FROM resources WHERE id = ?", (cur.lastrowid,)).fetchone()
        d = dict(row)
        d["extra_links"] = []
        return d


@app.patch("/api/resources/{res_id}")
def update_resource(res_id: int, req: ResourceUpdateRequest) -> dict[str, Any]:
    with db_session() as conn:
        row = conn.execute("SELECT * FROM resources WHERE id = ?", (res_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Không tìm thấy tài liệu")
        if req.status is not None:
            conn.execute("UPDATE resources SET status = ? WHERE id = ?", (req.status, res_id))
        if req.is_favorite is not None:
            conn.execute("UPDATE resources SET is_favorite = ? WHERE id = ?", (1 if req.is_favorite else 0, res_id))
        updated = conn.execute("SELECT * FROM resources WHERE id = ?", (res_id,)).fetchone()
        d = dict(updated)
        d["extra_links"] = json.loads(d.get("extra_links") or "[]")
        return d


@app.delete("/api/resources/{res_id}")
def delete_resource(res_id: int) -> dict[str, Any]:
    with db_session() as conn:
        conn.execute("DELETE FROM resources WHERE id = ?", (res_id,))
        return {"deleted": True, "id": res_id}


@app.post("/api/resources/import-chrome-bookmarks")
async def import_chrome_bookmarks(
    file: UploadFile = File(...),
    english_only: bool = Form(default=True),
) -> dict[str, Any]:
    raw_bytes = await file.read()
    try:
        parsed = parse_chrome_bookmarks_file(raw_bytes, english_only=english_only)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Không thể đọc file bookmarks: {exc}") from exc

    now_iso = now_vn().isoformat()
    imported = 0
    skipped = 0
    with db_session() as conn:
        existing_urls = {r["url"] for r in conn.execute("SELECT url FROM resources").fetchall()}
        for bm in parsed:
            if bm["url"] in existing_urls:
                skipped += 1
                continue
            existing_urls.add(bm["url"])
            conn.execute(
                """
                INSERT INTO resources (
                    title, url, category, sub_category, description,
                    extra_links, status, is_favorite, created_at
                ) VALUES (?, ?, 'chrome_bookmark', ?, ?, '[]', 'todo', 1, ?)
                """,
                (
                    bm["title"][:200],
                    bm["url"],
                    bm["folder_leaf"] or "English",
                    f"Chrome Bookmark · Thư mục: {bm['folder_path']}",
                    now_iso,
                ),
            )
            imported += 1

    return {
        "imported": imported,
        "skipped": skipped,
        "total_parsed": len(parsed),
    }


# --- Settings, Exports & Google Integrations ---

@app.get("/api/settings")
def get_settings() -> dict[str, Any]:
    with db_session() as conn:
        s = _load_settings(conn)
    active_key = get_active_gemini_key(s)
    masked_key = (active_key[:6] + "..." + active_key[-4:]) if len(active_key) > 10 else ("***" if active_key else "")
    return {
        "daily_new_goal": int(s.get("daily_new_goal") or 3),
        "reminder_times": json.loads(s.get("reminder_times") or '["19:30","21:30","13:30"]'),
        "notifications_enabled": s.get("notifications_enabled", "true") == "true",
        "sound_enabled": s.get("sound_enabled", "true") == "true",
        "exam_date": s.get("exam_date", "2027-08-25"),
        "gemini_model": s.get("gemini_model", "gemini-4-hydrogen"),
        "has_gemini_key": bool(active_key),
        "gemini_key_masked": masked_key,
        "gsheets_spreadsheet_id": s.get("gsheets_spreadsheet_id", ""),
        "user_name": s.get("user_name", "Nhân Trần"),
    }


@app.put("/api/settings")
def update_settings(req: SettingsUpdateRequest) -> dict[str, Any]:
    with db_session() as conn:
        if req.daily_new_goal is not None:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('daily_new_goal', ?)", (str(req.daily_new_goal),))
        if req.reminder_times is not None:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('reminder_times', ?)", (json.dumps(req.reminder_times),))
        if req.notifications_enabled is not None:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('notifications_enabled', ?)", ("true" if req.notifications_enabled else "false",))
        if req.sound_enabled is not None:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('sound_enabled', ?)", ("true" if req.sound_enabled else "false",))
        if req.exam_date is not None:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('exam_date', ?)", (req.exam_date.strip(),))
        if req.gemini_model is not None:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('gemini_model', ?)", (req.gemini_model.strip(),))
        if req.gemini_api_key is not None and req.gemini_api_key.strip() != "__UNCHANGED__":
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('gemini_api_key', ?)", (req.gemini_api_key.strip(),))
        if req.gsheets_spreadsheet_id is not None:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('gsheets_spreadsheet_id', ?)", (req.gsheets_spreadsheet_id.strip(),))
        if req.user_name is not None:
            conn.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('user_name', ?)", (req.user_name.strip(),))
    return get_settings()


@app.get("/api/export/vocab.csv")
def export_vocab_csv() -> Response:
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM cards ORDER BY sublist ASC, id ASC").fetchall()
        cards = [_serialize_card(r) for r in rows]
    csv_bytes = build_vocab_csv(cards)
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="awl_vocab_progress.csv"'},
    )


@app.get("/api/export/daily-tracker.csv")
def export_daily_tracker_csv() -> Response:
    with db_session() as conn:
        settings = _load_settings(conn)
        goal = int(settings.get("daily_new_goal") or 3)
        rows = conn.execute(
            """
            SELECT review_date,
                   SUM(CASE WHEN was_new = 1 THEN 1 ELSE 0 END) AS new_count,
                   SUM(CASE WHEN was_new = 0 THEN 1 ELSE 0 END) AS review_count
            FROM review_logs
            GROUP BY review_date
            ORDER BY review_date DESC
            """
        ).fetchall()
        data = []
        for r in rows:
            words = [
                w["headword"]
                for w in conn.execute(
                    "SELECT headword FROM cards WHERE first_learned_date = ?",
                    (r["review_date"],),
                ).fetchall()
            ]
            data.append({
                "date": r["review_date"],
                "new_count": r["new_count"],
                "review_count": r["review_count"],
                "goal": goal,
                "words": words,
            })
    csv_bytes = build_daily_tracker_csv(data)
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="awl_daily_tracker.csv"'},
    )


@app.get("/api/export/keywords.csv")
def export_keywords_csv() -> Response:
    with db_session() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM keyword_conversions ORDER BY id DESC").fetchall()]
    csv_bytes = build_keywords_csv(rows)
    return Response(
        content=csv_bytes,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="ielts_keyword_conversion_table.csv"'},
    )


@app.post("/api/integrations/calendar/sync")
def sync_calendar() -> dict[str, Any]:
    res = sync_calendar_cli()
    if res.get("ok") and res.get("blocks"):
        with db_session() as conn:
            for b in res["blocks"]:
                conn.execute(
                    """
                    INSERT INTO calendar_blocks (
                        day_of_week, day_label, start_time, end_time,
                        title, description, skill_tags, calendar_event_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(day_of_week) DO UPDATE SET
                        day_label=excluded.day_label,
                        start_time=excluded.start_time,
                        end_time=excluded.end_time,
                        title=excluded.title,
                        description=excluded.description,
                        skill_tags=excluded.skill_tags,
                        calendar_event_id=excluded.calendar_event_id
                    """,
                    (
                        b["day_of_week"], b["day_label"], b["start_time"], b["end_time"],
                        b["title"], b["description"], b["skill_tags"], b["calendar_event_id"],
                    ),
                )
        return {"ok": True, "message": f"Đã đồng bộ {res['count']} khung giờ học IELTS từ Google Calendar!"}
    return res


@app.post("/api/integrations/gsheets/sync")
def sync_gsheets(req: GSheetsSyncRequest) -> dict[str, Any]:
    with db_session() as conn:
        settings = _load_settings(conn)
        sid = (req.spreadsheet_id or settings.get("gsheets_spreadsheet_id") or "").strip()
        goal = int(settings.get("daily_new_goal") or 3)
        learned_rows = conn.execute(
            """
            SELECT headword, ipa, pos, sublist, meaning_vi, status, interval_days, first_learned_date, next_review_at
            FROM cards
            WHERE status != 'new'
            ORDER BY first_learned_date DESC, id ASC
            LIMIT 200
            """
        ).fetchall()

    summary_rows = [[
        "Headword", "IPA", "POS", "Sublist", "Meaning (VI)", "SRS Status", "Interval (Days)", "Learned Date", "Next Review"
    ]]
    for r in learned_rows:
        summary_rows.append([
            r["headword"], r["ipa"], r["pos"], str(r["sublist"]), r["meaning_vi"],
            r["status"], str(r["interval_days"]), r["first_learned_date"] or "", r["next_review_at"] or ""
        ])
    if len(summary_rows) == 1:
        summary_rows.append(["(Chưa có từ nào đã học — Mục tiêu mỗi ngày " + str(goal) + " từ)", "", "", "", "", "", "", today_vn_str(), ""])

    return sync_gsheets_cli(sid, summary_rows)


# --- Serve Frontend SPA ---

if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")


@app.get("/")
def serve_index() -> FileResponse:
    return FileResponse(str(FRONTEND_DIR / "index.html"))
