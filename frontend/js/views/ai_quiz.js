/** AI Practice Lab: Gemini 4 Hydrogen Post-Study IELTS Quiz & Sentence Examiner */
import { api } from "../api.js";
import { appState, esc } from "../app.js";

export async function renderAIQuizView(container, { showToast }) {
  const dash = await api.getDashboard();
  const wordsData = await api.listWords({ page: 1, limit: 60 });
  const historyData = await api.getQuizHistory();

  let selectedIds = [...(appState.quizCardIds || [])];
  if (!selectedIds.length && dash.today.words_today.length) {
    selectedIds = dash.today.words_today.map((w) => w.id);
  }
  let difficulty = "band75";
  let currentQuiz = null;
  let userAnswers = {};
  let quizResult = null;
  let writingEval = null;

  function render() {
    const todayWords = dash.today.words_today || [];
    const samplePool = wordsData.items || [];

    const typeLabels = {
      context_cloze: "Điền từ vào ngữ cảnh IELTS",
      paraphrase_match: "IELTS Reading Paraphrase",
      word_family: "Biến thể họ từ (Word Family)",
      writing_prompt: "Viết câu học thuật IELTS",
    };

    container.innerHTML = `
      <div class="stack-lg">
        <!-- Control Card -->
        <section class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">✨ AI Practice Lab — Tạo bộ câu hỏi ứng dụng IELTS sau khi học</h2>
              <p style="font-size:13px; color:var(--text-soft); margin-top:3px;">
                ${dash.has_gemini_key
                  ? "🟢 Đang kết nối trực tiếp Gemini 4 Hydrogen (Structured Output)."
                  : "🟡 Chế độ Smart Quiz Offline (Thêm Gemini API Key trong Cài đặt để bật AI sinh đề động)."}
              </p>
            </div>
            <select id="aiDifficulty" style="width:auto;">
              <option value="band75" ${difficulty === "band75" ? "selected" : ""}>Mục tiêu IELTS Band 7.5+</option>
              <option value="band65" ${difficulty === "band65" ? "selected" : ""}>Mục tiêu IELTS Band 6.5</option>
            </select>
          </div>

          <div class="stack-md">
            <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
              <span style="font-size:13px; font-weight:600;">Nguồn từ vựng:</span>
              <button class="btn-secondary-sm" id="aiPickTodayBtn">📌 Từ vừa học hôm nay (${todayWords.length})</button>
              <button class="btn-secondary-sm" id="aiPickSublist1Btn">📘 3 từ đầu Sublist 1</button>
              <button class="btn-secondary-sm" id="aiPickRandomBtn">🎲 Chọn ngẫu nhiên 3 từ</button>
            </div>

            <div class="chip-list" id="aiSelectableChips">
              ${samplePool.slice(0, 24).map((w) => {
                const active = selectedIds.includes(w.id);
                return `<button type="button" class="filter-pill ${active ? "active" : ""}" data-card-id="${w.id}" style="padding:4px 10px; font-size:12px;">${esc(w.headword)}</button>`;
              }).join("")}
            </div>

            <div class="toolbar" style="justify-content:space-between;">
              <span style="font-size:13px; color:var(--text-muted);">Đã chọn <strong>${selectedIds.length}</strong> từ (mặc định tự chọn 3 từ hôm nay hoặc Sublist 1 nếu để trống)</span>
              <button class="btn-primary" id="aiGenerateBtn">⚡ Tạo bộ 6 câu hỏi IELTS ngay</button>
            </div>
          </div>
        </section>

        <!-- Active Quiz -->
        ${currentQuiz ? `
          <section class="card stack-md" id="quizPlayerCard">
            <div class="card-header" style="margin-bottom:4px;">
              <div>
                <span class="badge ${currentQuiz.mode === "gemini" ? "badge-mastered" : "badge-learning"}">
                  ${currentQuiz.mode === "gemini" ? "Gemini 4 Hydrogen" : "Smart Quiz Offline"}
                </span>
                <h3 style="font-size:18px; margin-top:6px;">${esc(currentQuiz.title)}</h3>
              </div>
              <div class="chip-list">
                ${(currentQuiz.words || []).map((w) => `<span class="badge badge-review">${esc(w)}</span>`).join("")}
              </div>
            </div>

            ${currentQuiz.warning ? `<div style="padding:10px 12px; border-radius:10px; background:var(--amber-soft); color:var(--amber); font-size:12.5px;">${esc(currentQuiz.warning)}</div>` : ""}

            ${quizResult ? `
              <div style="padding:14px 16px; border-radius:12px; background:var(--emerald-soft); border:1px solid var(--emerald);">
                <strong>🎯 Kết quả trắc nghiệm: ${quizResult.score} / ${quizResult.total} câu đúng</strong>
                ${quizResult.weak_words.length ? `<div style="font-size:13px; margin-top:4px;">Từ cần chú ý thêm: <strong>${esc(quizResult.weak_words.join(", "))}</strong></div>` : `<div style="font-size:13px; margin-top:4px;">Xuất sắc! Bạn nắm rất chắc các từ vừa học.</div>`}
              </div>
            ` : ""}

            <div class="stack-md">
              ${(currentQuiz.questions || []).map((q, idx) => {
                const resItem = quizResult?.results?.find((r) => r.id === q.id);
                return `
                  <div class="card" style="background:var(--surface-2);">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                      <span class="badge badge-violet">Câu ${idx + 1} · ${esc(typeLabels[q.type] || q.type)}</span>
                      <span class="mono" style="font-size:12px; color:var(--text-soft);">Target: ${esc(q.target_word)}</span>
                    </div>
                    <p style="font-weight:600; font-size:14.5px; white-space:pre-line; margin-bottom:12px;">${esc(q.question)}</p>

                    ${q.type !== "writing_prompt" ? `
                      <div class="stack-sm">
                        ${(q.options || []).map((opt) => {
                          const isSelected = userAnswers[q.id] === opt;
                          let cls = isSelected ? "selected" : "";
                          if (resItem) {
                            if (opt === resItem.correct_answer) cls = "correct";
                            else if (isSelected && !resItem.is_correct) cls = "wrong";
                          }
                          return `<button type="button" class="quiz-option ${cls}" data-qid="${esc(q.id)}" data-opt="${esc(opt)}" ${quizResult ? "disabled" : ""}>${esc(opt)}</button>`;
                        }).join("")}
                      </div>
                      ${resItem ? `
                        <div style="margin-top:10px; padding:10px 12px; border-radius:8px; background:var(--surface); font-size:13px;">
                          <div><strong>Giải thích:</strong> ${esc(resItem.explanation_vi)}</div>
                          <div style="color:var(--primary); margin-top:4px;"><strong>💡 Mẹo IELTS:</strong> ${esc(resItem.ielts_tip)}</div>
                        </div>
                      ` : ""}
                    ` : `
                      <div class="stack-sm">
                        <textarea id="aiSentenceInput" rows="3" placeholder="Viết 1–2 câu học thuật IELTS sử dụng các từ vừa học...">${esc(userAnswers[q.id] || "")}</textarea>
                        <div class="toolbar" style="justify-content:space-between;">
                          <small style="color:var(--text-soft);">Gợi ý mẫu: ${esc(q.correct_answer)}</small>
                          <button type="button" class="btn-primary-sm" id="aiEvalSentenceBtn">🎓 Chấm câu & Nâng cấp Band 7.5+</button>
                        </div>
                        ${writingEval ? `
                          <div class="card" style="background:var(--surface); border-color:var(--primary); margin-top:8px;">
                            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                              <strong>📝 Đánh giá từ AI Examiner (${writingEval.mode === "gemini" ? "Gemini 4" : "Offline"})</strong>
                              <span class="badge badge-mastered">Điểm: ${writingEval.evaluation.score_out_of_10}/10 · Band ~${esc(writingEval.evaluation.estimated_band)}</span>
                            </div>
                            <p style="font-size:13px; margin-bottom:6px;"><strong>Ngữ pháp:</strong> ${esc(writingEval.evaluation.grammar_feedback_vi)}</p>
                            <p style="font-size:13px; margin-bottom:6px;"><strong>Từ vựng (Lexical Resource):</strong> ${esc(writingEval.evaluation.lexical_feedback_vi)}</p>
                            <div style="padding:10px; border-radius:8px; background:var(--emerald-soft); font-size:13.5px; margin-top:8px;">
                              <strong>✨ Câu nâng cấp Band 7.5+:</strong><br />
                              ${esc(writingEval.evaluation.improved_band_7_5_sentence)}
                            </div>
                          </div>
                        ` : ""}
                      </div>
                    `}
                  </div>
                `;
              }).join("")}
            </div>

            ${!quizResult ? `<button class="btn-emerald" id="aiSubmitQuizBtn">✅ Nộp bài & Xem giải thích chi tiết</button>` : ""}
          </section>
        ` : ""}

        <!-- History -->
        <section class="card">
          <div class="card-header">
            <span class="card-title">🕒 Lịch sử các bài luyện tập AI gần đây</span>
          </div>
          ${historyData.items.length
            ? `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Tiêu đề</th><th>Từ vựng</th><th>Chế độ</th><th>Điểm</th><th>Thời gian</th></tr></thead>
                  <tbody>
                    ${historyData.items.map((h) => `
                      <tr>
                        <td><strong>${esc(h.title)}</strong></td>
                        <td>${h.words.map((w) => `<span class="word-chip">${esc(w)}</span>`).join(" ")}</td>
                        <td><span class="badge ${h.mode === "gemini" ? "badge-mastered" : "badge-new"}">${esc(h.mode)}</span></td>
                        <td><strong>${h.score}/${h.total}</strong></td>
                        <td style="font-size:12px; color:var(--text-soft);">${esc(h.created_at.slice(0, 16).replace("T", " "))}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            `
            : `<p style="font-size:13px; color:var(--text-soft);">Chưa có bài luyện tập nào. Nhấn "Tạo bộ 6 câu hỏi IELTS ngay" ở trên để bắt đầu!</p>`
          }
        </section>
      </div>
    `;

    // Bind events
    document.getElementById("aiDifficulty")?.addEventListener("change", (e) => {
      difficulty = e.target.value;
    });
    document.getElementById("aiPickTodayBtn")?.addEventListener("click", () => {
      selectedIds = todayWords.map((w) => w.id);
      if (!selectedIds.length) showToast("Hôm nay chưa học từ mới nào — hãy chọn từ bên dưới hoặc nhấn Tạo câu hỏi để lấy mẫu Sublist 1.");
      render();
    });
    document.getElementById("aiPickSublist1Btn")?.addEventListener("click", () => {
      selectedIds = samplePool.slice(0, 3).map((w) => w.id);
      render();
    });
    document.getElementById("aiPickRandomBtn")?.addEventListener("click", () => {
      const shuffled = [...samplePool].sort(() => Math.random() - 0.5);
      selectedIds = shuffled.slice(0, 3).map((w) => w.id);
      render();
    });

    container.querySelectorAll("#aiSelectableChips [data-card-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = Number(btn.dataset.cardId);
        if (selectedIds.includes(id)) selectedIds = selectedIds.filter((x) => x !== id);
        else selectedIds.push(id);
        render();
      });
    });

    document.getElementById("aiGenerateBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("aiGenerateBtn");
      btn.disabled = true;
      btn.textContent = "⏳ Đang tạo bộ câu hỏi IELTS...";
      try {
        currentQuiz = await api.generateQuiz(selectedIds, difficulty);
        userAnswers = {};
        quizResult = null;
        writingEval = null;
        render();
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "⚡ Tạo bộ 6 câu hỏi IELTS ngay";
      }
    });

    container.querySelectorAll(".quiz-option").forEach((optBtn) => {
      optBtn.addEventListener("click", () => {
        userAnswers[optBtn.dataset.qid] = optBtn.dataset.opt;
        render();
      });
    });

    document.getElementById("aiSentenceInput")?.addEventListener("input", (e) => {
      const wq = (currentQuiz?.questions || []).find((q) => q.type === "writing_prompt");
      if (wq) userAnswers[wq.id] = e.target.value;
    });

    document.getElementById("aiSubmitQuizBtn")?.addEventListener("click", async () => {
      try {
        quizResult = await api.submitQuiz(currentQuiz.quiz_id, userAnswers);
        showToast(`Đã chấm xong: ${quizResult.score}/${quizResult.total} câu đúng!`, "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    document.getElementById("aiEvalSentenceBtn")?.addEventListener("click", async () => {
      const sentence = (document.getElementById("aiSentenceInput")?.value || "").trim();
      if (sentence.length < 5) {
        showToast("Hãy viết ít nhất một câu hoàn chỉnh trước khi chấm.", "error");
        return;
      }
      const wq = (currentQuiz?.questions || []).find((q) => q.type === "writing_prompt");
      const btn = document.getElementById("aiEvalSentenceBtn");
      btn.disabled = true;
      btn.textContent = "⏳ Đang chấm bài...";
      try {
        writingEval = await api.evaluateSentence({
          words: currentQuiz.words || [],
          prompt: wq?.question || "",
          sentence,
        });
        render();
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
        btn.textContent = "🎓 Chấm câu & Nâng cấp Band 7.5+";
      }
    });
  }

  render();
}
