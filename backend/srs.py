"""SM-2 Spaced Repetition System engine with interval preview and Vietnam timezone."""
from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from backend.database import TZ, now_vn, today_vn_str


def format_interval_vi(days: float, is_minutes: bool = False, minutes: int = 10) -> str:
    """Format an interval into clean Vietnamese label for flashcard rating buttons."""
    if is_minutes:
        return f"{minutes} phút"
    if days < 1:
        hours = max(1, round(days * 24))
        return f"{hours} giờ"
    rounded = round(days)
    if rounded == 1:
        return "1 ngày"
    if rounded < 30:
        return f"{rounded} ngày"
    months = round(days / 30, 1)
    if months == int(months):
        return f"{int(months)} tháng"
    return f"{months} tháng"


def compute_sm2_transition(card: dict[str, Any], rating: int, now: datetime | None = None) -> dict[str, Any]:
    """Compute next SM-2 SRS state for a card given rating 1..4."""
    if now is None:
        now = now_vn()

    ef = float(card.get("ease_factor") or 2.5)
    interval = float(card.get("interval_days") or 0.0)
    reps = int(card.get("repetitions") or 0)
    lapses = int(card.get("lapses") or 0)
    status = str(card.get("status") or "new")
    was_new = status == "new"

    if rating == 1:  # Again
        new_reps = 0
        new_lapses = lapses + 1
        new_ef = max(1.3, round(ef - 0.2, 2))
        new_interval = 0.0
        next_review = now + timedelta(minutes=10)
        new_status = "learning"
        label = format_interval_vi(0, is_minutes=True, minutes=10)
    elif rating == 2:  # Hard
        if was_new or reps == 0:
            new_interval = 0.5  # 12 hours
            next_review = now + timedelta(hours=12)
        else:
            new_interval = max(1.0, round(interval * 1.2, 1))
            next_review = now + timedelta(days=new_interval)
        new_ef = max(1.3, round(ef - 0.15, 2))
        new_reps = max(1, reps)
        new_lapses = lapses
        new_status = "mastered" if new_interval >= 21 else "review"
        label = format_interval_vi(new_interval)
    elif rating == 3:  # Good
        if reps == 0:
            new_interval = 1.0
        elif reps == 1:
            new_interval = 6.0
        else:
            new_interval = max(1.0, round(interval * ef, 1))
        new_ef = ef
        new_reps = reps + 1
        new_lapses = lapses
        next_review = now + timedelta(days=new_interval)
        new_status = "mastered" if new_interval >= 21 else "review"
        label = format_interval_vi(new_interval)
    elif rating == 4:  # Easy
        if reps == 0:
            new_interval = 4.0
        elif reps == 1:
            new_interval = 8.0
        else:
            new_interval = max(1.0, round(interval * ef * 1.3, 1))
        new_ef = round(ef + 0.15, 2)
        new_reps = reps + 1
        new_lapses = lapses
        next_review = now + timedelta(days=new_interval)
        new_status = "mastered" if new_interval >= 21 else "review"
        label = format_interval_vi(new_interval)
    else:
        raise ValueError("Rating must be between 1 and 4")

    first_learned_date = card.get("first_learned_date")
    if was_new and not first_learned_date:
        first_learned_date = today_vn_str()

    return {
        "status": new_status,
        "ease_factor": new_ef,
        "interval_days": new_interval,
        "repetitions": new_reps,
        "lapses": new_lapses,
        "next_review_at": next_review.astimezone(TZ).isoformat(),
        "last_reviewed_at": now.astimezone(TZ).isoformat(),
        "first_learned_date": first_learned_date,
        "was_new": 1 if was_new else 0,
        "interval_before": interval,
        "interval_after": new_interval,
        "label": label,
    }


def preview_intervals(card: dict[str, Any]) -> dict[str, str]:
    """Return human-readable Vietnamese next-review preview for ratings 1..4."""
    now = now_vn()
    return {
        str(r): compute_sm2_transition(card, r, now=now)["label"]
        for r in (1, 2, 3, 4)
    }
