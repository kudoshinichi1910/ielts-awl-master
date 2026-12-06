"""Gemini 4 Hydrogen AI practice generator & IELTS examiner with smart built-in fallback."""
from __future__ import annotations

import json
import os
import random
import re
from typing import Any

from backend.models import GeneratedQuizPayload, SentenceEvaluationPayload


def get_active_gemini_key(settings: dict[str, str]) -> str:
    """Resolve Gemini API key from settings DB first, then environment variable."""
    db_key = (settings.get("gemini_api_key") or "").strip()
    if db_key:
        return db_key
    return (os.getenv("GEMINI_API_KEY") or "").strip()


def _extract_json_from_text(text: str) -> dict[str, Any]:
    text = text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    return json.loads(text)


def _call_gemini_structured(api_key: str, model: str, prompt: str, schema_cls: type) -> dict[str, Any]:
    """Call Gemini Interactions API (google-genai >= 3.5.0) with structured Pydantic schema."""
    from google import genai

    client = genai.Client(api_key=api_key)
    safe_model = model or "gemini-4-hydrogen"
    # Guard against legacy model names
    if any(dep in safe_model for dep in ("gemini-2.5", "gemini-2.0", "gemini-1.5")):
        safe_model = "gemini-4-hydrogen"

    if hasattr(client, "interactions"):
        interaction = client.interactions.create(
            model=safe_model,
            input=prompt,
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": schema_cls,
            },
            store=False,
        )
        return _extract_json_from_text(interaction.output_text)

    # Secondary safety path if SDK client differs
    resp = client.models.generate_content(
        model=safe_model,
        contents=prompt,
        config={
            "response_mime_type": "application/json",
            "response_schema": schema_cls,
        },
    )
    return _extract_json_from_text(resp.text)


def _blank_word_in_sentence(sentence: str, headword: str, related_forms: list[str]) -> tuple[str, str]:
    """Replace headword or one of its related forms in a sentence with _____."""
    candidates = sorted([headword] + list(related_forms), key=len, reverse=True)
    for form in candidates:
        if not form:
            continue
        pattern = re.compile(rf"\b({re.escape(form)})\b", re.IGNORECASE)
        match = pattern.search(sentence)
        if match:
            matched_token = match.group(1)
            blanked = pattern.sub("_____", sentence, count=1)
            return blanked, matched_token
    return f"{sentence} (Target word: _____)", headword


