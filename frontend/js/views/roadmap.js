/** IELTS 7.0+ Goal Breakdown, 4 Phases/45 Weeks, Band Tracker, Google Calendar & Keyword Conversion Table */
import { api } from "../api.js";
import { esc } from "../app.js";

export async function renderRoadmapView(container, { showToast }) {
  let openPhases = new Set([1]);
  let showBandForm = false;

  async function render() {
    const [roadmap, kwData] = await Promise.all([api.getRoadmap(), api.listKeywords()]);
    const { milestones, band_scores, calendar_blocks, target_bands, exam_date, awl_pacing } = roadmap;
    const latest = band_scores[band_scores.length - 1] || { listening: 4.5, reading: 4.5, writing: 4.0, speaking: 4.5, overall: 4.5 };

    // Group milestones by phase_num
    const phases = {};
    for (const m of milestones) {
      if (!phases[m.phase_num]) {
        phases[m.phase_num] = {
          num: m.phase_num,
          title: m.phase_title,
          dates: m.phase_dates,
          target: m.phase_band_target,
          items: [],
        };
      }
      phases[m.phase_num].items.push(m);
    }

    const totalDone = milestones.filter((m) => m.is_completed).length;

    const skills = [
      ["Listening", latest.listening, target_bands.listening],
      ["Reading", latest.reading, target_bands.reading],
      ["Writing", latest.writing, target_bands.writing],
      ["Speaking", latest.speaking, target_bands.speaking],
    ];

    container.innerHTML = `
      <div class="stack-lg">
        <!-- Goal Breakdown Header -->
        <section class="grid-2">
          <div class="card">
            <div class="card-header">
              <div>
                <span class="card-title">🎯 Chia nhỏ Mục tiêu IELTS ${target_bands.overall}+ (Thi cuối T8/2027)</span>
                <p style="font-size:12.5px; color:var(--text-soft);">Từ Google Doc: Lộ trình Tổng thể 11 Tháng (AI Engineer & Apply Lab GenAI)</p>
              </div>
              <button class="btn-secondary-sm" id="rmToggleBandBtn">${showBandForm ? "Đóng" : "+ Cập nhật Mock Test"}</button>
            </div>

            ${showBandForm ? `
              <form id="rmBandForm" class="form-stack" style="margin-bottom:16px; padding:12px; border-radius:10px; background:var(--surface-2);">
                <div class="form-row-2">
                  <label class="field"><span>Ngày thi thử</span><input type="date" id="bsDate" value="${new Date().toISOString().slice(0,10)}" required /></label>
                  <label class="field"><span>Ghi chú (Cam mấy / Nguồn)</span><input type="text" id="bsNote" placeholder="Cam 17 Test 1" /></label>
                </div>
                <div class="grid-4">
                  <label class="field"><span>Listening</span><input type="number" step="0.5" min="0" max="9" id="bsL" value="${latest.listening}" required /></label>
                  <label class="field"><span>Reading</span><input type="number" step="0.5" min="0" max="9" id="bsR" value="${latest.reading}" required /></label>
                  <label class="field"><span>Writing</span><input type="number" step="0.5" min="0" max="9" id="bsW" value="${latest.writing}" required /></label>
                  <label class="field"><span>Speaking</span><input type="number" step="0.5" min="0" max="9" id="bsS" value="${latest.speaking}" required /></label>
                </div>
                <button type="submit" class="btn-primary-sm">Lưu kết quả Mock Test</button>
              </form>
            ` : ""}

            <div class="stack-sm">
              ${skills.map(([name, cur, tgt]) => {
                const pct = Math.min(100, Math.round((cur / tgt) * 100));
                const gap = Math.max(0, (tgt - cur).toFixed(1));
                return `
                  <div>
                    <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:600; margin-bottom:4px;">
                      <span>${name}</span>
                      <span>Hiện tại: <strong>${cur}</strong> / Mục tiêu: <strong>${tgt}</strong> ${gap > 0 ? `(còn +${gap})` : "✅"}</span>
                    </div>
                    <div class="progress-bar-track"><div class="progress-bar-fill" style="width:${pct}%"></div></div>
                  </div>
                `;
              }).join("")}
            </div>
          </div>

          <!-- AWL Pacing Calculator -->
          <div class="card">
            <div class="card-header">
              <span class="card-title">📐 Chia nhỏ mục tiêu AWL (${awl_pacing.daily_goal} từ/ngày)</span>
              <span class="badge badge-mastered">${awl_pacing.learned_total} / ${awl_pacing.learned_total + awl_pacing.remaining_new} từ</span>
            </div>
            <div class="stack-sm" style="font-size:13.5px;">
              <div style="padding:10px 12px; border-radius:10px; background:var(--surface-2);">
                <strong>Tốc độ hiện tại:</strong> ${awl_pacing.daily_goal} từ mới/ngày → Cần thêm <strong>${awl_pacing.days_needed} ngày</strong> để hoàn tất trọn bộ 570 từ AWL.
              </div>
              <div style="padding:10px 12px; border-radius:10px; background:var(--primary-soft); color:var(--primary);">
                <strong>Ngày cán đích 570 từ dự kiến:</strong> ${esc(awl_pacing.projected_finish_date)} (trước kỳ thi chính thức ${esc(exam_date)}!).
              </div>
              <div style="padding:10px 12px; border-radius:10px; background:var(--emerald-soft); color:var(--emerald);">
                <strong>Tiến độ lộ trình 45 tuần:</strong> Đã hoàn thành ${totalDone}/${milestones.length} cột mốc tuần (${Math.round((totalDone / Math.max(1, milestones.length)) * 100)}%).
              </div>
            </div>
          </div>
        </section>

        <!-- Google Calendar Weekly Schedule -->
        <section class="card">
          <div class="card-header">
            <div>
              <span class="card-title">📅 Thời khóa biểu Tự học IELTS từ Google Calendar</span>
              <p style="font-size:12.5px; color:var(--text-soft);">Lấy trực tiếp từ các Deep Work Block 3 trên lịch Google Calendar của bạn</p>
            </div>
            <button class="btn-secondary-sm" id="rmSyncCalBtn">🔄 Đồng bộ lại Google Calendar</button>
          </div>
          <div class="grid-4" style="grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));">
            ${calendar_blocks.map((b) => `
              <div style="padding:12px; border-radius:12px; background:var(--surface-2); border:1px solid var(--border);">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                  <strong>${esc(b.day_label)}</strong>
                  <span class="mono" style="font-size:11.5px; color:var(--primary); font-weight:700;">${esc(b.start_time)}–${esc(b.end_time)}</span>
                </div>
                <div style="font-size:13px; font-weight:700; margin-bottom:4px;">${esc(b.title)}</div>
                <p style="font-size:12px; color:var(--text-muted);">${esc(b.description)}</p>
              </div>
            `).join("")}
          </div>
        </section>

        <!-- 4 Phases & 45 Weekly Milestones -->
        <section class="stack-md">
          <h2 class="card-title">🗺️ Chia nhỏ Mục tiêu theo 4 Giai đoạn & Từng tuần (11/2026 – 10/2027)</h2>
          ${Object.values(phases).map((ph) => {
            const isOpen = openPhases.has(ph.num);
            const doneCount = ph.items.filter((x) => x.is_completed).length;
            return `
              <div class="phase-card">
                <button type="button" class="phase-header" data-phase="${ph.num}">
                  <div>
                    <div style="font-weight:800; font-size:15px;">${esc(ph.title)} <span class="badge badge-violet" style="margin-left:8px;">${esc(ph.target)}</span></div>
                    <div style="font-size:12px; color:var(--text-soft); margin-top:2px;">${esc(ph.dates)}</div>
                  </div>
                  <div style="display:flex; align-items:center; gap:12px;">
                    <span class="badge ${doneCount === ph.items.length ? "badge-mastered" : "badge-review"}">${doneCount}/${ph.items.length} tuần</span>
                    <span>${isOpen ? "▲" : "▼"}</span>
                  </div>
                </button>
                ${isOpen ? `
                  <div>
                    ${ph.items.map((m) => `
                      <label class="milestone-row ${m.is_completed ? "done" : ""}">
                        <input type="checkbox" class="rm-milestone-cb" data-id="${m.id}" ${m.is_completed ? "checked" : ""} style="width:17px; height:17px; margin-top:3px; cursor:pointer;" />
                        <div style="flex:1;">
                          <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
                            <strong>${esc(m.week_label)}</strong>
                            <span class="badge badge-new">${esc(m.month_label)}</span>
                          </div>
                          <div style="font-size:13.5px; margin-top:4px;"><strong>IELTS:</strong> ${esc(m.ielts_task)}</div>
                          ${m.supporting_context ? `<div style="font-size:12px; color:var(--text-soft); margin-top:2px;">${esc(m.supporting_context)}</div>` : ""}
                        </div>
                      </label>
                    `).join("")}
                  </div>
                ` : ""}
              </div>
            `;
          }).join("")}
        </section>

        <!-- Keyword Conversion Table -->
        <section class="card">
          <div class="card-header">
            <div>
              <span class="card-title">🔑 IELTS Reading Keyword Conversion Table (Bảng Paraphrase)</span>
              <p style="font-size:12.5px; color:var(--text-soft);">Ghi lại các cặp từ khóa Câu hỏi ↔ Bài đọc mỗi khi chữa đề Cambridge (đúng theo Deep Work Block 3)</p>
            </div>
            <button type="button" class="btn-secondary-sm" id="rmExportKwBtn">⬇ Xuất CSV Paraphrase</button>
          </div>

          <form id="kwForm" class="toolbar" style="margin-bottom:14px;">
            <input type="text" id="kwSource" placeholder="Nguồn (vd: Cam 18 Test 1)" style="max-width:190px;" required />
            <input type="text" id="kwQuestion" placeholder="Từ khóa trong câu hỏi" style="flex:1; min-width:170px;" required />
            <input type="text" id="kwPassage" placeholder="Paraphrase trong bài đọc" style="flex:1; min-width:170px;" required />
            <input type="text" id="kwNote" placeholder="Từ AWL / Ghi chú" style="max-width:200px;" />
            <button type="submit" class="btn-primary-sm">+ Thêm cặp</button>
          </form>

          <div class="table-wrap">
            <table>
              <thead><tr><th>Nguồn</th><th>Keyword (Câu hỏi)</th><th>Paraphrase (Passage)</th><th>Ghi chú AWL</th><th></th></tr></thead>
              <tbody>
                ${kwData.items.map((k) => `
                  <tr>
                    <td><span class="badge badge-new">${esc(k.source_test)}</span></td>
                    <td><strong>${esc(k.question_keyword)}</strong></td>
                    <td style="color:var(--primary); font-weight:600;">${esc(k.passage_paraphrase)}</td>
                    <td style="font-size:12.5px; color:var(--text-soft);">${esc(k.note)}</td>
                    <td><button type="button" class="btn-xs kw-del" data-id="${k.id}">🗑</button></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    `;

    document.getElementById("rmExportKwBtn")?.addEventListener("click", () => api.downloadCsv("keywords"));

    document.getElementById("rmToggleBandBtn")?.addEventListener("click", () => {
      showBandForm = !showBandForm;
      render();
    });

    document.getElementById("rmBandForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api.addBandScore({
          recorded_date: document.getElementById("bsDate").value,
          note: document.getElementById("bsNote").value,
          listening: Number(document.getElementById("bsL").value),
          reading: Number(document.getElementById("bsR").value),
          writing: Number(document.getElementById("bsW").value),
          speaking: Number(document.getElementById("bsS").value),
        });
        showToast("Đã cập nhật điểm IELTS Mock Test!", "success");
        showBandForm = false;
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.getElementById("rmSyncCalBtn")?.addEventListener("click", async () => {
      try {
        const res = await api.syncCalendar();
        showToast(res.message, res.ok ? "success" : "error");
        if (res.ok) render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    container.querySelectorAll(".phase-header").forEach((btn) => {
      btn.addEventListener("click", () => {
        const num = Number(btn.dataset.phase);
        if (openPhases.has(num)) openPhases.delete(num);
        else openPhases.add(num);
        render();
      });
    });

    container.querySelectorAll(".rm-milestone-cb").forEach((cb) => {
      cb.addEventListener("change", async () => {
        try {
          await api.toggleMilestone(Number(cb.dataset.id), cb.checked);
          render();
        } catch (err) {
          showToast(err.message, "error");
        }
      });
    });

    document.getElementById("kwForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api.createKeyword({
          source_test: document.getElementById("kwSource").value,
          question_keyword: document.getElementById("kwQuestion").value,
          passage_paraphrase: document.getElementById("kwPassage").value,
          note: document.getElementById("kwNote").value,
        });
        showToast("Đã thêm vào Keyword Conversion Table!", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    container.querySelectorAll(".kw-del").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await api.deleteKeyword(Number(btn.dataset.id));
        render();
      });
    });
  }

  render();
}
