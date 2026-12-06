/** IELTS Resource Hub: Drive, IELTS Fighter (7 courses), 399 Reading Tests, Curated Online & Chrome Bookmarks Importer */
import { api } from "../api.js";
import { esc } from "../app.js";

export async function renderResourcesView(container, { showToast }) {
  let category = "";
  let subCategory = "";
  let search = "";
  let favoriteOnly = false;
  let page = 1;
  let showAddForm = false;

  async function render() {
    const data = await api.listResources({
      category,
      sub_category: subCategory,
      search,
      favorite: favoriteOnly ? "true" : "",
      page,
      limit: 36,
    });
    const counts = data.category_counts || {};
    const totalAll = Object.values(counts).reduce((a, b) => a + b, 0);
    const totalPages = Math.max(1, Math.ceil(data.total / data.limit));

    const tabs = [
      ["", `Tất cả (${totalAll})`],
      ["drive", `Google Drive (${counts.drive || 0})`],
      ["ielts_fighter", `IELTS Fighter 7.0 (${counts.ielts_fighter || 0})`],
      ["reading_bank", `Kho Đề Reading (${counts.reading_bank || 0})`],
      ["online", `Nguồn Online & EAP (${counts.online || 0})`],
      ["chrome_bookmark", `Chrome Bookmarks (${counts.chrome_bookmark || 0})`],
    ];

    const catBadge = (c) => {
      const map = {
        drive: ["badge-violet", "Drive của tôi"],
        ielts_fighter: ["badge-review", "IELTS Fighter"],
        reading_bank: ["badge-mastered", "Đề Reading"],
        online: ["badge-learning", "Online / EAP"],
        chrome_bookmark: ["badge-rose", "Chrome Bookmark"],
      };
      const [cls, lbl] = map[c] || ["badge-new", c];
      return `<span class="badge ${cls}">${lbl}</span>`;
    };

    container.innerHTML = `
      <div class="stack-lg">
        <!-- Chrome Bookmarks Importer Banner -->
        <section class="card" style="border-color: var(--primary); background: linear-gradient(to right, var(--surface), var(--primary-soft));">
          <div class="grid-2" style="align-items:center;">
            <div>
              <h2 class="card-title">🔖 Nhập Bookmark thư mục "English" từ Google Chrome</h2>
              <p style="font-size:13px; color:var(--text-muted); margin-top:6px;">
                Vì macOS bảo vệ thư mục cấu hình Chrome khỏi truy cập tự động, bạn chỉ cần 5 giây xuất bookmark từ Chrome:
                <strong>1)</strong> Mở <code>chrome://bookmarks</code> → <strong>2)</strong> Nhấn <strong>⋮</strong> (góc phải) chọn <strong>Export bookmarks</strong> → <strong>3)</strong> Kéo thả file <code>.html</code> vào đây (hệ thống tự lọc riêng thư mục <strong>English / IELTS</strong>).
              </p>
              <label class="checkbox-field" style="margin-top:10px;">
                <input type="checkbox" id="bmEnglishOnly" checked />
                <span>Chỉ lọc các bookmark nằm trong thư mục English / IELTS / Vocab</span>
              </label>
            </div>
            <div>
              <div class="dropzone" id="bmDropzone">
                <div style="font-size:24px; margin-bottom:4px;">📥</div>
                <strong>Kéo thả file Bookmarks (.html hoặc .json) vào đây</strong>
                <div style="font-size:12px; color:var(--text-soft); margin-top:4px;">Hoặc bấm để chọn file từ máy tính</div>
                <input type="file" id="bmFileInput" accept=".html,.htm,.json" hidden />
              </div>
            </div>
          </div>
        </section>

        <!-- Category Tabs & Search -->
        <section class="card stack-md">
          <div class="filter-pills">
            ${tabs.map(([key, label]) => `
              <button class="filter-pill ${category === key ? "active" : ""}" data-cat="${key}">${label}</button>
            `).join("")}
          </div>

          <div class="toolbar">
            <input type="text" id="resSearchInput" placeholder="Tìm tên bài đọc, chủ điểm IELTS, tài liệu..." value="${esc(search)}" style="flex:1; min-width:220px;" />
            <select id="resSubcatSelect" style="width:auto; max-width:220px;">
              <option value="">Tất cả nhóm mục</option>
              ${(data.sub_categories || []).map((sc) => `<option value="${esc(sc)}" ${subCategory === sc ? "selected" : ""}>${esc(sc)}</option>`).join("")}
            </select>
            <button class="btn-secondary-sm ${favoriteOnly ? "active" : ""}" id="resFavFilterBtn">${favoriteOnly ? "⭐ Đang lọc Yêu thích" : "☆ Yêu thích"}</button>
            <button class="btn-primary-sm" id="resToggleAddBtn">+ Thêm tài liệu</button>
          </div>

          ${showAddForm ? `
            <form id="resAddForm" class="form-stack" style="padding:14px; border-radius:12px; background:var(--surface-2);">
              <div class="form-row-2">
                <input type="text" id="resNewTitle" placeholder="Tên tài liệu / Đề thi *" required />
                <input type="url" id="resNewUrl" placeholder="https://..." required />
              </div>
              <div class="form-row-2">
                <select id="resNewCat">
                  <option value="online">Nguồn Online</option>
                  <option value="drive">Google Drive</option>
                  <option value="reading_bank">Đề thi IELTS</option>
                  <option value="chrome_bookmark">Bookmark</option>
                </select>
                <input type="text" id="resNewSub" placeholder="Nhóm (vd: Writing Task 2)" value="Tự thêm" />
              </div>
              <input type="text" id="resNewDesc" placeholder="Mô tả ngắn..." />
              <button type="submit" class="btn-primary-sm">Lưu tài liệu</button>
            </form>
          ` : ""}
        </section>

        <!-- Resource Cards Grid -->
        <section class="grid-3">
          ${data.items.length
            ? data.items.map((item) => `
              <article class="card" style="display:flex; flex-direction:column; justify-content:space-between; gap:12px;">
                <div>
                  <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; margin-bottom:8px;">
                    <div class="chip-list">
                      ${catBadge(item.category)}
                      ${item.sub_category ? `<span class="badge badge-new">${esc(item.sub_category)}</span>` : ""}
                    </div>
                    <button type="button" class="btn-xs res-fav-btn" data-id="${item.id}" data-fav="${item.is_favorite ? 1 : 0}" title="Yêu thích">
                      ${item.is_favorite ? "⭐" : "☆"}
                    </button>
                  </div>
                  <h3 style="font-size:14.5px; font-weight:700; line-height:1.4; margin-bottom:6px;">
                    <a href="${esc(item.url)}" target="_blank" rel="noopener">${esc(item.title)} ↗</a>
                  </h3>
                  <p style="font-size:12.5px; color:var(--text-muted);">${esc(item.description || "")}</p>
                </div>

                <div style="display:flex; flex-direction:column; gap:8px;">
                  ${(item.extra_links || []).length ? `
                    <div class="chip-list">
                      ${item.extra_links.map((lk) => `
                        <a href="${esc(lk.url)}" target="_blank" rel="noopener" class="btn-xs">${esc(lk.label)} ↗</a>
                      `).join("")}
                    </div>
                  ` : ""}
                  <div style="display:flex; justify-content:space-between; align-items:center; padding-top:8px; border-top:1px solid var(--border);">
                    <select class="res-status-sel" data-id="${item.id}" style="width:auto; padding:4px 8px; font-size:12px;">
                      <option value="todo" ${item.status === "todo" ? "selected" : ""}>📌 Chưa học</option>
                      <option value="in_progress" ${item.status === "in_progress" ? "selected" : ""}>⏳ Đang luyện</option>
                      <option value="done" ${item.status === "done" ? "selected" : ""}>✅ Đã xong</option>
                    </select>
                    <a href="${esc(item.url)}" target="_blank" rel="noopener" class="btn-secondary-sm">Mở ngay ↗</a>
                  </div>
                </div>
              </article>
            `).join("")
            : `<div class="card" style="grid-column: 1 / -1; text-align:center; padding:32px;">Không tìm thấy tài liệu nào khớp bộ lọc.</div>`
          }
        </section>

        <!-- Pagination -->
        <div class="toolbar" style="justify-content:space-between;">
          <span style="font-size:13px; color:var(--text-soft);">Hiển thị trang ${page} / ${totalPages} (Tổng: ${data.total} tài liệu)</span>
          <div class="toolbar">
            <button class="btn-secondary-sm" id="resPrevBtn" ${page <= 1 ? "disabled" : ""}>← Trang trước</button>
            <button class="btn-secondary-sm" id="resNextBtn" ${page >= totalPages ? "disabled" : ""}>Trang sau →</button>
          </div>
        </div>
      </div>
    `;

    // Bookmark importer binding
    const dropzone = document.getElementById("bmDropzone");
    const fileInput = document.getElementById("bmFileInput");
    async function handleFileUpload(file) {
      if (!file) return;
      const englishOnly = document.getElementById("bmEnglishOnly")?.checked ?? true;
      try {
        const res = await api.importChromeBookmarks(file, englishOnly);
        showToast(`Đã nhập ${res.imported} bookmark mới (bỏ qua ${res.skipped} trùng lặp)!`, "success");
        category = "chrome_bookmark";
        subCategory = "";
        page = 1;
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    }
    dropzone?.addEventListener("click", () => fileInput?.click());
    fileInput?.addEventListener("change", (e) => handleFileUpload(e.target.files[0]));
    dropzone?.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("dragover");
    });
    dropzone?.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
    dropzone?.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("dragover");
      handleFileUpload(e.dataTransfer.files[0]);
    });

    // Filters
    container.querySelectorAll(".filter-pill[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        category = btn.dataset.cat;
        subCategory = "";
        page = 1;
        render();
      });
    });

    let searchTimer = null;
    document.getElementById("resSearchInput")?.addEventListener("input", (e) => {
      search = e.target.value;
      const pos = e.target.selectionStart;
      page = 1;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(async () => {
        await render();
        const inp = document.getElementById("resSearchInput");
        if (inp) {
          inp.focus();
          if (typeof pos === "number") inp.setSelectionRange(pos, pos);
        }
      }, 260);
    });
    document.getElementById("resSubcatSelect")?.addEventListener("change", (e) => {
      subCategory = e.target.value;
      page = 1;
      render();
    });
    document.getElementById("resFavFilterBtn")?.addEventListener("click", () => {
      favoriteOnly = !favoriteOnly;
      page = 1;
      render();
    });
    document.getElementById("resToggleAddBtn")?.addEventListener("click", () => {
      showAddForm = !showAddForm;
      render();
    });

    document.getElementById("resAddForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await api.createResource({
          title: document.getElementById("resNewTitle").value,
          url: document.getElementById("resNewUrl").value,
          category: document.getElementById("resNewCat").value,
          sub_category: document.getElementById("resNewSub").value,
          description: document.getElementById("resNewDesc").value,
        });
        showToast("Đã thêm tài liệu mới!", "success");
        showAddForm = false;
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    container.querySelectorAll(".res-fav-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const cur = btn.dataset.fav === "1";
        await api.updateResource(Number(btn.dataset.id), { is_favorite: !cur });
        render();
      });
    });

    container.querySelectorAll(".res-status-sel").forEach((sel) => {
      sel.addEventListener("change", async () => {
        await api.updateResource(Number(sel.dataset.id), { status: sel.value });
        showToast("Đã cập nhật tiến độ tài liệu.");
      });
    });

    document.getElementById("resPrevBtn")?.addEventListener("click", () => {
      if (page > 1) { page -= 1; render(); }
    });
    document.getElementById("resNextBtn")?.addEventListener("click", () => {
      if (page < totalPages) { page += 1; render(); }
    });
  }

  render();
}
