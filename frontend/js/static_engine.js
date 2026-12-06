/**
 * Client-Side Static Engine for GitHub Pages deployment.
 * Mirrors all FastAPI backend endpoints using localStorage + ./data/seed.json.
 */

const STORAGE_KEY = "awl_mastery_state_v1";

function vnDateStr(dateObj = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dateObj);
}

function vnIsoNow(dateObj = new Date()) {
  // Format ISO with +07:00 offset
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(dateObj);
  return parts.replace(" ", "T") + "+07:00";
}

function vnWeekdayMon0(dateObj = new Date()) {
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    weekday: "short",
  }).format(dateObj);
  const map = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  return map[day] ?? 0;
}

function vnTimeHHMM(dateObj = new Date()) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dateObj);
}

function addDaysToDateStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatIntervalVi(days, isMinutes = false, minutes = 10) {
  if (isMinutes) return `${minutes} phút`;
  if (days < 1) return `${Math.max(1, Math.round(days * 24))} giờ`;
  const rounded = Math.round(days);
  if (rounded === 1) return "1 ngày";
  if (rounded < 30) return `${rounded} ngày`;
  const months = Math.round((days / 30) * 10) / 10;
  return `${months} tháng`;
}

function computeSm2Transition(card, rating, now = new Date()) {
  const ef = Number(card.ease_factor || 2.5);
  const interval = Number(card.interval_days || 0);
  const reps = Number(card.repetitions || 0);
  const lapses = Number(card.lapses || 0);
  const wasNew = card.status === "new";

  let newReps = reps;
  let newLapses = lapses;
  let newEf = ef;
  let newInterval = interval;
  let nextReviewMs = now.getTime();
  let newStatus = card.status;
  let label = "";

  if (rating === 1) {
    newReps = 0;
    newLapses = lapses + 1;
    newEf = Math.max(1.3, Math.round((ef - 0.2) * 100) / 100);
    newInterval = 0;
    nextReviewMs += 10 * 60 * 1000;
    newStatus = "learning";
    label = formatIntervalVi(0, true, 10);
  } else if (rating === 2) {
    if (wasNew || reps === 0) {
      newInterval = 0.5;
      nextReviewMs += 12 * 3600 * 1000;
    } else {
      newInterval = Math.max(1.0, Math.round(interval * 1.2 * 10) / 10);
      nextReviewMs += newInterval * 86400 * 1000;
    }
    newEf = Math.max(1.3, Math.round((ef - 0.15) * 100) / 100);
    newReps = Math.max(1, reps);
    newStatus = newInterval >= 21 ? "mastered" : "review";
    label = formatIntervalVi(newInterval);
  } else if (rating === 3) {
    if (reps === 0) newInterval = 1.0;
    else if (reps === 1) newInterval = 6.0;
    else newInterval = Math.max(1.0, Math.round(interval * ef * 10) / 10);
    newReps = reps + 1;
    nextReviewMs += newInterval * 86400 * 1000;
    newStatus = newInterval >= 21 ? "mastered" : "review";
    label = formatIntervalVi(newInterval);
  } else if (rating === 4) {
    if (reps === 0) newInterval = 4.0;
    else if (reps === 1) newInterval = 8.0;
    else newInterval = Math.max(1.0, Math.round(interval * ef * 1.3 * 10) / 10);
    newEf = Math.round((ef + 0.15) * 100) / 100;
    newReps = reps + 1;
    nextReviewMs += newInterval * 86400 * 1000;
    newStatus = newInterval >= 21 ? "mastered" : "review";
    label = formatIntervalVi(newInterval);
  }

  return {
    status: newStatus,
    ease_factor: newEf,
    interval_days: newInterval,
    repetitions: newReps,
    lapses: newLapses,
    next_review_at: vnIsoNow(new Date(nextReviewMs)),
    last_reviewed_at: vnIsoNow(now),
    first_learned_date: wasNew && !card.first_learned_date ? vnDateStr(now) : card.first_learned_date,
    was_new: wasNew ? 1 : 0,
    interval_before: interval,
    interval_after: newInterval,
    label,
  };
}

function previewIntervals(card) {
  const now = new Date();
  return {
    "1": computeSm2Transition(card, 1, now).label,
    "2": computeSm2Transition(card, 2, now).label,
    "3": computeSm2Transition(card, 3, now).label,
    "4": computeSm2Transition(card, 4, now).label,
  };
}

let statePromise = null;
let memState = null;

async function ensureState() {
  if (memState) return memState;
  if (!statePromise) {
    statePromise = (async () => {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          memState = JSON.parse(saved);
          if (memState && Array.isArray(memState.cards) && memState.cards.length > 0) {
            return memState;
          }
        } catch {
          // re-seed if corrupted
        }
      }
      const resp = await fetch("./data/seed.json");
      if (!resp.ok) throw new Error("Không thể tải dữ liệu nền ./data/seed.json");
      const seed = await resp.json();
      memState = {
        cards: seed.cards || [],
        review_logs: [],
        quiz_sessions: [],
        roadmap_milestones: seed.roadmap_milestones || [],
        band_scores: seed.band_scores || [],
        calendar_blocks: seed.calendar_blocks || [],
        keyword_conversions: seed.keyword_conversions || [],
        resources: seed.resources || [],
        settings: seed.settings || { daily_new_goal: 3, reminder_times: ["19:30", "21:30", "13:30"], notifications_enabled: true, sound_enabled: true, exam_date: "2027-08-25", gemini_model: "gemini-4-hydrogen", gemini_api_key: "", gsheets_spreadsheet_id: "", user_name: "Nhân Trần", target_overall: 7.0, target_listening: 7.5, target_reading: 7.5, target_writing: 6.5, target_speaking: 6.5 },
        nextIds: {
          card: (seed.cards?.reduce((m, c) => Math.max(m, c.id), 0) || 570) + 1,
          log: 1,
          quiz: 1,
          band: 2,
          kw: (seed.keyword_conversions?.reduce((m, c) => Math.max(m, c.id), 0) || 5) + 1,
          res: (seed.resources?.reduce((m, c) => Math.max(m, c.id), 0) || 796) + 1,
        },
      };
      saveState();
      return memState;
    })();
  }
  return statePromise;
}

