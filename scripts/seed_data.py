"""Idempotent database seeder for AWL Mastery & IELTS 7.0 Command Center."""
from __future__ import annotations

import csv
import glob
import html
import json
import re
import sys
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from backend.database import DATA_DIR, db_session, init_db, now_vn  # noqa: E402

MD_LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)\)")
RAW_URL_RE = re.compile(r"(https?://[^\s\)\]\">]+)")


def strip_tags(s: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", s or "")).strip()


def extract_links(cell: str) -> list[tuple[str, str]]:
    """Extract (label, url) pairs from markdown links or bare URLs in a cell."""
    if not cell:
        return []
    found: list[tuple[str, str]] = []
    seen_urls: set[str] = set()
    for label, url in MD_LINK_RE.findall(cell):
        url_clean = url.strip().rstrip(".,;")
        if url_clean not in seen_urls:
            seen_urls.add(url_clean)
            found.append((label.strip(), url_clean))
    if not found:
        for url in RAW_URL_RE.findall(cell):
            url_clean = url.strip().rstrip(".,;")
            if url_clean not in seen_urls:
                seen_urls.add(url_clean)
                found.append(("Mở liên kết", url_clean))
    return found


def seed_awl_cards(conn) -> int:
    raw_dir = DATA_DIR / "raw_awl"
    files = sorted(glob.glob(str(raw_dir / "AWL_Sublist_*.csv")))
    now_iso = now_vn().isoformat()
    count = 0

    for fp in files:
        m_sub = re.search(r"Sublist_(\d+)", fp)
        sublist = int(m_sub.group(1)) if m_sub else 1
        with open(fp, encoding="utf-8-sig") as f:
            lines = [line for line in f if not line.startswith("#")]

        reader = csv.reader(lines)
        for row in reader:
            if len(row) < 2:
                continue
            front, back = row[0], row[1]
            tags = row[2].strip() if len(row) > 2 else f"AWL AWL_Sublist_{sublist:02d}"

            m_word = re.search(r"font-size:\s*30px[^>]*>([^<]+)<", front)
            m_ipa = re.search(r"font-size:\s*18px[^>]*>([^<&]+)", front)
            m_pos = re.search(r"<i>([^<]+)</i>", front)
            m_vi = re.search(r"font-size:\s*17px[^>]*>([^<]+)<", back)
            m_en = re.search(r"font-size:\s*14px[^>]*>\(([^)]+)\)<", back)
            m_rel = re.search(r"Từ liên quan.*?<span[^>]*>([^<]*)<", back, re.S)
            m_ex_en = re.search(r"font-size:\s*15px[^>]*>(.*?)</span>", back, re.S)
            m_ex_vi = re.search(r"font-style:\s*italic[^>]*>→?\s*(.*?)</span>", back, re.S)

            headword = html.unescape(m_word.group(1)).strip() if m_word else ""
            if not headword:
                continue
            ipa = html.unescape(m_ipa.group(1)).strip() if m_ipa else ""
            pos = html.unescape(m_pos.group(1)).strip() if m_pos else ""
            meaning_vi = html.unescape(m_vi.group(1)).strip() if m_vi else ""
            raw_def = html.unescape(m_en.group(1)).strip() if m_en else ""
            if "—" in raw_def:
                definition_en = raw_def.split("—", 1)[1].strip()
            elif "-" in raw_def:
                definition_en = raw_def.split("-", 1)[1].strip()
            else:
                definition_en = raw_def

            rel_raw = html.unescape(m_rel.group(1)).strip() if m_rel else ""
            if rel_raw.lower() in ("(không có)", "none", "-", ""):
                related_forms = []
            else:
                related_forms = [w.strip() for w in rel_raw.split(",") if w.strip()]

            example_en = strip_tags(m_ex_en.group(1)) if m_ex_en else ""
            example_vi = strip_tags(m_ex_vi.group(1)).lstrip("→ ").strip() if m_ex_vi else ""

            conn.execute(
                """
                INSERT OR IGNORE INTO cards (
                    headword, ipa, pos, sublist, meaning_vi, definition_en,
                    related_forms, example_en, example_vi, tags, source,
                    status, ease_factor, interval_days, repetitions, lapses, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awl_csv', 'new', 2.5, 0.0, 0, 0, ?)
                """,
                (
                    headword,
                    ipa,
                    pos,
                    sublist,
                    meaning_vi,
                    definition_en,
                    json.dumps(related_forms, ensure_ascii=False),
                    example_en,
                    example_vi,
                    tags,
                    now_iso,
                ),
            )
            count += 1
    return count


def seed_roadmap_and_bands(conn) -> int:
    existing = conn.execute("SELECT COUNT(*) FROM roadmap_milestones").fetchone()[0]
    if existing > 0:
        return existing

    roadmap_path = DATA_DIR / "sources" / "roadmap_ielts.md"
    text = roadmap_path.read_text(encoding="utf-8")

    # Seed Band Score initial baseline & target note
    if conn.execute("SELECT COUNT(*) FROM band_scores").fetchone()[0] == 0:
        conn.execute(
            """
            INSERT INTO band_scores (recorded_date, listening, reading, writing, speaking, overall, note)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            ("2026-11-25", 4.5, 4.5, 4.0, 4.5, 4.5, "Mốc khởi đầu Giai đoạn 1 (theo Lộ trình 11 tháng)"),
        )

    phases_meta = {
        1: ("Giai đoạn 1: Xây móng", "25/11/2026 – 31/01/2027 (10 tuần)", "Band 4.0–4.5 → 5.5"),
        2: ("Giai đoạn 2: Tăng tốc Thuật toán & Kỹ năng", "01/02/2027 – 31/05/2027 (16 tuần)", "Band 5.5 → 6.5"),
        3: ("Giai đoạn 3: Bứt phá Generative AI & Thi IELTS", "01/06/2027 – 31/08/2027 (12 tuần)", "Band 6.5 → 7.0+"),
        4: ("Giai đoạn 4: Tiếng Anh Học thuật & Apply Lab", "01/09/2027 – 31/10/2027 (8 tuần)", "arXiv Papers & Phỏng vấn Lab"),
    }

    rows_to_insert = []
    sort_order = 1

    # Week 1 milestone from Phần 2
    rows_to_insert.append((
        1,
        phases_meta[1][0],
        phases_meta[1][1],
        phases_meta[1][2],
        "Tháng 11/2026: Khởi động hệ thống",
        "Tuần 1 (25/11 – 30/11/2026)",
        "Thiết lập bộ thẻ AWL, thuộc 100 từ đầu tiên, hoàn thành 3 buổi Dictation & lập Keyword Conversion Table đầu tiên.",
        "Lập trình: Setup Python, Git/GitHub | KHTN: Vi tích phân 1, Toán rời rạc, CSLT AI",
        0,
        sort_order,
    ))
    sort_order += 1

    current_phase = 1
    current_month = ""
    current_week = ""
    week_context: list[str] = []
    week_ielts = ""

    def flush_week():
        nonlocal sort_order, current_week, week_ielts, week_context
        if current_week and week_ielts:
            p_title, p_dates, p_band = phases_meta[current_phase]
            rows_to_insert.append((
                current_phase,
                p_title,
                p_dates,
                p_band,
                current_month,
                current_week,
                week_ielts,
                " | ".join(week_context),
                0,
                sort_order,
            ))
            sort_order += 1
        current_week = ""
        week_ielts = ""
        week_context = []

    in_part3 = False
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if line.startswith("# **PHẦN 3:"):
            in_part3 = True
            continue
        if line.startswith("# **PHẦN 4:"):
            flush_week()
            break
        if not in_part3:
            continue

        if line.startswith("## **Giai đoạn 1"):
            flush_week()
            current_phase = 1
        elif line.startswith("## **Giai đoạn 2"):
            flush_week()
            current_phase = 2
        elif line.startswith("## **Giai đoạn 3"):
            flush_week()
            current_phase = 3
        elif line.startswith("## **Giai đoạn 4"):
            flush_week()
            current_phase = 4
        elif line.startswith("### **"):
            flush_week()
            current_month = line.lstrip("# ").replace("**", "").strip()
        elif line.startswith("- [ ] **"):
            flush_week()
            current_week = line.replace("- [ ] **", "").replace("**", "").rstrip(":").strip()
        elif line.startswith("* ") and current_week:
            clean = line[2:].replace("\\", "").strip()
            clean_no_stars = clean.replace("*", "")
            if any(k in clean_no_stars for k in ["IELTS:", "Tiếng Anh chuyên ngành & Hồ sơ Lab:", "Cột mốc Apply Lab:"]):
                if ":" in clean_no_stars:
                    week_ielts = clean_no_stars.split(":", 1)[1].strip()
                else:
                    week_ielts = clean_no_stars
            else:
                week_context.append(clean_no_stars)

    flush_week()

    conn.executemany(
        """
        INSERT INTO roadmap_milestones (
            phase_num, phase_title, phase_dates, phase_band_target,
            month_label, week_label, ielts_task, supporting_context,
            is_completed, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        rows_to_insert,
    )
    return len(rows_to_insert)


def seed_calendar_blocks(conn) -> int:
    cal_path = DATA_DIR / "sources" / "cal_events.json"
    evs = json.loads(cal_path.read_text(encoding="utf-8"))
    day_names = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ Nhật"]
    by_day = {}

    for e in evs:
        summary = e.get("summary", "")
        desc = e.get("description", "")
        text = f"{summary} {desc}".lower()
        if not any(k in text for k in ["ielts", "anki", "awl"]):
            continue
        st = e.get("start", {}).get("dateTime", "")
        en = e.get("end", {}).get("dateTime", "")
        if not st or not en:
            continue
        dt_st = datetime.fromisoformat(st)
        dt_en = datetime.fromisoformat(en)
        wd = dt_st.weekday()
        skills = []
        for tag, keys in [
            ("Reading", ["reading", "đọc", "paraphrase"]),
            ("Listening", ["listening", "dictation", "nghe"]),
            ("Writing", ["writing", "viết", "grammar"]),
            ("Speaking", ["speaking", "shadowing", "nói"]),
            ("AWL Vocab", ["awl", "anki", "vocab", "từ vựng"]),
            ("Mock Test", ["mock test", "cambridge", "giải đề"]),
        ]:
            if any(k in text for k in keys):
                skills.append(tag)
        by_day[wd] = (
            wd,
            day_names[wd],
            dt_st.strftime("%H:%M"),
            dt_en.strftime("%H:%M"),
            summary,
            desc,
            json.dumps(skills, ensure_ascii=False),
            e.get("id", ""),
        )

    for wd, row in by_day.items():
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
            row,
        )
    return len(by_day)


def seed_keyword_conversions(conn) -> int:
    if conn.execute("SELECT COUNT(*) FROM keyword_conversions").fetchone()[0] > 0:
        return 0
    now_iso = now_vn().isoformat()
    samples = [
        ("Cam 17 - Test 1 - P1", "financial support", "allocate funds / subsidise", "AWL Sublist 1-2: allocate, subsidy, finance"),
        ("Cam 17 - Test 2 - P2", "a significant decline", "a marked reduction / diminish substantially", "AWL: significant, diminish"),
        ("Cam 18 - Test 1 - P3", "determine the cause", "establish the underlying factors", "AWL: establish, factor"),
        ("Cam 18 - Test 3 - P1", "accessible to the public", "available for community consumption", "AWL: available, community, consume"),
        ("AWL Practice", "enforce strict regulations", "implement stringent legislation", "AWL: enforce, regulation, implement, legislate"),
    ]
    for src, qk, pp, note in samples:
        conn.execute(
            """
            INSERT INTO keyword_conversions (source_test, question_keyword, passage_paraphrase, note, created_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (src, qk, pp, note, now_iso),
        )
    return len(samples)


def seed_resources(conn) -> int:
    existing = conn.execute("SELECT COUNT(*) FROM resources").fetchone()[0]
    if existing > 0:
        return existing

    now_iso = now_vn().isoformat()
    items: list[tuple] = []
    seen_keys: set[tuple[str, str, str]] = set()

    def add_item(
        title: str,
        url: str,
        category: str,
        sub_category: str,
        description: str = "",
        extra_links: list[dict] | None = None,
        status: str = "todo",
        is_fav: int = 0,
    ):
        key = (category, title.strip(), url.strip())
        if not title.strip() or not url.strip() or key in seen_keys:
            return
        seen_keys.add(key)
        items.append((
            title.strip(),
            url.strip(),
            category,
            sub_category.strip(),
            description.strip(),
            json.dumps(extra_links or [], ensure_ascii=False),
            status,
            is_fav,
            now_iso,
        ))

    # 1. Google Drive personal IELTS files & spreadsheets
    drive_items = [
        (
            "Lộ trình Tổng thể 11 Tháng: AI Engineer, IELTS 7.0 & Apply Lab GenAI",
            "https://docs.google.com/document/d/1Ob2dyn4aJ3j2noMRVlR2TCcgw7i2KIWwBZlJ-nVMUIg/edit",
            "Kế hoạch & Mục tiêu",
            "Google Doc cá nhân — Mục tiêu IELTS 7.0+ (L 7.5, R 7.5, W 6.5, S 6.5) đến cuối T8/2027.",
            1,
        ),
        (
            "570 từ vựng Academic - IELTS Fighter bản chuẩn",
            "https://drive.google.com/file/d/1iPwSJFJxv1wKEOJMazS8mNXiyVqodNSz/view",
            "Từ vựng AWL",
            "PDF 570 từ vựng học thuật Academic Word List trên Google Drive của bạn.",
            1,
        ),
        (
            "Copy of Cẩm nang tự học 7.0 IELTS - IELTS Fighter biên soạn",
            "https://drive.google.com/file/d/1oyl3Fkl1o5Cu0hLfl03FB3PGC0ZTZtiA/view",
            "Cẩm nang 7.0",
            "Bản PDF Cẩm nang tự học 7.0 IELTS lưu trong Drive cá nhân.",
            1,
        ),
        (
            "BỘ TÀI LIỆU + VIDEO TỰ HỌC IELTS (Google Sheets)",
            "https://docs.google.com/spreadsheets/d/1RFfI4s6A-WIEjLsvRbgqMVZ4vOs_A5_gDYO9EDd_K4c/edit",
            "Google Sheets",
            "Bảng tính tổng hợp 7 khóa học: Ngữ pháp, Từ vựng, Listening, Reading, Speaking, Writing.",
            1,
        ),
        (
            "Kho Đề IELTS Reading (Google Sheets — Bộ 299 Đề + Bộ 100 Đề)",
            "https://docs.google.com/spreadsheets/d/1ykz3HTWRYyDpVmVnWB1JzkaWDTi5XGJc6yec9nfdUU8/edit",
            "Google Sheets",
            "Ngân hàng đề thi IELTS Reading PDF phân loại từng Passage 1, 2, 3.",
            1,
        ),
        (
            "BOOK - IELTS.pdf",
            "https://drive.google.com/file/d/1aN0DzFB1Ml7AFAjLBCK_AQc9DkaAk4TH/view",
            "Sách & PDF",
            "Tài liệu sách luyện thi IELTS trên Google Drive.",
            0,
        ),
        (
            "IELTS Mentor_Catalogue.pdf",
            "https://drive.google.com/file/d/1At-2Y2p9rlU65oM-jG9HNkw2aQCoYAnJ/view",
            "Sách & PDF",
            "Catalogue tài liệu luyện thi IELTS Mentor (64MB).",
            0,
        ),
        (
            "Cambridge IELTS 5 (PDF)",
            "https://drive.google.com/file/d/1PZL78qNlpxfeo-3c_WDHyrYRezUmaJPK/view",
            "Cambridge IELTS",
            "Sách luyện đề Cambridge IELTS 5 trên Google Drive.",
            0,
        ),
    ]
    for title, url, sub, desc, fav in drive_items:
        add_item(title, url, "drive", sub, desc, is_fav=fav)

    # 2. Parse IELTS Fighter Google Sheet (7 tabs)
    fighter_path = DATA_DIR / "sources" / "ielts_fighter.json"
    fighter_text = fighter_path.read_text(encoding="utf-8")
    parts = re.split(r"^--- (.+?) ---\s*$", fighter_text, flags=re.M)
    for i in range(1, len(parts), 2):
        tab_name = parts[i].strip()
        try:
            rows = json.loads(parts[i + 1].strip())
        except Exception:
            continue
        for row in rows:
            cells = [str(c).strip() for c in row]
            if not any(cells):
                continue
            row_links: list[tuple[str, str]] = []
            text_parts: list[str] = []
            for idx, c in enumerate(cells):
                if not c:
                    continue
                links = extract_links(c)
                if links:
                    for lbl, u in links:
                        label = lbl
                        if label == "Mở liên kết":
                            if "youtu" in u:
                                label = "Video YouTube"
                            elif "drive.google.com" in u:
                                label = "Tài liệu PDF"
                            else:
                                label = "Bài học Online"
                        row_links.append((label, u))
                else:
                    if c.lower() not in ("done", "nghe", "đọc", "nói", "viết", "unit", "ngày", "chủ điểm", "tên bài học"):
                        text_parts.append(c)

            if not row_links:
                continue
            # Build clean title
            # Skip table header rows
            joined_lower = " ".join(cells).lower()
            if "link bài học" in joined_lower and "link video" in joined_lower:
                continue

            title_candidates = [
                c for c in text_parts
                if not c.isdigit() and len(c) > 2 and "http" not in c and not c.startswith("Link ")
            ]
            if title_candidates:
                title = title_candidates[0]
            else:
                # Extract text before URL if link had descriptive prefix
                first_nonempty = next((c for c in cells if c), "")
                cleaned = MD_LINK_RE.sub("", first_nonempty).strip(" :\n-")
                title = cleaned if len(cleaned) > 3 else f"{tab_name} — Tài nguyên"

            primary_url = row_links[0][1]
            extra = [{"label": lbl, "url": u} for lbl, u in row_links]
            status = "done" if any(c.lower() == "done" for c in cells) else "todo"
            add_item(
                title=title[:180],
                url=primary_url,
                category="ielts_fighter",
                sub_category=tab_name,
                description=f"Từ sheet IELTS Fighter · {tab_name}",
                extra_links=extra,
                status=status,
            )

    # 3. Parse Kho Đề IELTS Reading (Bộ 299 Đề + Bộ 100 Đề)
    kho_path = DATA_DIR / "sources" / "ielts_reading_kho.json"
    kho_text = kho_path.read_text(encoding="utf-8")
    kho_parts = re.split(r"^--- (.+?) ---\s*$", kho_text, flags=re.M)
    for i in range(1, len(kho_parts), 2):
        try:
            rows = json.loads(kho_parts[i + 1].strip())
        except Exception:
            continue
        for row in rows:
            cells = [str(c).strip() for c in row]
            # Left block: Bộ 299 Đề (col 0 has Test PDF link, cols 1-3 are passages)
            if len(cells) >= 1 and cells[0]:
                links0 = extract_links(cells[0])
                if links0:
                    lbl, u = links0[0]
                    passages = [c for c in cells[1:4] if c]
                    desc = " | ".join([f"P{idx+1}: {p}" for idx, p in enumerate(passages)])
                    add_item(
                        title=lbl.replace(".pdf", ""),
                        url=u,
                        category="reading_bank",
                        sub_category="Bộ 299 Đề Reading",
                        description=desc or "Đề thi IELTS Reading PDF đầy đủ 3 Passages",
                        extra_links=[{"label": "Mở đề PDF (Drive)", "url": u}],
                    )
            # Middle block: Bộ 100 Đề (cols 4-5)
            if len(cells) >= 6 and cells[5]:
                links5 = extract_links(cells[5])
                if links5:
                    lbl, u = links5[0]
                    code = cells[4] or "Bộ 100 Đề"
                    add_item(
                        title=f"{code}: {lbl.replace('.pdf', '')}",
                        url=u,
                        category="reading_bank",
                        sub_category="Bộ 100 Đề Reading",
                        description=f"Passage lẻ ({code}) từ Ngân hàng Đề Reading",
                        extra_links=[{"label": "Mở Passage PDF (Drive)", "url": u}],
                    )
            # Right block: Bộ 100 Đề (cols 6-7)
            if len(cells) >= 8 and cells[7]:
                links7 = extract_links(cells[7])
                if links7:
                    lbl, u = links7[0]
                    code = cells[6] or "Bộ 100 Đề"
                    add_item(
                        title=f"{code}: {lbl.replace('.pdf', '')}",
                        url=u,
                        category="reading_bank",
                        sub_category="Bộ 100 Đề Reading",
                        description=f"Passage lẻ ({code}) từ Ngân hàng Đề Reading",
                        extra_links=[{"label": "Mở Passage PDF (Drive)", "url": u}],
                    )

    # 4. Curated Online IELTS & EAP Foundation Resources
    online_resources = [
        ("EAP Foundation — Academic Word List (570 Words & Wordnet)", "https://www.eapfoundation.com/vocab/academic/awllists/", "AWL Tools", "Bảng 570 từ gốc AWL chia 10 Sublist kèm từ điển Wordnet, IPA và từ đồng nghĩa.", 1),
        ("EAP Foundation — AWL Highlighter & Gapfill Maker", "https://www.eapfoundation.com/vocab/academic/highlighter/", "AWL Tools", "Tô sáng từ AWL trong bài đọc IELTS Reading/Writing và tạo bài tập điền từ tự động.", 1),
        ("EAP Foundation — AWL Word-Form Frequencies", "https://www.eapfoundation.com/vocab/academic/awllists/frequencies/", "AWL Tools", "Thống kê tần suất xuất hiện của từng biến thể từ trong Academic Word List.", 0),
        ("EAP Foundation — Vocabulary Profiler", "https://www.eapfoundation.com/vocab/profiler/", "AWL Tools", "Phân tích tỷ lệ từ vựng học thuật (GSL vs AWL) trong bài Writing Task 2 của bạn.", 0),
        ("IELTS Online Tests — Full Mock Tests (Cam & Actual)", "https://ieltsonlinetests.com/", "Mock Tests", "Kho đề thi thử IELTS trên máy miễn phí lớn nhất với chấm điểm tự động Listening & Reading.", 1),
        ("IDP Official Computer-Delivered Familiarisation Test", "https://ielts.idp.com/prepare/article-ielts-computer-familiarisation", "Mock Tests", "Giao diện thi thử trên máy chính thức của IDP (highlight, notepad, split-screen).", 1),
        ("British Council IELTS Ready (Free Practice)", "https://takeielts.britishcouncil.org/take-ielts/prepare/free-ielts-practice-tests", "Mock Tests", "Đề luyện tập chính thức từ Hội đồng Anh cho cả 4 kỹ năng.", 0),
        ("Mini-IELTS — Bite-sized Reading & Listening Drills", "https://mini-ielts.com/", "Listening & Reading", "Luyện từng Passage Reading và Section Listening ngắn có giải thích chi tiết.", 1),
        ("IELTS-Up — Skill-by-Skill Listening & Reading", "https://ielts-up.com/", "Listening & Reading", "Bài luyện Reading/Listening chia theo từng dạng câu hỏi (TFNG, Matching Headings).", 0),
        ("IELTS Liz — Chiến lược & Bẫy phòng thi", "https://ieltsliz.com/", "Chiến lược 4 kỹ năng", "Tổng hợp chiến lược skim/scan, tránh bẫy Listening và cấu trúc Writing chuẩn.", 0),
        ("IELTS Simon — Band 9 Writing Templates & Ideas", "https://www.ielts-simon.study/", "Writing & Speaking", "Bài mẫu Band 9 súc tích, mạch lạc từ cựu giám khảo IELTS Simon.", 1),
        ("BBC 6 Minute English — Shadowing & Listening", "https://www.bbc.co.uk/learningenglish/english/features/6-minute-english", "Listening & Speaking", "Podcast 6 phút có transcript chuẩn giọng Anh-Anh — khớp lịch Shadowing T3 hàng tuần.", 1),
        ("Keith Speaking Academy — Speaking Success", "https://keithspeakingacademy.com/", "Writing & Speaking", "Từ vựng Speaking tự nhiên, collocations và ý tưởng Part 2/Part 3 theo chủ đề.", 0),
        ("Cambridge Dictionary (Anh-Anh / Anh-Việt)", "https://dictionary.cambridge.org/", "Từ điển & Tra cứu", "Tra phiên âm UK/US, collocations và ví dụ chuẩn Cambridge.", 0),
    ]
    for title, url, sub, desc, fav in online_resources:
        add_item(title, url, "online", sub, desc, is_fav=fav)

    conn.executemany(
        """
        INSERT INTO resources (
            title, url, category, sub_category, description,
            extra_links, status, is_favorite, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        items,
    )
    return len(items)


def main() -> None:
    init_db()
    with db_session() as conn:
        cards_count = seed_awl_cards(conn)
        roadmap_count = seed_roadmap_and_bands(conn)
        cal_count = seed_calendar_blocks(conn)
        kw_count = seed_keyword_conversions(conn)
        res_count = seed_resources(conn)

        total_cards = conn.execute("SELECT COUNT(*) FROM cards").fetchone()[0]
        total_milestones = conn.execute("SELECT COUNT(*) FROM roadmap_milestones").fetchone()[0]
        total_cal = conn.execute("SELECT COUNT(*) FROM calendar_blocks").fetchone()[0]
        total_res = conn.execute("SELECT COUNT(*) FROM resources").fetchone()[0]

    print(f"Seeded/verified cards: {total_cards} (processed CSV rows: {cards_count})")
    print(f"Roadmap milestones: {total_milestones} (inserted now: {roadmap_count})")
    print(f"Calendar IELTS blocks: {total_cal} (upserted: {cal_count})")
    print(f"Keyword conversions added: {kw_count}")
    print(f"Resources: {total_res} (inserted now: {res_count})")


if __name__ == "__main__":
    main()