def build_fallback_quiz(
    target_cards: list[dict[str, Any]],
    distractor_pool: list[dict[str, Any]],
    difficulty: str = "band75",
) -> dict[str, Any]:
    """Generate a high-quality 6-question IELTS application quiz offline from AWL data."""
    if not target_cards:
        return {"title": "Bài tập ôn tập AWL", "questions": []}

    rng = random.Random(sum(c["id"] for c in target_cards) + (75 if difficulty == "band75" else 65))
    pool_words = [c["headword"] for c in distractor_pool if c["headword"] not in {t["headword"] for t in target_cards}]
    pool_defs = [
        (c["headword"], c.get("definition_en") or c.get("meaning_vi"))
        for c in distractor_pool
        if c["headword"] not in {t["headword"] for t in target_cards}
    ]

    questions: list[dict[str, Any]] = []
    q_idx = 1

    # 1-2: Context Cloze (up to 2)
    for card in target_cards[:2]:
        hw = card["headword"]
        rel = card.get("related_forms") or []
        ex = card.get("example_en") or f"Academic researchers often rely on {hw} when evaluating complex evidence."
        blanked, answer_form = _blank_word_in_sentence(ex, hw, rel)

        distractors = [w for w in pool_words if w != hw]
        rng.shuffle(distractors)
        opts = [answer_form] + distractors[:3]
        rng.shuffle(opts)

        questions.append({
            "id": f"q{q_idx}",
            "type": "context_cloze",
            "target_word": hw,
            "question": f"Hoàn thành câu học thuật sau với từ AWL phù hợp nhất:\n\"{blanked}\"",
            "options": opts,
            "correct_answer": answer_form,
            "explanation_vi": f"Đáp án đúng là '{answer_form}' (từ gốc: {hw} — {card.get('meaning_vi', '')}). Nghĩa câu: {card.get('example_vi', '')}",
            "ielts_tip": f"Trong IELTS Reading/Writing, hãy chú ý dạng từ ({card.get('pos', 'word')}) đi sau cấu trúc câu để chọn đúng biến thể.",
        })
        q_idx += 1

    # 3-4: Paraphrase Match (IELTS Keyword Conversion)
    for card in target_cards[:2]:
        hw = card["headword"]
        correct_def = card.get("definition_en") or card.get("meaning_vi")
        other_defs = [d for w, d in pool_defs if w != hw and d]
        rng.shuffle(other_defs)
        opts = [correct_def] + other_defs[:3]
        rng.shuffle(opts)

        questions.append({
            "id": f"q{q_idx}",
            "type": "paraphrase_match",
            "target_word": hw,
            "question": f"Từ học thuật '{hw}' ({card.get('pos', '')}) tương ứng với cách diễn đạt (paraphrase) nào trong IELTS Reading?",
            "options": opts,
            "correct_answer": correct_def,
            "explanation_vi": f"'{hw}' có nghĩa là '{card.get('meaning_vi', '')}' ({correct_def}).",
            "ielts_tip": "Ghi cặp paraphrase này vào Keyword Conversion Table để nhận diện nhanh câu hỏi True/False/Not Given.",
        })
        q_idx += 1

    # 5: Word Family Transformation
    wf_card = target_cards[-1]
    hw = wf_card["headword"]
    rel = [r for r in (wf_card.get("related_forms") or []) if r.lower() != hw.lower()]
    valid_rel = rel[0] if rel else hw
    fake_suffixes = [f"{hw}nessly", f"un{hw}ableize", f"{hw}mentic"]
    rng.shuffle(fake_suffixes)
    opts = [valid_rel] + fake_suffixes[:3]
    rng.shuffle(opts)

    questions.append({
        "id": f"q{q_idx}",
        "type": "word_family",
        "target_word": hw,
        "question": f"Đâu là biến thể có thật trong họ từ (Word Family) của '{hw}'?",
        "options": opts,
        "correct_answer": valid_rel,
        "explanation_vi": f"Các từ cùng họ hợp lệ của '{hw}' gồm: {', '.join(wf_card.get('related_forms') or [hw])}.",
        "ielts_tip": "Linh hoạt chuyển đổi Danh–Động–Tính–Trạng từ giúp tăng điểm Lexical Resource lên Band 7.0+ trong IELTS Writing.",
    })
    q_idx += 1

    # 6: IELTS Writing Task 2 / Speaking Production Prompt
    word_list_str = ", ".join(c["headword"] for c in target_cards)
    questions.append({
        "id": f"q{q_idx}",
        "type": "writing_prompt",
        "target_word": word_list_str,
        "question": (
            f"IELTS Writing Task 2 Mini-Challenge ({'Band 7.5+' if difficulty == 'band75' else 'Band 6.5'}): "
            f"Hãy viết 1–2 câu học thuật về chủ đề Giáo dục, Công nghệ hoặc Môi trường, "
            f"sử dụng ít nhất 2 trong các từ vừa học: [{word_list_str}]."
        ),
        "options": [],
        "correct_answer": f"Ví dụ tham khảo: Researchers should {target_cards[0]['headword']} reliable evidence before implementing new educational policies.",
        "explanation_vi": "Bài viết tự do giúp chuyển từ vựng từ bộ nhớ thụ động (nhận diện) sang chủ động (sản sinh ngôn ngữ).",
        "ielts_tip": "Áp dụng cấu trúc PEEL: đưa luận điểm rõ ràng, kết nối bằng 'Consequently / Moreover' và kiểm tra chia động từ.",
    })

    return {
        "title": f"Luyện tập ứng dụng IELTS: {word_list_str}",
        "questions": questions,
    }


def generate_ielts_quiz(
    target_cards: list[dict[str, Any]],
    distractor_pool: list[dict[str, Any]],
    settings: dict[str, str],
    difficulty: str = "band75",
) -> tuple[dict[str, Any], str, str | None]:
    """Generate IELTS quiz via Gemini 4 Hydrogen if configured, else Smart Fallback.
    Returns (payload_dict, mode, warning_message).
    """
    api_key = get_active_gemini_key(settings)
    if not api_key:
        return (
            build_fallback_quiz(target_cards, distractor_pool, difficulty),
            "fallback",
            "Đang dùng Smart Quiz Offline vì chưa cấu hình Gemini API Key. Bạn có thể thêm key trong Cài đặt để bật Gemini 4 AI.",
        )

    words_brief = []
    for c in target_cards:
        words_brief.append({
            "headword": c["headword"],
            "pos": c.get("pos", ""),
            "meaning_vi": c.get("meaning_vi", ""),
            "definition_en": c.get("definition_en", ""),
            "related_forms": (c.get("related_forms") or [])[:8],
            "example_en": c.get("example_en", ""),
        })

    target_band_label = "IELTS Band 7.5+" if difficulty == "band75" else "IELTS Band 6.5"
    prompt = f"""
You are a senior IELTS Academic Examiner & Curriculum Designer helping a Vietnamese university student aiming for IELTS 7.0+ (L 7.5, R 7.5, W 6.5, S 6.5).
Generate a cohesive, high-value 6-question IELTS application quiz for these recently learned Academic Word List (AWL) words:
{json.dumps(words_brief, ensure_ascii=False, indent=2)}

Requirements:
1. Create EXACTLY 6 questions:
   - q1, q2: type="context_cloze" — realistic {target_band_label} IELTS Reading/Writing sentence with a blank "_____" testing exact word form & collocation. 4 plausible academic options.
   - q3, q4: type="paraphrase_match" — IELTS Reading Keyword Conversion style (ask which academic phrase/paraphrase best matches the AWL word in context). 4 options.
   - q5: type="word_family" — realistic sentence with "_____" where all 4 options are from the same word family (or plausible derivatives) testing grammar accuracy (noun/verb/adj/adv).
   - q6: type="writing_prompt" — an engaging IELTS Writing Task 2 or Speaking Part 3 mini-prompt asking the student to write 1-2 academic sentences using at least 2 of the target words. Set options=[] and put a Band 7.5+ model sentence in correct_answer.
2. Make sure `correct_answer` for MCQ questions is IDENTICAL to one of the 4 strings in `options`.
3. Write `explanation_vi` and `ielts_tip` in crisp, natural Vietnamese tailored to IELTS exam strategy.
"""
    model = settings.get("gemini_model") or "gemini-4-hydrogen"
    try:
        data = _call_gemini_structured(api_key, model, prompt, GeneratedQuizPayload)
        return data, "gemini", None
    except Exception as exc:
        fallback = build_fallback_quiz(target_cards, distractor_pool, difficulty)
        return fallback, "fallback", f"Không thể gọi Gemini API ({exc}). Đã chuyển sang Smart Quiz Offline."