function saveState() {
  if (!memState) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memState));
  } catch {
    // ignore quota errors
  }
}

function getTodayStats(st) {
  const todayStr = vnDateStr();
  const nowIso = vnIsoNow();
  const goal = Number(st.settings.daily_new_goal || 3);

  const wordsToday = st.cards
    .filter((c) => c.first_learned_date === todayStr)
    .sort((a, b) => (a.last_reviewed_at || "").localeCompare(b.last_reviewed_at || ""));

  const reviewsToday = st.review_logs.filter((l) => l.review_date === todayStr).length;
  const dueCount = st.cards.filter(
    (c) => c.status !== "new" && c.next_review_at && c.next_review_at <= nowIso
  ).length;

  return {
    date: todayStr,
    daily_new_goal: goal,
    new_learned_today: wordsToday.length,
    remaining_new_today: Math.max(0, goal - wordsToday.length),
    reviews_today: reviewsToday,
    due_count: dueCount,
    goal_completed: wordsToday.length >= goal,
    words_today: wordsToday,
  };
}

function computeStreak(st, goal) {
  const byDate = {};
  for (const l of st.review_logs) {
    if (!byDate[l.review_date]) byDate[l.review_date] = { newCnt: 0, totalCnt: 0 };
    byDate[l.review_date].totalCnt += 1;
    if (l.was_new) byDate[l.review_date].newCnt += 1;
  }
  const qualified = new Set(
    Object.entries(byDate)
      .filter(([, v]) => v.newCnt >= goal || v.totalCnt >= goal)
      .map(([d]) => d)
  );
  if (!qualified.size) return [0, 0];

  const today = vnDateStr();
  let cur = 0;
  let cursor = qualified.has(today) ? today : addDaysToDateStr(today, -1);
  while (qualified.has(cursor)) {
    cur += 1;
    cursor = addDaysToDateStr(cursor, -1);
  }

  const sorted = [...qualified].sort();
  let longest = 0;
  let run = 0;
  let prev = null;
  for (const d of sorted) {
    if (prev && addDaysToDateStr(prev, 1) === d) run += 1;
    else run = 1;
    if (run > longest) longest = run;
    prev = d;
  }
  return [cur, longest];
}

function buildFallbackQuiz(targetCards, allCards, difficulty = "band75") {
  if (!targetCards.length) return { title: "Bài tập ôn tập AWL", questions: [] };
  const targetWords = new Set(targetCards.map((c) => c.headword));
  const pool = allCards.filter((c) => !targetWords.has(c.headword));
  const pickRand = (arr, n) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, n);
  };
  const shuffle = (arr) => pickRand(arr, arr.length);

  const questions = [];
  let qIdx = 1;

  for (const card of targetCards.slice(0, 2)) {
    const hw = card.headword;
    const candidates = [hw, ...(card.related_forms || [])].sort((a, b) => b.length - a.length);
    const ex = card.example_en || `Researchers must ${hw} the evidence carefully.`;
    let blanked = ex;
    let ans = hw;
    for (const form of candidates) {
      if (!form) continue;
      const re = new RegExp(`\\b(${form.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\b`, "i");
      const m = ex.match(re);
      if (m) {
        ans = m[1];
        blanked = ex.replace(re, "_____");
        break;
      }
    }
    const dist = pickRand(pool, 3).map((c) => c.headword);
    questions.push({
      id: `q${qIdx++}`,
      type: "context_cloze",
      target_word: hw,
      question: `Hoàn thành câu học thuật sau với từ AWL phù hợp nhất:\n"${blanked}"`,
      options: shuffle([ans, ...dist]),
      correct_answer: ans,
      explanation_vi: `Đáp án đúng là '${ans}' (từ gốc: ${hw} — ${card.meaning_vi}). Nghĩa câu: ${card.example_vi}`,
      ielts_tip: `Trong IELTS Reading/Writing, hãy chú ý dạng từ (${card.pos || "word"}) đi sau cấu trúc câu để chọn đúng biến thể.`,
    });
  }

  for (const card of targetCards.slice(0, 2)) {
    const hw = card.headword;
    const correctDef = card.definition_en || card.meaning_vi;
    const dist = pickRand(pool.filter((c) => c.definition_en), 3).map((c) => c.definition_en || c.meaning_vi);
    questions.push({
      id: `q${qIdx++}`,
      type: "paraphrase_match",
      target_word: hw,
      question: `Từ học thuật '${hw}' (${card.pos || ""}) tương ứng với cách diễn đạt (paraphrase) nào trong IELTS Reading?`,
      options: shuffle([correctDef, ...dist]),
      correct_answer: correctDef,
      explanation_vi: `'${hw}' có nghĩa là '${card.meaning_vi}' (${correctDef}).`,
      ielts_tip: "Ghi cặp paraphrase này vào Keyword Conversion Table để nhận diện nhanh câu hỏi True/False/Not Given.",
    });
  }

  const wfCard = targetCards[targetCards.length - 1];
  const rel = (wfCard.related_forms || []).filter((r) => r.toLowerCase() !== wfCard.headword.toLowerCase());
  const validRel = rel[0] || wfCard.headword;
  const fake = [`${wfCard.headword}nessly`, `un${wfCard.headword}ableize`, `${wfCard.headword}mentic`];
  questions.push({
    id: `q${qIdx++}`,
    type: "word_family",
    target_word: wfCard.headword,
    question: `Đâu là biến thể có thật trong họ từ (Word Family) của '${wfCard.headword}'?`,
    options: shuffle([validRel, ...fake]),
    correct_answer: validRel,
    explanation_vi: `Các từ cùng họ hợp lệ của '${wfCard.headword}' gồm: ${(wfCard.related_forms || [wfCard.headword]).join(", ")}.`,
    ielts_tip: "Linh hoạt chuyển đổi Danh–Động–Tính–Trạng từ giúp tăng điểm Lexical Resource lên Band 7.0+ trong IELTS Writing.",
  });

  const wordListStr = targetCards.map((c) => c.headword).join(", ");
  questions.push({
    id: `q${qIdx++}`,
    type: "writing_prompt",
    target_word: wordListStr,
    question: `IELTS Writing Task 2 Mini-Challenge (${difficulty === "band75" ? "Band 7.5+" : "Band 6.5"}): Hãy viết 1–2 câu học thuật về chủ đề Giáo dục, Công nghệ hoặc Môi trường, sử dụng ít nhất 2 trong các từ vừa học: [${wordListStr}].`,
    options: [],
    correct_answer: `Ví dụ tham khảo: Researchers should ${targetCards[0].headword} reliable evidence before implementing new educational policies.`,
    explanation_vi: "Bài viết tự do giúp chuyển từ vựng từ bộ nhớ thụ động (nhận diện) sang chủ động (sản sinh ngôn ngữ).",
    ielts_tip: "Áp dụng cấu trúc PEEL: đưa luận điểm rõ ràng, kết nối bằng 'Consequently / Moreover' và kiểm tra chia động từ.",
  });

  return {
    title: `Luyện tập ứng dụng IELTS: ${wordListStr}`,
    questions,
  };
}

