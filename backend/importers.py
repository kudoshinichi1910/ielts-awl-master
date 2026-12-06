"""Importers & Exporters: Chrome Bookmarks HTML/JSON, CSV for Google Sheets, gcalendar/gsheets CLI."""
from __future__ import annotations

import csv
import io
import json
import re
import subprocess
from datetime import datetime, timedelta
from html.parser import HTMLParser
from typing import Any

from backend.database import TZ, now_vn, today_vn_str


class _ChromeBookmarksHTMLParser(HTMLParser):
    """Parse Chrome exported Netscape Bookmark HTML preserving folder hierarchy."""

    def __init__(self) -> None:
        super().__init__()
        self.folder_stack: list[str] = []
        self.pending_folder: str | None = None
        self.in_h3 = False
        self.in_a = False
        self.current_href = ""
        self.current_text: list[str] = []
        self.bookmarks: list[dict[str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        attr_map = dict(attrs)
        if tag == "h3":
            self.in_h3 = True
            self.current_text = []
        elif tag == "dl":
            if self.pending_folder is not None:
                self.folder_stack.append(self.pending_folder)
                self.pending_folder = None
        elif tag == "a":
            self.in_a = True
            self.current_href = (attr_map.get("href") or "").strip()
            self.current_text = []

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag == "h3":
            self.in_h3 = False
            self.pending_folder = "".join(self.current_text).strip()
        elif tag == "dl":
            if self.folder_stack:
                self.folder_stack.pop()
        elif tag == "a":
            self.in_a = False
            title = "".join(self.current_text).strip() or self.current_href
            if self.current_href.startswith(("http://", "https://")):
                folder_path = " / ".join(self.folder_stack) if self.folder_stack else "Bookmarks"
                self.bookmarks.append({
                    "title": title,
                    "url": self.current_href,
                    "folder_path": folder_path,
                    "folder_leaf": self.folder_stack[-1] if self.folder_stack else "Bookmarks",
                })
            self.current_href = ""

    def handle_data(self, data: str) -> None:
        if self.in_h3 or self.in_a:
            self.current_text.append(data)


def _is_english_folder(folder_path: str) -> bool:
    low = folder_path.lower()
    return any(k in low for k in ["english", "ielts", "tiếng anh", "tieng anh", "vocab", "awl"])


def parse_chrome_bookmarks_file(raw_bytes: bytes, english_only: bool = True) -> list[dict[str, str]]:
    """Parse either Chrome Bookmarks HTML export or Chrome Bookmarks JSON file."""
    text = raw_bytes.decode("utf-8", errors="replace").strip()
    parsed: list[dict[str, str]] = []

    if text.startswith("{"):
        data = json.loads(text)

        def walk(node: dict[str, Any], trail: list[str]) -> None:
            ntype = node.get("type")
            name = (node.get("name") or "").strip()
            if ntype == "url":
                url = (node.get("url") or "").strip()
                if url.startswith(("http://", "https://")):
                    folder_path = " / ".join(trail) if trail else "Bookmarks"
                    parsed.append({
                        "title": name or url,
                        "url": url,
                        "folder_path": folder_path,
                        "folder_leaf": trail[-1] if trail else "Bookmarks",
                    })
            elif ntype == "folder":
                new_trail = trail + ([name] if name else [])
                for child in node.get("children", []):
                    walk(child, new_trail)

        for root_key, root_val in data.get("roots", {}).items():
            if isinstance(root_val, dict):
                walk(root_val, [root_val.get("name") or root_key])
    else:
        parser = _ChromeBookmarksHTMLParser()
        parser.feed(text)
        parsed = parser.bookmarks

    if english_only:
        filtered = [b for b in parsed if _is_english_folder(b["folder_path"])]
        if filtered:
            return filtered
    return parsed


def build_vocab_csv(cards: list[dict[str, Any]]) -> bytes:
    """Export all cards & SRS mastery state as UTF-8 BOM CSV for Google Sheets."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "ID", "Headword", "IPA", "POS", "Sublist", "Meaning (VI)", "Definition (EN)",
        "Related Forms", "Example (EN)", "Example (VI)", "Status", "Repetitions",
        "Interval (Days)", "Ease Factor", "Next Review", "First Learned Date", "Notes"
    ])
    for c in cards:
        rel = c.get("related_forms")
        if isinstance(rel, list):
            rel_str = ", ".join(rel)
        else:
            rel_str = str(rel or "")
        writer.writerow([
            c["id"], c["headword"], c.get("ipa", ""), c.get("pos", ""), c["sublist"],
            c["meaning_vi"], c.get("definition_en", ""), rel_str,
            c.get("example_en", ""), c.get("example_vi", ""), c["status"],
            c["repetitions"], c["interval_days"], c["ease_factor"],
            c.get("next_review_at") or "", c.get("first_learned_date") or "", c.get("notes") or ""
        ])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def build_daily_tracker_csv(rows: list[dict[str, Any]]) -> bytes:
    """Export daily study tracker history as UTF-8 BOM CSV."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Date", "New Words Learned", "Reviews Completed", "Total Actions", "Daily Goal Met", "Words Learned"])
    for r in rows:
        writer.writerow([
            r["date"], r["new_count"], r["review_count"],
            r["new_count"] + r["review_count"],
            "YES" if r["new_count"] >= r.get("goal", 3) else "NO",
            ", ".join(r.get("words", [])),
        ])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def build_keywords_csv(rows: list[dict[str, Any]]) -> bytes:
    """Export IELTS Reading Keyword Conversion Table as UTF-8 BOM CSV."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Source / Test", "Question Keyword", "Passage Paraphrase", "AWL / Note", "Created At"])
    for r in rows:
        writer.writerow([r["id"], r["source_test"], r["question_keyword"], r["passage_paraphrase"], r.get("note", ""), r["created_at"]])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def sync_calendar_cli() -> dict[str, Any]:
    """Try refreshing IELTS Deep Work blocks from Google Calendar via gcalendar CLI."""
    now = now_vn()
    start_str = now.strftime("%Y-%m-%dT00:00:00+07:00")
    end_str = (now + timedelta(days=14)).strftime("%Y-%m-%dT23:59:59+07:00")
    try:
        proc = subprocess.run(
            ["gcalendar", "readonly", "events", "--start", start_str, "--end", end_str, "--max", "100", "--json"],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if proc.returncode != 0:
            return {"ok": False, "message": f"gcalendar CLI trả về lỗi: {proc.stderr.strip() or proc.stdout.strip()}"}
        events = json.loads(proc.stdout)
        day_names = ["Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ Nhật"]
        blocks = {}
        for e in events:
            summary = e.get("summary", "")
            desc = e.get("description", "")
            txt = f"{summary} {desc}".lower()
            if not any(k in txt for k in ["ielts", "anki", "awl"]):
                continue
            st = e.get("start", {}).get("dateTime", "")
            en = e.get("end", {}).get("dateTime", "")
            if not st or not en:
                continue
            dt_st = datetime.fromisoformat(st)
            dt_en = datetime.fromisoformat(en)
            wd = dt_st.weekday()
            skills = [
                tag for tag, keys in [
                    ("Reading", ["reading", "đọc", "paraphrase"]),
                    ("Listening", ["listening", "dictation", "nghe"]),
                    ("Writing", ["writing", "viết", "grammar"]),
                    ("Speaking", ["speaking", "shadowing", "nói"]),
                    ("AWL Vocab", ["awl", "anki", "vocab", "từ vựng"]),
                    ("Mock Test", ["mock test", "cambridge", "giải đề"]),
                ] if any(k in txt for k in keys)
            ]
            blocks[wd] = {
                "day_of_week": wd,
                "day_label": day_names[wd],
                "start_time": dt_st.strftime("%H:%M"),
                "end_time": dt_en.strftime("%H:%M"),
                "title": summary,
                "description": desc,
                "skill_tags": json.dumps(skills, ensure_ascii=False),
                "calendar_event_id": e.get("id", ""),
            }
        return {"ok": True, "blocks": list(blocks.values()), "count": len(blocks)}
    except FileNotFoundError:
        return {"ok": False, "message": "Không tìm thấy lệnh gcalendar trên PATH."}
    except Exception as exc:
        return {"ok": False, "message": f"Không thể đồng bộ Google Calendar: {exc}"}


def sync_gsheets_cli(spreadsheet_id: str, summary_rows: list[list[str]]) -> dict[str, Any]:
    """Attempt writing AWL daily summary to a Google Sheet via gsheets CLI."""
    sid = (spreadsheet_id or "").strip()
    if not sid:
        return {
            "ok": False,
            "message": "Chưa nhập Spreadsheet ID. Bạn có thể tải file CSV để mở ngay trên Google Sheets hoặc dán Spreadsheet ID của riêng bạn vào Cài đặt.",
        }
    # Extract ID if full URL was pasted
    m = re.search(r"/spreadsheets/d/([a-zA-Z0-9_-]+)", sid)
    if m:
        sid = m.group(1)

    payload = "|".join(",".join(str(cell).replace(",", "\\,").replace("|", "/") for cell in row) for row in summary_rows)
    try:
        proc = subprocess.run(
            ["gsheets", "mutate", "write", sid, "Sheet1!A1", payload],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if proc.returncode != 0:
            err = (proc.stderr or proc.stdout).strip()
            return {
                "ok": False,
                "message": f"Google Sheets CLI chưa thể ghi trực tiếp ({err}). Hãy dùng nút 'Tải CSV (Mở bằng Google Sheets)' hoặc cấp quyền gsheets.write.",
            }
        return {
            "ok": True,
            "spreadsheet_id": sid,
            "message": f"Đã đồng bộ {len(summary_rows) - 1} dòng tiến độ lên Google Sheet ({sid}) lúc {today_vn_str()}!",
        }
    except FileNotFoundError:
        return {"ok": False, "message": "Không tìm thấy lệnh gsheets trên PATH."}
    except Exception as exc:
        return {"ok": False, "message": f"Lỗi khi đồng bộ Google Sheets: {exc}"}