def evaluate_ielts_sentence(
    words: list[str],
    prompt_text: str,
    sentence: str,
    settings: dict[str, str],
) -> tuple[dict[str, Any], str, str | None]:
    """Evaluate student's IELTS sentence using Gemini 4 Hydrogen or smart heuristic fallback."""
    api_key = get_active_gemini_key(settings)
    if api_key:
        eval_prompt = f"""
You are an IELTS Writing Examiner (Band 9.0 mentor). Evaluate this Vietnamese student's sentence written to practice these target AWL words: {words}.
Task prompt: {prompt_text}
Student's sentence: "{sentence}"

Evaluate strictly and constructively:
- Score 1-10 and estimate IELTS Lexical/Grammar band ("5.5", "6.0", "6.5", "7.0", "7.5", "8.0").
- List which target words (or valid word family inflections) were used accurately.
- Give specific grammar & collocation feedback in Vietnamese.
- Provide one natural Band 7.5+ academic rewrite incorporating the target words.
"""
        model = settings.get("gemini_model") or "gemini-4-hydrogen"
        try:
            data = _call_gemini_structured(api_key, model, eval_prompt, SentenceEvaluationPayload)
            return data, "gemini", None
        except Exception as exc:
            warning = f"Lỗi kết nối Gemini API ({exc}), đang hiển thị đánh giá nhanh offline."
    else:
        warning = "Đang đánh giá nhanh offline (chưa cấu hình Gemini API Key trong Cài đặt)."

    # Smart heuristic fallback
    lowered = sentence.lower()
    used = [w for w in words if re.search(rf"\b{re.escape(w.lower()[:4])}\w*", lowered)]
    word_count = len(re.findall(r"\b\w+\b", sentence))
    has_cap_end = bool(sentence.strip() and sentence.strip()[0].isupper() and sentence.strip()[-1] in ".!?")

    score = 5
    if used:
        score += min(3, len(used) + 1)
    if word_count >= 12:
        score += 1
    if has_cap_end:
        score += 1
    score = min(9, score)
    band = "7.0" if score >= 8 else ("6.5" if score >= 7 else ("6.0" if score >= 5 else "5.5"))

    sample_w1 = words[0] if words else "significant"
    sample_w2 = words[1] if len(words) > 1 else "approach"
    rewrite = (
        f"Furthermore, adopting an evidence-based {sample_w2} enables policymakers to "
        f"{sample_w1} long-term societal outcomes more effectively."
    )

    return (
        {
            "score_out_of_10": score,
            "estimated_band": band,
            "used_words_correctly": used,
            "grammar_feedback_vi": (
                f"Câu có {word_count} từ"
                + (" và đúng chuẩn viết hoa/dấu câu." if has_cap_end else " — lưu ý viết hoa đầu câu và kết thúc bằng dấu chấm.")
                + (" Độ dài câu học thuật khá tốt." if word_count >= 12 else " Nên mở rộng thêm mệnh đề nguyên nhân/kết quả (because, thereby, which) để đạt cấu trúc câu phức Band 7.0.")
            ),
            "lexical_feedback_vi": (
                f"Bạn đã lồng ghép được {len(used)}/{len(words)} từ mục tiêu ({', '.join(used) if used else 'chưa có từ nào khớp'}). "
                "Hãy kết hợp thêm trạng từ học thuật như 'significantly', 'substantially' hoặc cụm động từ học thuật."
            ),
            "improved_band_7_5_sentence": rewrite,
            "encouragement_vi": "Tiếp tục duy trì thói quen đặt câu mỗi ngày sau khi học 3 từ AWL nhé!",
        },
        "fallback",
        warning,
    )