async function callBrowserGeminiJson(apiKey, model, prompt) {
  const safeModel = model && !/gemini-(2\.5|2\.0|1\.5)/.test(model) ? model : "gemini-4-hydrogen";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(safeModel)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" },
    }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return JSON.parse(txt);
}

function parseBookmarksBrowser(text, englishOnly = true) {
  const parsed = [];
  const isEnglish = (p) => /(english|ielts|tiếng anh|tieng anh|vocab|awl)/i.test(p);

  if (text.trim().startsWith("{")) {
    const data = JSON.parse(text);
    const walk = (node, trail) => {
      if (node.type === "url" && /^https?:\/\//i.test(node.url || "")) {
        parsed.push({
          title: (node.name || node.url).trim(),
          url: node.url.trim(),
          folder_path: trail.join(" / ") || "Bookmarks",
          folder_leaf: trail[trail.length - 1] || "Bookmarks",
        });
      } else if (node.type === "folder") {
        const nextTrail = node.name ? [...trail, node.name] : trail;
        for (const c of node.children || []) walk(c, nextTrail);
      }
    };
    for (const [k, v] of Object.entries(data.roots || {})) {
      if (v && typeof v === "object") walk(v, [v.name || k]);
    }
  } else {
    const doc = new DOMParser().parseFromString(text, "text/html");
    const walkDl = (dl, trail) => {
      for (const el of dl.children) {
        const tag = el.tagName?.toLowerCase();
        if (tag === "dt") {
          const h3 = el.querySelector(":scope > h3");
          const subDl = el.querySelector(":scope > dl");
          const a = el.querySelector(":scope > a");
          if (h3 && subDl) {
            walkDl(subDl, [...trail, h3.textContent.trim()]);
          } else if (a && /^https?:\/\//i.test(a.getAttribute("href") || "")) {
            parsed.push({
              title: (a.textContent || a.getAttribute("href")).trim(),
              url: a.getAttribute("href").trim(),
              folder_path: trail.join(" / ") || "Bookmarks",
              folder_leaf: trail[trail.length - 1] || "Bookmarks",
            });
          }
        } else if (tag === "dl") {
          walkDl(el, trail);
        }
      }
    };
    const rootDl = doc.querySelector("dl");
    if (rootDl) walkDl(rootDl, []);
  }

  if (englishOnly) {
    const filtered = parsed.filter((b) => isEnglish(b.folder_path));
    if (filtered.length) return filtered;
  }
  return parsed;
}

