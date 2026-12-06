/** Daily 3-Word Tracker, 30-Day Activity Chart, 570 AWL Word Bank & Google Sheets/CSV Export */
import { api } from "../api.js";
import { esc, speakWord } from "../app.js";
import { render30DayChart } from "../charts.js";

export async function renderTrackerView(container, { showToast }) {
  let selectedDate = "";
  let search = "";
  let sublistFilter = "";
  let statusFilter = "";
  let page = 1;
  let showAddForm = false;

  async function render() {
    const [dash, history, wordsPage] = await Promise.all([
      api.getDashboard(),
      api.getTrackerHistory(selectedDate),
      api.listWords({ search, sublist: sublistFilter, status: statusFilter, page, limit: 30 }),
    ]);
    selectedDate = history.selected_date;
    const totalPages = Math.max(1, Math.ceil(wordsPage.total / wordsPage.limit));

    const statusBadge = (st) => {
      const map = {
        new: ["badge-new", "Mới"],
        learning: ["badge-learning", "Đang học"],
        review: ["badge-review", "Đang ôn"],
        mastered: ["badge-mastered", "Thành thạo"],
      };
      const [cls, lbl] = map[st] || map.new;
      return `<span class="badge ${cls}">${lbl}</span>`;
    };

    container.innerHTML = `
      <div class="stack-lg">
        <!-- Daily KPI + Export Bar -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">🔥 Daily Tracker — Kỷ luật ${dash.today.daily_new_goal} từ AWL mỗi ngày</h2>
              <p style="font-size:13px; color:var(--text-soft);">
                Tỷ lệ nhớ (Retention): <strong>${history.retention_rate}%</strong> · Tổng lượt ôn toàn thời gian: <strong>${history.total_reviews_all_time}</strong>
              </p>
            </div>
            <div class="toolbar">
              <button type="button" class="btn-secondary-sm" id="trCsvTrackerBtn">⬇ CSV Daily Tracker</button>
              <button type="button" class="btn-secondary-sm" id="trCsvVocabBtn">⬇ CSV 570 từ (Google Sheets)</button>
              <button class="btn-primary-sm" id="trSyncSheetsBtn">📊 Đồng bộ Google Sheets</button>
            </div>
          </div>

          ${render30DayChart(dash.chart_30, dash.today.daily_new_goal)}
        </section>

        <!-- Selected Date Detail -->
        <section class="grid-2">
          <div class="card">
            <div class="card-header">
              <span class="card-title">📅 Nhật ký ngày ${esc(history.selected_date)}</span>
              <input type="date" id="trackerDateInput" value="${esc(history.selected_date)}" style="width:auto;" />
            </div>
            <div style="font-size:13.5px; margin-bottom:10px;">
              Từ mới đã nạp: <strong>${history.learned_on_date.length}/${history.daily_new_goal}</strong> · Tổng thao tác ôn: <strong>${history.logs_on_date.length}</strong>
            </div>
            <div class="stack-sm">
              ${history.learned_on_date.length
                ? history.learned_on_date.map((w) => `
                  <div style="padding:10px 12px; border-radius:10px; background:var(--surface-2); display:flex; justify-content:space-between; align-items:center;">
                    <div>
                      <strong>${esc(w.headword)}</strong> <span class="mono" style="font-size:12px; color:var(--text-soft);">${esc(w.ipa)}</span>
                      <div style="font-size:12.5px; color:var(--text-muted);">${esc(w.meaning_vi)}</div>
                    </div>
                    ${statusBadge(w.status)}
                  </div>
                `).join("")
                : `<p style="font-size:13px; color:var(--text-soft);">Không có từ mới nào được học vào ngày ${esc(history.selected_date)}.</p>`}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <span class="card-title">➕ Thêm từ vựng IELTS riêng (Custom Card)</span>
              <button class="btn-secondary-sm" id="trToggleAddBtn">${showAddForm ? "Thu gọn" : "Mở form thêm từ"}</button>
            </div>
            ${showAddForm ? `
              <form id="trAddWordForm" class="form-stack">
                <div class="form-row-2">
                  <input type="text" id="newHw" placeholder="Từ vựng (vd: ubiquitous)" required />
                  <input type="text" id="newPos" placeholder="Từ loại (vd: adj.)" />
                </div>
                <div class="form-row-2">
                  <input type="text" id="newIpa" placeholder="IPA (vd: /juːˈbɪk.wɪ.təs/)" />
                  <input type="text" id="newMeaning" placeholder="Nghĩa tiếng Việt *" required />
                </div>
                <input type="text" id="newDef" placeholder="Định nghĩa tiếng Anh (tuỳ chọn)" />
                <input type="text" id="newExEn" placeholder="Câu ví dụ tiếng Anh" />
                <input type="text" id="newExVi" placeholder="Dịch câu ví dụ tiếng Việt" />
                <button type="submit" class="btn-primary-sm">Lưu vào kho Flashcard SM-2</button>
              </form>
            ` : `<p style="font-size:13px; color:var(--text-muted);">Ngoài 570 từ Academic Word List chuẩn từ Anki CSV, bạn có thể thêm từ vựng mới gặp trong đề Reading/Listening để đưa vào hàng đợi Spaced Repetition.</p>`}
          </div>
        </section>

        <!-- Full 570 AWL Explorer -->
        <section class="card">
          <div class="card-header">
            <span class="card-title">📖 Kho 570 từ Academic Word List (${wordsPage.total} từ phù hợp)</span>
          </div>
          <div class="toolbar" style="margin-bottom:14px;">
            <input type="text" id="trSearchInput" placeholder="Tìm theo từ, nghĩa tiếng Việt, họ từ..." value="${esc(search)}" style="flex:1; min-width:220px;" />
            <select id="trSublistFilter" style="width:auto;">
              <option value="">Tất cả Sublist</option>
              ${[1,2,3,4,5,6,7,8,9,10].map((n) => `<option value="${n}" ${sublistFilter === String(n) ? "selected" : ""}>Sublist ${n}</option>`).join("")}
              <option value="0" ${sublistFilter === "0" ? "selected" : ""}>Từ tự thêm</option>
            </select>
            <select id="trStatusFilter" style="width:auto;">
              <option value="">Tất cả trạng thái</option>
              <option value="new" ${statusFilter === "new" ? "selected" : ""}>Mới</option>
              <option value="learning" ${statusFilter === "learning" ? "selected" : ""}>Đang học</option>
              <option value="review" ${statusFilter === "review" ? "selected" : ""}>Đang ôn SRS</option>
              <option value="mastered" ${statusFilter === "mastered" ? "selected" : ""}>Thành thạo</option>
            </select>
          </div>

          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Từ vựng</th>
                  <th>Sublist</th>
                  <th>Nghĩa & Định nghĩa</th>
                  <th>Trạng thái</th>
                  <th>Ôn kế tiếp</th>
                </tr>
              </thead>
              <tbody>
                ${wordsPage.items.map((w) => `
                  <tr>
                    <td>
                      <div style="display:flex; align-items:center; gap:6px;">
                        <strong>${esc(w.headword)}</strong>
                        <button type="button" class="btn-xs tr-speak" data-word="${esc(w.headword)}" title="Nghe phát âm">🔊</button>
                      </div>
                      <div class="mono" style="font-size:11.5px; color:var(--text-soft);">${esc(w.ipa)} · <i>${esc(w.pos)}</i></div>
                    </td>
                    <td><span class="badge badge-violet">${w.sublist ? `Sub ${w.sublist}` : "Custom"}</span></td>
                    <td>
                      <div style="font-weight:600;">${esc(w.meaning_vi)}</div>
                      <div style="font-size:12px; color:var(--text-soft);">${esc(w.definition_en)}</div>
                    </td>
                    <td>${statusBadge(w.status)}</td>
                    <td style="font-size:12px; color:var(--text-soft);">
                      ${w.next_review_at ? esc(w.next_review_at.slice(0, 16).replace("T", " ")) : "Chưa học"}
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>

          <div class="toolbar" style="justify-content:space-between; margin-top:14px;">
            <span style="font-size:12.5px; color:var(--text-soft);">Trang ${page} / ${totalPages}</span>
            <div class="toolbar">
              <button class="btn-secondary-sm" id="trPrevPage" ${page <= 1 ? "disabled" : ""}>← Trước</button>
              <button class="btn-secondary-sm" id="trNextPage" ${page >= totalPages ? "disabled" : ""}>Sau →</button>
            </div>
          </div>
        </section>
      </div>
    `;

    document.getElementById("trackerDateInput")?.addEventListener("change", (e) => {
      selectedDate = e.target.value;
      render();
    });

    document.getElementById("trCsvTrackerBtn")?.addEventListener("click", () => api.downloadCsv("daily-tracker"));
    document.getElementById("trCsvVocabBtn")?.addEventListener("click", () => api.downloadCsv("vocab"));
    document.getElementById("trSyncSheetsBtn")?.addEventListener("click", async () => {
      try {
        const res = await api.syncGSheets();
        showToast(res.message, res.ok ? "success" : "error");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.getElementById("trToggleAddBtn")?.addEventListener("click", () => {
      showAddForm = !showAddForm;
      render();
    });

    document.getElementById("trAddWordForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api.createWord({
          headword: document.getElementById("newHw").value,
          pos: document.getElementById("newPos").value,
          ipa: document.getElementById("newIpa").value,
          meaning_vi: document.getElementById("newMeaning").value,
          definition_en: document.getElementById("newDef").value,
          example_en: document.getElementById("newExEn").value,
          example_vi: document.getElementById("newExVi").value,
          sublist: 0,
        });
        showToast("Đã thêm từ vựng mới vào kho flashcard!", "success");
        showAddForm = false;
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    let searchTimer = null;
    document.getElementById("trSearchInput")?.addEventListener("input", (e) => {
      search = e.target.value;
      const pos = e.target.selectionStart;
      page = 1;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        await render();
        const inp = document.getElementById("trSearchInput");
        if (inp) {
          inp.focus();
          if (typeof pos === "number") inp.setSelectionRange(pos, pos);
        }
      }, 260);
    });
    document.getElementById("trSublistFilter")?.addEventListener("change", (e) => {
      sublistFilter = e.target.value;
      page = 1;
      render();
    });
    document.getElementById("trStatusFilter")?.addEventListener("change", (e) => {
      statusFilter = e.target.value;
      page = 1;
      render();
    });
    document.getElementById("trPrevPage")?.addEventListener("click", () => {
      if (page > 1) { page -= 1; render(); }
    });
    document.getElementById("trNextPage")?.addEventListener("click", () => {
      if (page < totalPages) { page += 1; render(); }
    });
    container.querySelectorAll(".tr-speak").forEach((btn) => {
      btn.addEventListener("click", () => speakWord(btn.dataset.word));
    });
  }

  render();
}
