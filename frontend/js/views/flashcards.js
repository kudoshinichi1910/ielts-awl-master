/** 3D Flashcard Studio + SM-2 Spaced Repetition + TTS Pronunciation + Post-Study AI Trigger */
import { api } from "../api.js";
import { appState, esc, highlightWord, speakWord } from "../app.js";

let activeKeyHandler = null;

export async function renderFlashcardsView(container, { navigate, showToast, updateSidebarStats, refreshNotifications }) {
  if (activeKeyHandler) {
    document.removeEventListener("keydown", activeKeyHandler);
    activeKeyHandler = null;
  }

  let mode = appState.flashcardMode || "daily";
  let sublist = appState.flashcardSublist || 1;
  let extraNew = 0;
  let queueData = await api.getQueue(mode, sublist, extraNew);
  let idx = 0;
  let isFlipped = false;

  async function reloadQueue() {
    queueData = await api.getQueue(mode, sublist, extraNew);
    idx = 0;
    isFlipped = false;
    render();
  }

  function render() {
    const queue = queueData.queue || [];
    const today = queueData.today;
    const current = queue[idx];

    const headerControls = `
      <div class="card">
        <div class="toolbar" style="justify-content: space-between;">
          <div class="filter-pills">
            <button class="filter-pill ${mode === "daily" ? "active" : ""}" data-mode="daily">
              🎯 Phiên hôm nay (${today.new_learned_today}/${today.daily_new_goal} mới · ${queueData.due_count} ôn)
            </button>
            <button class="filter-pill ${mode === "review" ? "active" : ""}" data-mode="review">
              ⏰ Chỉ ôn đến hạn (${queueData.due_count})
            </button>
            <button class="filter-pill ${mode === "sublist" ? "active" : ""}" data-mode="sublist">
              📚 Học theo Sublist
            </button>
          </div>
          <div class="toolbar">
            ${mode === "sublist" ? `
              <select id="fcSublistSelect" style="width: auto;">
                ${[1,2,3,4,5,6,7,8,9,10].map((n) => `<option value="${n}" ${sublist === n ? "selected" : ""}>Sublist ${n}</option>`).join("")}
                <option value="0" ${sublist === 0 ? "selected" : ""}>Từ tự thêm</option>
              </select>
            ` : ""}
            <button class="btn-secondary-sm" id="fcAddExtraBtn">➕ Học thêm +3 từ mới</button>
          </div>
        </div>
      </div>
    `;

    if (!current) {
      container.innerHTML = `
        <div class="stack-lg">
          ${headerControls}
          <div class="card" style="text-align:center; padding: 42px 24px;">
            <div style="font-size: 46px; margin-bottom: 10px;">🎉</div>
            <h2 style="font-size: 22px; margin-bottom: 8px;">
              ${today.goal_completed ? "Tuyệt vời! Bạn đã hoàn thành mục tiêu hôm nay!" : "Không còn thẻ nào trong hàng đợi này!"}
            </h2>
            <p style="color: var(--text-muted); max-width: 560px; margin: 0 auto 20px;">
              Hôm nay bạn đã học <strong>${today.new_learned_today}/${today.daily_new_goal}</strong> từ mới và ôn <strong>${today.reviews_today}</strong> lượt.
              Hãy làm ngay bộ câu hỏi AI để chuyển từ vựng vào trí nhớ chủ động cho IELTS Writing & Reading!
            </p>
            <div class="toolbar" style="justify-content:center;">
              <button class="btn-emerald" id="fcGoAiQuizBtn">✨ Tạo bộ câu hỏi AI cho từ hôm nay</button>
              <button class="btn-secondary" id="fcMoreNewBtn">➕ Nạp thêm 3 từ AWL nữa</button>
              <button class="btn-ghost" id="fcGoDashBtn">Về Tổng quan</button>
            </div>
          </div>
        </div>
      `;
      bindTopControls();
      document.getElementById("fcGoAiQuizBtn")?.addEventListener("click", () => {
        navigate("ai-quiz", { quizCardIds: today.words_today.map((w) => w.id) });
      });
      document.getElementById("fcMoreNewBtn")?.addEventListener("click", async () => {
        mode = "daily";
        extraNew += 3;
        await reloadQueue();
      });
      document.getElementById("fcGoDashBtn")?.addEventListener("click", () => navigate("dashboard"));
      return;
    }

    const previews = current.interval_previews || { "1": "10 phút", "2": "12 giờ", "3": "1 ngày", "4": "4 ngày" };
    const statusMap = {
      new: ["badge-new", "Từ mới"],
      learning: ["badge-learning", "Đang học"],
      review: ["badge-review", "Đang ôn SRS"],
      mastered: ["badge-mastered", "Thành thạo"],
    };
    const [badgeCls, badgeLabel] = statusMap[current.status] || statusMap.new;
    const relForms = current.related_forms || [];

    container.innerHTML = `
      <div class="stack-lg">
        ${headerControls}

        ${today.goal_completed ? `
          <div class="card" style="background: var(--emerald-soft); border-color: var(--emerald); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px;">
            <div>
              <strong>✅ Đã hoàn thành KPI ${today.new_learned_today}/${today.daily_new_goal} từ mới hôm nay!</strong>
              <span style="font-size:13px; color:var(--text-muted); margin-left:6px;">Sẵn sàng làm bài tập AI ứng dụng IELTS?</span>
            </div>
            <button class="btn-emerald" id="fcBannerAiBtn">✨ Luyện tập AI ngay</button>
          </div>
        ` : ""}

        <div class="flashcard-stage">
          <div style="display:flex; justify-content:space-between; align-items:center; font-size:13px; color:var(--text-soft);">
            <span>Thẻ <strong>${idx + 1} / ${queue.length}</strong> · ${current.sublist ? `AWL Sublist ${current.sublist}` : "Từ vựng tự thêm"}</span>
            <span class="badge ${badgeCls}">${badgeLabel} ${current.repetitions > 0 ? `· ${current.repetitions} lần` : ""}</span>
          </div>

          <div class="flashcard-perspective">
            <div class="flashcard-3d ${isFlipped ? "is-flipped" : ""}" id="flashcard3d">
              <!-- FRONT -->
              <div class="flashcard-face front">
                <div style="width:100%; display:flex; justify-content:space-between; align-items:center;">
                  <span class="badge badge-violet">${current.sublist ? `Sublist ${current.sublist}` : "Custom"}</span>
                  <span style="font-size:12px; color:var(--text-soft);">Phím tắt: Space để lật · A nghe phát âm</span>
                </div>

                <div>
                  <div class="fc-headword">${esc(current.headword)}</div>
                  <div class="fc-ipa-row" style="margin-top:8px;">
                    <span class="mono">${esc(current.ipa || "/.../")}</span>
                    <span>•</span>
                    <i>${esc(current.pos || "acad.")}</i>
                  </div>
                  <div class="fc-audio-btns" style="justify-content:center; margin-top:14px;">
                    <button type="button" class="btn-secondary-sm speak-btn" data-lang="en-GB">🔊 UK</button>
                    <button type="button" class="btn-secondary-sm speak-btn" data-lang="en-US">🔊 US</button>
                  </div>
                </div>

                <div style="font-size:13px; color:var(--text-soft);">Nhấn vào thẻ hoặc phím <kbd>Space</kbd> để xem nghĩa & ví dụ</div>
              </div>

              <!-- BACK -->
              <div class="flashcard-face back">
                <div class="stack-sm">
                  <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                    <div>
                      <strong style="font-size:22px; color:var(--indigo);">${esc(current.headword)}</strong>
                      <span class="mono" style="font-size:13.5px; color:var(--text-soft); margin-left:8px;">${esc(current.ipa)}</span>
                    </div>
                    <div class="toolbar">
                      <button type="button" class="btn-xs speak-btn" data-lang="en-GB">🔊 UK</button>
                      <a href="https://www.eapfoundation.com/vocab/wordnet/dic7.php?word=${encodeURIComponent(current.headword)}" target="_blank" rel="noopener" class="btn-xs">EAP Wordnet ↗</a>
                    </div>
                  </div>

                  <div class="fc-section">
                    <div class="fc-section-label">📌 Nghĩa tiếng Việt & Định nghĩa học thuật</div>
                    <div style="font-size:17px; font-weight:700; color:var(--text);">${esc(current.meaning_vi)}</div>
                    ${current.definition_en ? `<div style="font-size:13.5px; color:var(--text-muted); margin-top:3px;">(${esc(current.pos)}) — ${esc(current.definition_en)}</div>` : ""}
                  </div>

                  <div class="fc-section family">
                    <div class="fc-section-label">🔗 Họ từ liên quan (Word Family — ${relForms.length} biến thể)</div>
                    <div class="chip-list">
                      ${relForms.length ? relForms.map((w) => `<span class="word-chip">${esc(w)}</span>`).join("") : `<span style="font-size:13px; color:var(--text-soft);">Không có biến thể khác</span>`}
                    </div>
                  </div>

                  <div class="fc-section example">
                    <div class="fc-section-label">💬 Câu ví dụ học thuật</div>
                    <div style="font-size:14.5px; font-weight:500;">${highlightWord(current.example_en, current.headword)}</div>
                    ${current.example_vi ? `<div style="font-size:13px; color:var(--text-muted); font-style:italic; margin-top:4px;">→ ${esc(current.example_vi)}</div>` : ""}
                  </div>

                  <div style="margin-top:4px;">
                    <div class="input-with-btn">
                      <input type="text" id="fcNoteInput" placeholder="Ghi chú collocation / mẹo nhớ cá nhân..." value="${esc(current.notes || "")}" />
                      <button type="button" class="btn-secondary-sm" id="fcSaveNoteBtn">Lưu ghi chú</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Action / Rating Bar -->
          <div id="fcRatingBar">
            ${!isFlipped
              ? `<button class="btn-primary" style="width:100%; padding:13px;" id="fcFlipBtn">Lật thẻ để kiểm tra đáp án (Space)</button>`
              : `
                <div class="srs-rating-grid">
                  <button class="srs-btn again" data-rating="1">
                    <strong>1 · Quên (Again)</strong>
                    <span>Ôn lại sau ${esc(previews["1"])}</span>
                  </button>
                  <button class="srs-btn hard" data-rating="2">
                    <strong>2 · Khó (Hard)</strong>
                    <span>Ôn sau ${esc(previews["2"])}</span>
                  </button>
                  <button class="srs-btn good" data-rating="3">
                    <strong>3 · Nhớ (Good)</strong>
                    <span>Ôn sau ${esc(previews["3"])}</span>
                  </button>
                  <button class="srs-btn easy" data-rating="4">
                    <strong>4 · Dễ (Easy)</strong>
                    <span>Ôn sau ${esc(previews["4"])}</span>
                  </button>
                </div>
              `
            }
          </div>
        </div>
      </div>
    `;

    bindTopControls();

    document.getElementById("fcBannerAiBtn")?.addEventListener("click", () => {
      navigate("ai-quiz", { quizCardIds: today.words_today.map((w) => w.id) });
    });

    const cardEl = document.getElementById("flashcard3d");
    cardEl?.addEventListener("click", (e) => {
      if (e.target.closest("button, a, input")) return;
      isFlipped = !isFlipped;
      render();
    });

    document.getElementById("fcFlipBtn")?.addEventListener("click", () => {
      isFlipped = true;
      render();
    });

    container.querySelectorAll(".speak-btn").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        speakWord(current.headword, btn.dataset.lang || "en-GB");
      });
    });

    document.getElementById("fcSaveNoteBtn")?.addEventListener("click", async (e) => {
      e.stopPropagation();
      const notes = document.getElementById("fcNoteInput").value;
      try {
        await api.updateWord(current.id, { notes });
        current.notes = notes;
        showToast("Đã lưu ghi chú cho từ " + current.headword, "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    container.querySelectorAll(".srs-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await submitRating(Number(btn.dataset.rating), current);
      });
    });
  }

  function bindTopControls() {
    container.querySelectorAll(".filter-pill[data-mode]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        mode = btn.dataset.mode;
        appState.flashcardMode = mode;
        extraNew = 0;
        await reloadQueue();
      });
    });
    document.getElementById("fcSublistSelect")?.addEventListener("change", async (e) => {
      sublist = Number(e.target.value);
      appState.flashcardSublist = sublist;
      await reloadQueue();
    });
    document.getElementById("fcAddExtraBtn")?.addEventListener("click", async () => {
      mode = "daily";
      extraNew += 3;
      await reloadQueue();
    });
  }

  async function submitRating(rating, current) {
    try {
      const res = await api.reviewCard(current.id, rating);
      queueData.today = res.today;
      if (res.just_completed_daily_goal) {
        showToast(`🎉 Hoàn thành mục tiêu ${res.today.daily_new_goal} từ hôm nay! Đã mở khóa AI Practice Lab!`, "success");
      } else {
        showToast(`"${current.headword}" → hẹn ôn lại sau ${res.next_review_label}`);
      }
      updateSidebarStats();
      refreshNotifications({ navigate, showToast });

      if (rating === 1) {
        // Re-queue "Again" card at the end of current session for immediate reinforcement
        queueData.queue.push(res.card);
      }
      idx += 1;
      isFlipped = false;
      render();
    } catch (err) {
      showToast(err.message, "error");
    }
  }

  activeKeyHandler = (e) => {
    if (appState.currentView !== "flashcards") return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    const queue = queueData.queue || [];
    const current = queue[idx];
    if (!current) return;

    if (e.code === "Space") {
      e.preventDefault();
      isFlipped = !isFlipped;
      render();
    } else if (e.key.toLowerCase() === "a") {
      speakWord(current.headword, "en-GB");
    } else if (isFlipped && ["1", "2", "3", "4"].includes(e.key)) {
      submitRating(Number(e.key), current);
    }
  };
  document.addEventListener("keydown", activeKeyHandler);

  render();
}