function triggerCsvDownload(filename, rows) {
  const escapeCell = (v) => {
    const s = String(v ?? "");
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const csv = "\ufeff" + rows.map((r) => r.map(escapeCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const staticEngine = {
  async getDashboard() {
    const st = await ensureState();
    const today = getTodayStats(st);
    const goal = today.daily_new_goal;
    const nowIso = vnIsoNow();
    const next24Iso = vnIsoNow(new Date(Date.now() + 24 * 3600 * 1000));

    const statusCounts = { new: 0, learning: 0, review: 0, mastered: 0 };
    for (const c of st.cards) statusCounts[c.status] = (statusCounts[c.status] || 0) + 1;

    const upcoming24h = st.cards.filter(
      (c) => c.status !== "new" && c.next_review_at && c.next_review_at > nowIso && c.next_review_at <= next24Iso
    ).length;

    const sublists = [];
    for (let s = 1; s <= 10; s++) {
      const subCards = st.cards.filter((c) => c.sublist === s);
      sublists.push({
        sublist: s,
        total: subCards.length,
        learned: subCards.filter((c) => c.status !== "new").length,
        mastered: subCards.filter((c) => c.status === "mastered").length,
      });
    }

    const [streak, longest_streak] = computeStreak(st, goal);
    const todayBlock = st.calendar_blocks.find((b) => b.day_of_week === vnWeekdayMon0()) || null;

    const byDate = {};
    for (const l of st.review_logs) {
      if (!byDate[l.review_date]) byDate[l.review_date] = { new_count: 0, review_count: 0, total: 0 };
      byDate[l.review_date].total += 1;
      if (l.was_new) byDate[l.review_date].new_count += 1;
      else byDate[l.review_date].review_count += 1;
    }

    const todayStr = today.date;
    const heatmap = [];
    for (let off = -83; off <= 0; off++) {
      const dStr = addDaysToDateStr(todayStr, off);
      const item = byDate[dStr] || { new_count: 0, review_count: 0, total: 0 };
      heatmap.push({ date: dStr, ...item, goal_met: item.new_count >= goal });
    }

    const examDate = st.settings.exam_date || "2027-08-25";
    const daysUntilExam = Math.max(
      0,
      Math.round((new Date(examDate + "T00:00:00Z") - new Date(todayStr + "T00:00:00Z")) / 86400000)
    );

    const latestBand = st.band_scores[st.band_scores.length - 1] || null;
    const doneMilestones = st.roadmap_milestones.filter((m) => m.is_completed).length;

    return {
      today,
      total_cards: st.cards.length,
      status_counts: statusCounts,
      upcoming_24h: upcoming24h,
      streak,
      longest_streak,
      sublists,
      today_block: todayBlock,
      heatmap,
      chart_30: heatmap.slice(-30),
      exam_date: examDate,
      days_until_exam: daysUntilExam,
      latest_band: latestBand,
      target_bands: {
        overall: Number(st.settings.target_overall || 7.0),
        listening: Number(st.settings.target_listening || 7.5),
        reading: Number(st.settings.target_reading || 7.5),
        writing: Number(st.settings.target_writing || 6.5),
        speaking: Number(st.settings.target_speaking || 6.5),
      },
      milestones_total: st.roadmap_milestones.length,
      milestones_done: doneMilestones,
      has_gemini_key: Boolean((st.settings.gemini_api_key || "").trim()),
      user_name: st.settings.user_name || "Nhân Trần",
    };
  },

  async getQueue(mode = "daily", sublist = 1, extraNew = 0) {
    const st = await ensureState();
    const today = getTodayStats(st);
    const nowIso = vnIsoNow();
    const dueRows = st.cards
      .filter((c) => c.status !== "new" && c.next_review_at && c.next_review_at <= nowIso)
      .sort((a, b) => a.next_review_at.localeCompare(b.next_review_at));

    let queue = [];
    if (mode === "review") {
      queue = dueRows;
    } else if (mode === "sublist") {
      queue = st.cards
        .filter((c) => c.sublist === Number(sublist))
        .sort((a, b) => {
          const rank = (c) => (c.status === "learning" ? 0 : c.status === "review" && c.next_review_at <= nowIso ? 1 : c.status === "new" ? 2 : 3);
          return rank(a) - rank(b) || a.id - b.id;
        })
        .slice(0, 30);
    } else {
      const newQuota = today.remaining_new_today + Number(extraNew || 0);
      const newRows = newQuota > 0
        ? st.cards
            .filter((c) => c.status === "new")
            .sort((a, b) => (a.sublist === 0 ? 99 : a.sublist) - (b.sublist === 0 ? 99 : b.sublist) || a.id - b.id)
            .slice(0, newQuota)
        : [];
      queue = [...dueRows, ...newRows];
    }

    return {
      mode,
      today,
      due_count: dueRows.length,
      queue: queue.map((c) => ({ ...c, interval_previews: previewIntervals(c) })),
    };
  },

  async reviewCard(cardId, rating) {
    const st = await ensureState();
    const card = st.cards.find((c) => c.id === Number(cardId));
    if (!card) throw new Error("Không tìm thấy thẻ từ vựng");

    const beforeGoal = getTodayStats(st).goal_completed;
    const tr = computeSm2Transition(card, Number(rating));
    Object.assign(card, {
      status: tr.status,
      ease_factor: tr.ease_factor,
      interval_days: tr.interval_days,
      repetitions: tr.repetitions,
      lapses: tr.lapses,
      next_review_at: tr.next_review_at,
      last_reviewed_at: tr.last_reviewed_at,
      first_learned_date: tr.first_learned_date,
    });

    st.review_logs.push({
      id: st.nextIds.log++,
      card_id: card.id,
      rating: Number(rating),
      was_new: tr.was_new,
      interval_before: tr.interval_before,
      interval_after: tr.interval_after,
      reviewed_at: tr.last_reviewed_at,
      review_date: vnDateStr(),
    });
    saveState();

    const afterToday = getTodayStats(st);
    return {
      card: { ...card, interval_previews: previewIntervals(card) },
      next_review_label: tr.label,
      today: afterToday,
      just_completed_daily_goal: !beforeGoal && afterToday.goal_completed,
    };
  },

  async listWords({ search = "", sublist = "", status = "", page = 1, limit = 50 } = {}) {
    const st = await ensureState();
    const q = search.trim().toLowerCase();
    const filtered = st.cards.filter((c) => {
      if (sublist !== "" && c.sublist !== Number(sublist)) return false;
      if (status && c.status !== status) return false;
      if (q) {
        const hay = `${c.headword} ${c.meaning_vi} ${c.definition_en} ${(c.related_forms || []).join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (a.sublist === 0 ? 99 : a.sublist) - (b.sublist === 0 ? 99 : b.sublist) || a.headword.localeCompare(b.headword));

    const start = (page - 1) * limit;
    return {
      total: filtered.length,
      page,
      limit,
      items: filtered.slice(start, start + limit),
    };
  },

  async createWord(payload) {
    const st = await ensureState();
    const hw = payload.headword.trim();
    if (st.cards.some((c) => c.headword.toLowerCase() === hw.toLowerCase())) {
      throw new Error(`Từ '${hw}' đã tồn tại trong kho từ vựng.`);
    }
    const card = {
      id: st.nextIds.card++,
      headword: hw,
      ipa: (payload.ipa || "").trim(),
      pos: (payload.pos || "").trim(),
      sublist: Number(payload.sublist ?? 0),
      meaning_vi: payload.meaning_vi.trim(),
      definition_en: (payload.definition_en || "").trim(),
      related_forms: payload.related_forms || [],
      example_en: (payload.example_en || "").trim(),
      example_vi: (payload.example_vi || "").trim(),
      notes: (payload.notes || "").trim(),
      tags: "Custom",
      source: "custom",
      status: "new",
      ease_factor: 2.5,
      interval_days: 0.0,
      repetitions: 0,
      lapses: 0,
      next_review_at: null,
      last_reviewed_at: null,
      first_learned_date: null,
    };
    st.cards.push(card);
    saveState();
    return { ...card, interval_previews: previewIntervals(card) };
  },

  async updateWord(cardId, payload) {
    const st = await ensureState();
    const card = st.cards.find((c) => c.id === Number(cardId));
    if (!card) throw new Error("Không tìm thấy từ");
    for (const k of ["notes", "meaning_vi", "definition_en", "example_en", "example_vi", "ipa", "pos"]) {
      if (payload[k] !== undefined && payload[k] !== null) card[k] = payload[k];
    }
    saveState();
    return { ...card, interval_previews: previewIntervals(card) };
  },

  async generateQuiz(cardIds = [], difficulty = "band75") {
    const st = await ensureState();
    const todayStr = vnDateStr();
    let targets = [];
    if (cardIds.length) {
      const idSet = new Set(cardIds.map(Number));
      targets = st.cards.filter((c) => idSet.has(c.id));
    } else {
      targets = st.cards.filter((c) => c.first_learned_date === todayStr).slice(0, 5);
      if (!targets.length) targets = st.cards.filter((c) => c.status !== "new").slice(-3);
      if (!targets.length) targets = st.cards.filter((c) => c.sublist === 1).slice(0, 3);
    }

    const apiKey = (st.settings.gemini_api_key || "").trim();
    let payload = null;
    let mode = "fallback";
    let warning = "Đang dùng Smart Quiz Offline vì chưa cấu hình Gemini API Key. Bạn có thể thêm key trong Cài đặt để bật Gemini 4 AI.";

    if (apiKey) {
      const brief = targets.map((c) => ({
        headword: c.headword,
        pos: c.pos,
        meaning_vi: c.meaning_vi,
        definition_en: c.definition_en,
        related_forms: (c.related_forms || []).slice(0, 8),
        example_en: c.example_en,
      }));
      const prompt = `You are an IELTS Examiner. Generate JSON { "title": string, "questions": [6 items] } for these AWL words: ${JSON.stringify(brief)}.
Difficulty: ${difficulty === "band75" ? "IELTS Band 7.5+" : "IELTS Band 6.5"}.
Types: q1,q2="context_cloze" (blank _____), q3,q4="paraphrase_match", q5="word_family", q6="writing_prompt" (options:[]).
Each question object MUST have: id, type, target_word, question, options (4 strings for MCQ, [] for writing_prompt), correct_answer (exact option string for MCQ, sample sentence for writing_prompt), explanation_vi (Vietnamese), ielts_tip (Vietnamese).`;
      try {
        payload = await callBrowserGeminiJson(apiKey, st.settings.gemini_model, prompt);
        mode = "gemini";
        warning = null;
      } catch (err) {
        warning = `Không thể gọi Gemini API (${err.message}). Đã chuyển sang Smart Quiz Offline.`;
      }
    }

    if (!payload) {
      payload = buildFallbackQuiz(targets, st.cards, difficulty);
    }

    const questions = payload.questions || [];
    const mcqTotal = questions.filter((q) => q.type !== "writing_prompt").length;
    const session = {
      id: st.nextIds.quiz++,
      word_ids: targets.map((c) => c.id),
      words: targets.map((c) => c.headword),
      mode,
      title: payload.title || "Bài luyện tập AI",
      questions,
      answers: {},
      score: 0,
      total: mcqTotal,
      created_at: vnIsoNow(),
    };
    st.quiz_sessions.unshift(session);
    st.quiz_sessions = st.quiz_sessions.slice(0, 30);
    saveState();

    return {
      quiz_id: session.id,
      mode,
      warning,
      words: session.words,
      word_ids: session.word_ids,
      title: session.title,
      questions,
      mcq_total: mcqTotal,
    };
  },

  async submitQuiz(quizId, answers = {}) {
    const st = await ensureState();
    const session = st.quiz_sessions.find((q) => q.id === Number(quizId));
    if (!session) throw new Error("Không tìm thấy phiên quiz");

    let score = 0;
    let total = 0;
    const results = [];
    const weakWords = new Set();

    for (const q of session.questions) {
      if (q.type === "writing_prompt") continue;
      total += 1;
      const userAns = (answers[q.id] || "").trim();
      const correctAns = (q.correct_answer || "").trim();
      const isCorrect = userAns === correctAns;
      if (isCorrect) score += 1;
      else if (q.target_word) weakWords.add(q.target_word);

      results.push({
        id: q.id,
        is_correct: isCorrect,
        user_answer: userAns,
        correct_answer: correctAns,
        explanation_vi: q.explanation_vi || "",
        ielts_tip: q.ielts_tip || "",
        target_word: q.target_word || "",
      });
    }

    session.answers = answers;
    session.score = score;
    session.total = total;
    saveState();

    return {
      quiz_id: session.id,
      score,
      total,
      weak_words: [...weakWords],
      results,
    };
  },

  async evaluateSentence(payload) {
    const st = await ensureState();
    const words = payload.words || [];
    const sentence = payload.sentence || "";
    const apiKey = (st.settings.gemini_api_key || "").trim();

    if (apiKey) {
      const prompt = `Evaluate this IELTS student's sentence using target AWL words ${JSON.stringify(words)}. Prompt: ${payload.prompt}. Sentence: "${sentence}". Return JSON: { "score_out_of_10": int 1-10, "estimated_band": string e.g. "7.0", "used_words_correctly": [string], "grammar_feedback_vi": string, "lexical_feedback_vi": string, "improved_band_7_5_sentence": string, "encouragement_vi": string }.`;
      try {
        const evalData = await callBrowserGeminiJson(apiKey, st.settings.gemini_model, prompt);
        return { mode: "gemini", warning: null, evaluation: evalData };
      } catch {
        // fallback below
      }
    }

    const lowered = sentence.toLowerCase();
    const used = words.filter((w) => new RegExp(`\\b${w.slice(0, 4).toLowerCase()}\\w*`).test(lowered));
    const wc = (sentence.match(/\b\w+\b/g) || []).length;
    const capEnd = /^[A-Z].*[.!?]$/.test(sentence.trim());
    let score = 5 + Math.min(3, used.length + (used.length ? 1 : 0)) + (wc >= 12 ? 1 : 0) + (capEnd ? 1 : 0);
    score = Math.min(9, score);
    const band = score >= 8 ? "7.0" : score >= 7 ? "6.5" : score >= 5 ? "6.0" : "5.5";

    return {
      mode: "fallback",
      warning: "Đang đánh giá nhanh offline (chưa cấu hình Gemini API Key trong Cài đặt).",
      evaluation: {
        score_out_of_10: score,
        estimated_band: band,
        used_words_correctly: used,
        grammar_feedback_vi: `Câu có ${wc} từ${capEnd ? " và đúng chuẩn viết hoa/dấu câu." : " — lưu ý viết hoa đầu câu và kết thúc bằng dấu chấm."} ${wc >= 12 ? "Độ dài câu học thuật khá tốt." : "Nên mở rộng thêm mệnh đề quan hệ/nguyên nhân để đạt câu phức Band 7.0."}`,
        lexical_feedback_vi: `Bạn đã lồng ghép được ${used.length}/${words.length} từ mục tiêu (${used.length ? used.join(", ") : "chưa có từ nào khớp"}). Hãy kết hợp thêm collocation học thuật.`,
        improved_band_7_5_sentence: `Furthermore, adopting an evidence-based ${words[1] || "approach"} enables policymakers to ${words[0] || "analyse"} long-term outcomes more effectively.`,
        encouragement_vi: "Tiếp tục duy trì thói quen đặt câu mỗi ngày sau khi học 3 từ AWL nhé!",
      },
    };
  },

  async getQuizHistory() {
    const st = await ensureState();
    return { items: st.quiz_sessions };
  },

  async getNotificationsDue() {
    const st = await ensureState();
    const today = getTodayStats(st);
    const nowIso = vnIsoNow();
    const overdue = st.cards
      .filter((c) => c.status !== "new" && c.next_review_at && c.next_review_at <= nowIso)
      .sort((a, b) => a.next_review_at.localeCompare(b.next_review_at))
      .slice(0, 10);

    const block = st.calendar_blocks.find((b) => b.day_of_week === vnWeekdayMon0()) || null;
    let minutesToBlock = null;
    if (block) {
      const [bh, bm] = block.start_time.split(":").map(Number);
      const [nh, nm] = vnTimeHHMM().split(":").map(Number);
      minutesToBlock = (bh * 60 + bm) - (nh * 60 + nm);
    }

    const alerts = [];
    if (today.due_count > 0) {
      alerts.push({
        id: "srs_due",
        type: "warning",
        title: `${today.due_count} thẻ đến hạn ôn Spaced Repetition`,
        body: "Ôn ngay để tối ưu trí nhớ dài hạn theo thuật toán SM-2.",
        action_view: "flashcards",
      });
    }
    if (!today.goal_completed) {
      alerts.push({
        id: "daily_goal",
        type: "info",
        title: `Mục tiêu hôm nay: ${today.new_learned_today}/${today.daily_new_goal} từ mới`,
        body: `Còn ${today.remaining_new_today} từ nữa để giữ vững streak AWL!`,
        action_view: "flashcards",
      });
    }
    if (block && minutesToBlock !== null && minutesToBlock >= -180 && minutesToBlock <= 90) {
      const whenTxt = minutesToBlock > 0 ? `bắt đầu sau ${minutesToBlock} phút` : "đang trong khung giờ học!";
      alerts.push({
        id: "calendar_block",
        type: "calendar",
        title: `Lịch Google Calendar: ${block.title}`,
        body: `Khung ${block.start_time}–${block.end_time} (${whenTxt}).`,
        action_view: "roadmap",
      });
    }

    return {
      due_count: today.due_count,
      overdue_preview: overdue,
      today,
      upcoming_block: block,
      minutes_to_block: minutesToBlock,
      reminder_times: st.settings.reminder_times || ["19:30", "21:30"],
      notifications_enabled: Boolean(st.settings.notifications_enabled),
      sound_enabled: Boolean(st.settings.sound_enabled),
      alerts,
    };
  },

  async getTrackerHistory(date = "") {
    const st = await ensureState();
    const targetDate = (date || "").trim() || vnDateStr();
    const goal = Number(st.settings.daily_new_goal || 3);

    const cardMap = new Map(st.cards.map((c) => [c.id, c]));
    const dayLogs = st.review_logs
      .filter((l) => l.review_date === targetDate)
      .map((l) => {
        const c = cardMap.get(l.card_id) || {};
        return { ...l, headword: c.headword, ipa: c.ipa, pos: c.pos, meaning_vi: c.meaning_vi, sublist: c.sublist };
      });
    const learnedOnDate = st.cards.filter((c) => c.first_learned_date === targetDate);
    const totalReviews = st.review_logs.length;
    const goodReviews = st.review_logs.filter((l) => l.rating >= 3).length;

    return {
      selected_date: targetDate,
      daily_new_goal: goal,
      learned_on_date: learnedOnDate,
      logs_on_date: dayLogs,
      retention_rate: totalReviews ? Math.round((goodReviews / totalReviews) * 1000) / 10 : 100.0,
      total_reviews_all_time: totalReviews,
      recent_days: [],
    };
  },

  async getRoadmap() {
    const st = await ensureState();
    const goal = Number(st.settings.daily_new_goal || 3);
    const remainingNew = st.cards.filter((c) => c.status === "new").length;
    const learnedTotal = st.cards.length - remainingNew;
    const daysNeeded = goal > 0 ? Math.ceil(remainingNew / goal) : 0;
    const finishDate = addDaysToDateStr(vnDateStr(), daysNeeded);

    return {
      milestones: st.roadmap_milestones,
      band_scores: st.band_scores,
      calendar_blocks: st.calendar_blocks,
      target_bands: {
        overall: Number(st.settings.target_overall || 7.0),
        listening: Number(st.settings.target_listening || 7.5),
        reading: Number(st.settings.target_reading || 7.5),
        writing: Number(st.settings.target_writing || 6.5),
        speaking: Number(st.settings.target_speaking || 6.5),
      },
      exam_date: st.settings.exam_date || "2027-08-25",
      awl_pacing: {
        daily_goal: goal,
        learned_total: learnedTotal,
        remaining_new: remainingNew,
        days_needed: daysNeeded,
        projected_finish_date: finishDate,
      },
    };
  },

  async toggleMilestone(id, isCompleted) {
    const st = await ensureState();
    const m = st.roadmap_milestones.find((x) => x.id === Number(id));
    if (!m) throw new Error("Không tìm thấy cột mốc");
    m.is_completed = isCompleted ? 1 : 0;
    saveState();
    return m;
  },

  async addBandScore(payload) {
    const st = await ensureState();
    const avg = (Number(payload.listening) + Number(payload.reading) + Number(payload.writing) + Number(payload.speaking)) / 4;
    const overall = Math.round(avg * 2) / 2;
    const item = {
      id: st.nextIds.band++,
      recorded_date: payload.recorded_date,
      listening: Number(payload.listening),
      reading: Number(payload.reading),
      writing: Number(payload.writing),
      speaking: Number(payload.speaking),
      overall,
      note: (payload.note || "").trim(),
    };
    st.band_scores.push(item);
    saveState();
    return item;
  },

  async listKeywords() {
    const st = await ensureState();
    return { items: [...st.keyword_conversions].reverse() };
  },

  async createKeyword(payload) {
    const st = await ensureState();
    const item = {
      id: st.nextIds.kw++,
      source_test: payload.source_test.trim(),
      question_keyword: payload.question_keyword.trim(),
      passage_paraphrase: payload.passage_paraphrase.trim(),
      note: (payload.note || "").trim(),
      created_at: vnIsoNow(),
    };
    st.keyword_conversions.push(item);
    saveState();
    return item;
  },

  async deleteKeyword(id) {
    const st = await ensureState();
    st.keyword_conversions = st.keyword_conversions.filter((k) => k.id !== Number(id));
    saveState();
    return { deleted: true, id };
  },

  async listResources({ category = "", sub_category = "", search = "", status = "", favorite = "", page = 1, limit = 40 } = {}) {
    const st = await ensureState();
    const q = search.trim().toLowerCase();

    const categoryCounts = {};
    for (const r of st.resources) categoryCounts[r.category] = (categoryCounts[r.category] || 0) + 1;

    const subSet = new Set(
      st.resources
        .filter((r) => !category || r.category === category)
        .map((r) => r.sub_category)
        .filter(Boolean)
    );

    const filtered = st.resources.filter((r) => {
      if (category && r.category !== category) return false;
      if (sub_category && r.sub_category !== sub_category) return false;
      if (status && r.status !== status) return false;
      if (favorite === "true" && !r.is_favorite) return false;
      if (q) {
        const hay = `${r.title} ${r.description} ${r.sub_category} ${r.url}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (b.is_favorite ? 1 : 0) - (a.is_favorite ? 1 : 0) || a.id - b.id);

    const start = (page - 1) * limit;
    return {
      total: filtered.length,
      page,
      limit,
      category_counts: categoryCounts,
      sub_categories: [...subSet].sort(),
      items: filtered.slice(start, start + limit),
    };
  },

  async createResource(payload) {
    const st = await ensureState();
    const item = {
      id: st.nextIds.res++,
      title: payload.title.trim(),
      url: payload.url.trim(),
      category: (payload.category || "online").trim(),
      sub_category: (payload.sub_category || "Tự thêm").trim(),
      description: (payload.description || "").trim(),
      extra_links: [],
      status: "todo",
      is_favorite: 0,
      created_at: vnIsoNow(),
    };
    st.resources.push(item);
    saveState();
    return item;
  },

  async updateResource(id, payload) {
    const st = await ensureState();
    const item = st.resources.find((r) => r.id === Number(id));
    if (!item) throw new Error("Không tìm thấy tài liệu");
    if (payload.status !== undefined) item.status = payload.status;
    if (payload.is_favorite !== undefined) item.is_favorite = payload.is_favorite ? 1 : 0;
    saveState();
    return item;
  },

  async deleteResource(id) {
    const st = await ensureState();
    st.resources = st.resources.filter((r) => r.id !== Number(id));
    saveState();
    return { deleted: true, id };
  },

  async importChromeBookmarks(file, englishOnly = true) {
    const st = await ensureState();
    const text = await file.text();
    const parsed = parseBookmarksBrowser(text, englishOnly);
    const existing = new Set(st.resources.map((r) => r.url));
    let imported = 0;
    let skipped = 0;
    const nowIso = vnIsoNow();

    for (const bm of parsed) {
      if (existing.has(bm.url)) {
        skipped += 1;
        continue;
      }
      existing.add(bm.url);
      st.resources.push({
        id: st.nextIds.res++,
        title: bm.title.slice(0, 200),
        url: bm.url,
        category: "chrome_bookmark",
        sub_category: bm.folder_leaf || "English",
        description: `Chrome Bookmark · Thư mục: ${bm.folder_path}`,
        extra_links: [],
        status: "todo",
        is_favorite: 1,
        created_at: nowIso,
      });
      imported += 1;
    }
    saveState();
    return { imported, skipped, total_parsed: parsed.length };
  },

  async getSettings() {
    const st = await ensureState();
    const key = (st.settings.gemini_api_key || "").trim();
    const masked = key.length > 10 ? `${key.slice(0, 6)}...${key.slice(-4)}` : key ? "***" : "";
    return {
      daily_new_goal: Number(st.settings.daily_new_goal || 3),
      reminder_times: st.settings.reminder_times || ["19:30", "21:30", "13:30"],
      notifications_enabled: Boolean(st.settings.notifications_enabled),
      sound_enabled: Boolean(st.settings.sound_enabled),
      exam_date: st.settings.exam_date || "2027-08-25",
      gemini_model: st.settings.gemini_model || "gemini-4-hydrogen",
      has_gemini_key: Boolean(key),
      gemini_key_masked: masked,
      gsheets_spreadsheet_id: st.settings.gsheets_spreadsheet_id || "",
      user_name: st.settings.user_name || "Nhân Trần",
    };
  },

  async updateSettings(payload) {
    const st = await ensureState();
    if (payload.daily_new_goal !== undefined) st.settings.daily_new_goal = Number(payload.daily_new_goal);
    if (payload.reminder_times !== undefined) st.settings.reminder_times = payload.reminder_times;
    if (payload.notifications_enabled !== undefined) st.settings.notifications_enabled = Boolean(payload.notifications_enabled);
    if (payload.sound_enabled !== undefined) st.settings.sound_enabled = Boolean(payload.sound_enabled);
    if (payload.exam_date !== undefined) st.settings.exam_date = payload.exam_date;
    if (payload.gemini_model !== undefined) st.settings.gemini_model = payload.gemini_model;
    if (payload.gemini_api_key !== undefined && payload.gemini_api_key !== "__UNCHANGED__") {
      st.settings.gemini_api_key = payload.gemini_api_key.trim();
    }
    if (payload.gsheets_spreadsheet_id !== undefined) st.settings.gsheets_spreadsheet_id = payload.gsheets_spreadsheet_id;
    if (payload.user_name !== undefined) st.settings.user_name = payload.user_name;
    saveState();
    return this.getSettings();
  },

  async syncCalendar() {
    return {
      ok: true,
      message: "Đang chạy bản Web Static (GitHub Pages): 7 khung giờ Google Calendar IELTS đã được tích hợp sẵn. Để đồng bộ tự động qua CLI, chạy server FastAPI local.",
    };
  },

  async syncGSheets() {
    return {
      ok: false,
      message: "Trên bản Web Static (GitHub Pages), hãy bấm '⬇ CSV 570 từ (Google Sheets)' hoặc '⬇ CSV Daily Tracker' rồi mở trực tiếp trên Google Sheets nhé!",
    };
  },

  async downloadCsv(kind) {
    const st = await ensureState();
    if (kind === "vocab") {
      const rows = [
        ["ID", "Headword", "IPA", "POS", "Sublist", "Meaning (VI)", "Definition (EN)", "Related Forms", "Example (EN)", "Example (VI)", "Status", "Repetitions", "Interval (Days)", "Ease Factor", "Next Review", "First Learned Date", "Notes"],
        ...st.cards.map((c) => [
          c.id, c.headword, c.ipa, c.pos, c.sublist, c.meaning_vi, c.definition_en,
          (c.related_forms || []).join(", "), c.example_en, c.example_vi, c.status,
          c.repetitions, c.interval_days, c.ease_factor, c.next_review_at || "", c.first_learned_date || "", c.notes || ""
        ]),
      ];
      triggerCsvDownload("awl_vocab_progress.csv", rows);
    } else if (kind === "daily-tracker") {
      const goal = Number(st.settings.daily_new_goal || 3);
      const byDate = {};
      for (const l of st.review_logs) {
        if (!byDate[l.review_date]) byDate[l.review_date] = { newCnt: 0, revCnt: 0 };
        if (l.was_new) byDate[l.review_date].newCnt += 1;
        else byDate[l.review_date].revCnt += 1;
      }
      const rows = [
        ["Date", "New Words Learned", "Reviews Completed", "Total Actions", "Daily Goal Met", "Words Learned"],
        ...Object.entries(byDate)
          .sort((a, b) => b[0].localeCompare(a[0]))
          .map(([d, v]) => {
            const words = st.cards.filter((c) => c.first_learned_date === d).map((c) => c.headword).join(", ");
            return [d, v.newCnt, v.revCnt, v.newCnt + v.revCnt, v.newCnt >= goal ? "YES" : "NO", words];
          }),
      ];
      triggerCsvDownload("awl_daily_tracker.csv", rows);
    } else if (kind === "keywords") {
      const rows = [
        ["ID", "Source / Test", "Question Keyword", "Passage Paraphrase", "AWL / Note", "Created At"],
        ...st.keyword_conversions.map((k) => [k.id, k.source_test, k.question_keyword, k.passage_paraphrase, k.note || "", k.created_at]),
      ];
      triggerCsvDownload("ielts_keyword_conversion_table.csv", rows);
    }
  },
};
