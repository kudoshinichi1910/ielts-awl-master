/** Dashboard View: Daily 3-word goal ring, Google Calendar block, SRS alerts, Heatmap, Sublist grid */
import { api } from "../api.js";
import { esc } from "../app.js";
import { renderHeatmap, renderProgressRing } from "../charts.js";

export async function renderDashboardView(container, { navigate, showToast }) {
  const dash = await api.getDashboard();
  const { today, status_counts, upcoming_24h, streak, longest_streak, sublists, today_block, heatmap, latest_band, target_bands, milestones_done, milestones_total, has_gemini_key, user_name } = dash;

  const hm = renderHeatmap(heatmap, (dateStr) => {
    navigate("tracker");
    setTimeout(() => {
      const inp = document.getElementById("trackerDateInput");
      if (inp) {
        inp.value = dateStr;
        inp.dispatchEvent(new Event("change"));
      }
    }, 150);
  });

  const blockHtml = today_block
    ? `
      <div class="card">
        <div class="card-header">
          <span class="card-title">📅 Lịch Google Calendar hôm nay (${esc(today_block.day_label)})</span>
          <span class="badge badge-violet">${esc(today_block.start_time)} – ${esc(today_block.end_time)}</span>
        </div>
        <div style="font-weight: 700; font-size: 15px; margin-bottom: 6px;">${esc(today_block.title)}</div>
        <p style="font-size: 13.5px; color: var(--text-muted); margin-bottom: 12px;">${esc(today_block.description)}</p>
        <div class="chip-list">
          ${(today_block.skill_tags || []).map((t) => `<span class="badge badge-review">${esc(t)}</span>`).join("")}
        </div>
      </div>
    `
    : "";

  const wordsTodayChips = today.words_today.length
    ? today.words_today
        .map((w) => `<span class="badge badge-mastered">✓ ${esc(w.headword)} (${esc(w.meaning_vi)})</span>`)
        .join("")
    : `<span style="color: var(--text-soft); font-size: 13px;">Chưa học từ mới nào hôm nay — bắt đầu phiên 3 từ ngay!</span>`;

  container.innerHTML = `
    <div class="stack-lg">
      <!-- Hero -->
      <section class="hero-banner">
        <div>
          <div class="hero-kicker">IELTS Academic Command Center · ${esc(user_name)}</div>
          <h2 class="hero-title">
            ${today.goal_completed
              ? `Xuất sắc! Bạn đã hoàn thành ${today.new_learned_today}/${today.daily_new_goal} từ AWL hôm nay 🎉`
              : `Hôm nay: Chinh phục ${today.daily_new_goal} từ AWL mới & ôn ${today.due_count} thẻ đến hạn`}
          </h2>
          <p class="hero-desc">
            Mỗi ngày 3 từ học thuật (570 từ AWL ÷ 3 = 190 ngày) kết hợp Spaced Repetition SM-2 và bài tập ứng dụng IELTS ${has_gemini_key ? "bằng Gemini 4 AI" : "tự động"}.
          </p>
          <div class="hero-actions">
            <button class="hero-btn-light" id="dashStartCardsBtn">
              ${today.due_count > 0 || !today.goal_completed ? "🚀 Bắt đầu phiên học hôm nay" : "➕ Học thêm +3 từ mới"}
            </button>
            <button class="hero-btn-glass" id="dashStartQuizBtn">✨ Làm bài tập AI sau khi học</button>
            <button class="hero-btn-glass" id="dashOpenResourcesBtn">📚 Mở Kho đề Reading (399 đề)</button>
          </div>
        </div>
        ${renderProgressRing(today.new_learned_today, today.daily_new_goal)}
      </section>

      <!-- KPI Row -->
      <section class="grid-4">
        <div class="kpi-card">
          <span class="kpi-label">🔥 Chuỗi ngày học (Streak)</span>
          <span class="kpi-value">${streak} ngày</span>
          <span class="kpi-sub">Kỷ lục: ${longest_streak} ngày liên tiếp</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">⏰ Thẻ đến hạn ôn (SRS)</span>
          <span class="kpi-value" style="color: ${today.due_count > 0 ? "var(--amber)" : "var(--emerald)"}">${today.due_count}</span>
          <span class="kpi-sub">Sắp tới hạn 24h: ${upcoming_24h} thẻ</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">🧠 Tiến độ 570 từ AWL</span>
          <span class="kpi-value">${dash.total_cards - status_counts.new}/${dash.total_cards}</span>
          <span class="kpi-sub">Thành thạo: ${status_counts.mastered} · Đang ôn: ${status_counts.learning + status_counts.review}</span>
        </div>
        <div class="kpi-card">
          <span class="kpi-label">🎯 Mục tiêu Band IELTS</span>
          <span class="kpi-value">${latest_band ? latest_band.overall : 4.5} → ${target_bands.overall}+</span>
          <span class="kpi-sub">Lộ trình: ${milestones_done}/${milestones_total} tuần xong</span>
        </div>
      </section>

      <!-- Today words + Calendar block -->
      <section class="grid-2">
        <div class="card">
          <div class="card-header">
            <span class="card-title">📌 Từ vựng mục tiêu hôm nay (${today.date})</span>
            <button class="btn-secondary-sm" id="dashGoQuizTodayBtn">Tạo quiz cho từ hôm nay →</button>
          </div>
          <div class="chip-list" style="margin-bottom: 14px;">${wordsTodayChips}</div>
          <div style="font-size: 12.5px; color: var(--text-soft);">
            Tổng lượt ôn tập hôm nay: <strong>${today.reviews_today}</strong> lượt · Trạng thái: <strong>${today.goal_completed ? "Đã đạt KPI 3 từ/ngày ✅" : `Còn ${today.remaining_new_today} từ nữa`}</strong>
          </div>
        </div>
        ${blockHtml}
      </section>

      <!-- Heatmap -->
      <section class="card">
        <div class="card-header">
          <span class="card-title">🟩 Biểu đồ chuyên cần 12 tuần (Click vào từng ô để xem chi tiết)</span>
          <div style="display:flex; gap:10px; align-items:center; font-size:12px; color:var(--text-soft);">
            <span>Ít</span>
            <span class="heatmap-cell" style="width:14px;height:14px;"></span>
            <span class="heatmap-cell lvl-1" style="width:14px;height:14px;"></span>
            <span class="heatmap-cell lvl-2" style="width:14px;height:14px;"></span>
            <span class="heatmap-cell lvl-3" style="width:14px;height:14px;"></span>
            <span>Đạt 3 từ/ngày</span>
          </div>
        </div>
        ${hm.html}
      </section>

      <!-- 10 Sublists Overview -->
      <section class="card">
        <div class="card-header">
          <span class="card-title">📖 Tiến độ 10 Sublist Academic Word List (EAP Foundation)</span>
          <a href="https://www.eapfoundation.com/vocab/academic/awllists/" target="_blank" rel="noopener" class="btn-link">Xem gốc trên EAP Foundation ↗</a>
        </div>
        <div class="sublist-grid">
          ${sublists
            .map((s) => {
              const pct = s.total > 0 ? Math.round((s.learned / s.total) * 100) : 0;
              return `
                <div class="sublist-tile" data-sublist="${s.sublist}">
                  <div style="display:flex; justify-content:space-between; font-weight:700; font-size:13px; margin-bottom:6px;">
                    <span>Sublist ${s.sublist}</span>
                    <span>${s.learned}/${s.total}</span>
                  </div>
                  <div class="progress-bar-track">
                    <div class="progress-bar-fill" style="width:${pct}%"></div>
                  </div>
                  <div style="font-size:11px; color:var(--text-soft); margin-top:5px;">Mastered: ${s.mastered} · ${pct}%</div>
                </div>
              `;
            })
            .join("")}
        </div>
      </section>
    </div>
  `;

  hm.bind(container);

  document.getElementById("dashStartCardsBtn")?.addEventListener("click", () => {
    navigate("flashcards", { flashcardMode: "daily" });
  });
  document.getElementById("dashStartQuizBtn")?.addEventListener("click", () => {
    navigate("ai-quiz", { quizCardIds: today.words_today.map((w) => w.id) });
  });
  document.getElementById("dashGoQuizTodayBtn")?.addEventListener("click", () => {
    if (!today.words_today.length) {
      showToast("Hãy học ít nhất 1 từ mới hoặc vào AI Practice Lab để chọn từ mẫu.");
    }
    navigate("ai-quiz", { quizCardIds: today.words_today.map((w) => w.id) });
  });
  document.getElementById("dashOpenResourcesBtn")?.addEventListener("click", () => {
    navigate("resources");
  });
  container.querySelectorAll(".sublist-tile").forEach((tile) => {
    tile.addEventListener("click", () => {
      navigate("flashcards", {
        flashcardMode: "sublist",
        flashcardSublist: Number(tile.dataset.sublist),
      });
    });
  });
}
