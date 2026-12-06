/** Core SPA router, global state, Settings modal, Theme & Toast system */
import { api } from "./api.js";
import { playChime, refreshNotifications, requestBrowserNotificationPermission } from "./notifications.js";
import { renderDashboardView } from "./views/dashboard.js";
import { renderFlashcardsView } from "./views/flashcards.js";
import { renderAIQuizView } from "./views/ai_quiz.js";
import { renderTrackerView } from "./views/tracker.js";
import { renderRoadmapView } from "./views/roadmap.js";
import { renderResourcesView } from "./views/resources.js";

export function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function highlightWord(sentence, headword) {
  const safeSentence = esc(sentence || "");
  if (!headword) return safeSentence;
  const escapedHw = headword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`\\b(${escapedHw}\\w*)\\b`, "gi");
  return safeSentence.replace(re, `<mark style="background: var(--primary-soft); color: var(--primary); padding: 0 4px; border-radius: 4px; font-weight: 700;">$1</mark>`);
}

export function speakWord(word, lang = "en-GB") {
  if (!("speechSynthesis" in window)) {
    showToast("Trình duyệt không hỗ trợ phát âm Web Speech API.", "error");
    return;
  }
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(word);
  utt.lang = lang;
  utt.rate = 0.92;
  const voices = window.speechSynthesis.getVoices();
  const match = voices.find((v) => v.lang.toLowerCase().startsWith(lang.toLowerCase()));
  if (match) utt.voice = match;
  window.speechSynthesis.speak(utt);
}

export function showToast(msg, type = "default") {
  const stack = document.getElementById("toastStack");
  if (!stack) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3800);
}

const VIEW_META = {
  dashboard: ["Tổng quan học tập", "Academic Word List (570 từ) & Lộ trình IELTS 7.0+"],
  flashcards: ["Flashcard Studio (SM-2)", "Lật thẻ, phát âm UK/US, đánh giá Spaced Repetition"],
  "ai-quiz": ["AI Practice Lab (Gemini 4)", "Tạo câu hỏi ứng dụng IELTS ngay sau khi học từ vựng"],
  tracker: ["Daily Tracker & Kho 570 từ", "Theo dõi mục tiêu 3 từ mới/ngày & xuất Google Sheets"],
  roadmap: ["Mục tiêu & Lộ trình IELTS 7.0+", "Chia nhỏ kế hoạch 11 tháng, Google Calendar & Keyword Table"],
  resources: ["Kho tài liệu & Đề thi IELTS", "Drive cá nhân, IELTS Fighter, 399 Đề Reading & Chrome Bookmarks"],
};

export const appState = {
  currentView: "dashboard",
  quizCardIds: [],
  flashcardMode: "daily",
  flashcardSublist: 1,
};

export async function updateSidebarStats() {
  try {
    const dash = await api.getDashboard();
    const { today, streak, days_until_exam, target_bands } = dash;
    const ratioEl = document.getElementById("sidebarGoalRatio");
    const barEl = document.getElementById("sidebarGoalBar");
    const streakEl = document.getElementById("sidebarStreakText");
    const examEl = document.getElementById("headerExamCountdown");

    if (ratioEl) ratioEl.textContent = `${today.new_learned_today}/${today.daily_new_goal}`;
    if (barEl) {
      const pct = today.daily_new_goal > 0 ? Math.min(100, (today.new_learned_today / today.daily_new_goal) * 100) : 0;
      barEl.style.width = `${pct}%`;
    }
    if (streakEl) streakEl.textContent = `🔥 Streak: ${streak} ngày | Đến hạn: ${today.due_count}`;
    if (examEl) examEl.textContent = `🎯 IELTS ${target_bands.overall}+ · Còn ${days_until_exam} ngày`;
  } catch {
    // ignore transient errors
  }
}

export async function navigate(view, options = {}) {
  if (!VIEW_META[view]) view = "dashboard";
  appState.currentView = view;
  if (options.quizCardIds) appState.quizCardIds = options.quizCardIds;
  if (options.flashcardMode) appState.flashcardMode = options.flashcardMode;
  if (options.flashcardSublist) appState.flashcardSublist = options.flashcardSublist;

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === view);
  });

  const [title, subtitle] = VIEW_META[view];
  document.getElementById("pageTitle").textContent = title;
  document.getElementById("pageSubtitle").textContent = subtitle;

  // Close mobile sidebar
  document.getElementById("sidebar")?.classList.remove("open");
  document.getElementById("sidebarBackdrop")?.classList.remove("open");

  const container = document.getElementById("viewContainer");
  container.innerHTML = `<div class="card">Đang tải dữ liệu...</div>`;

  const ctx = { navigate, showToast, updateSidebarStats, refreshNotifications };
  try {
    if (view === "dashboard") await renderDashboardView(container, ctx);
    else if (view === "flashcards") await renderFlashcardsView(container, ctx);
    else if (view === "ai-quiz") await renderAIQuizView(container, ctx);
    else if (view === "tracker") await renderTrackerView(container, ctx);
    else if (view === "roadmap") await renderRoadmapView(container, ctx);
    else if (view === "resources") await renderResourcesView(container, ctx);
  } catch (err) {
    container.innerHTML = `<div class="card"><strong>Lỗi tải trang:</strong> ${esc(err.message)}</div>`;
  }

  updateSidebarStats();
}

function initTheme() {
  const saved = localStorage.getItem("awl_theme") || "light";
  document.documentElement.setAttribute("data-theme", saved);
  const btn = document.getElementById("themeToggleBtn");
  if (btn) btn.textContent = saved === "dark" ? "☀️ Giao diện sáng" : "🌙 Giao diện tối";

  btn?.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "light";
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("awl_theme", next);
    btn.textContent = next === "dark" ? "☀️ Giao diện sáng" : "🌙 Giao diện tối";
  });
}

async function openSettingsModal() {
  const modal = document.getElementById("settingsModal");
  modal.hidden = false;
  try {
    const s = await api.getSettings();
    document.getElementById("setUserName").value = s.user_name || "Nhân Trần";
    document.getElementById("setDailyGoal").value = s.daily_new_goal || 3;
    document.getElementById("setExamDate").value = s.exam_date || "2027-08-25";
    document.getElementById("setReminderTimes").value = (s.reminder_times || []).join(", ");
    document.getElementById("setNotifEnabled").checked = !!s.notifications_enabled;
    document.getElementById("setSoundEnabled").checked = !!s.sound_enabled;
    document.getElementById("setGeminiKey").value = "";
    document.getElementById("setSheetsId").value = s.gsheets_spreadsheet_id || "";
    document.getElementById("geminiKeyStatusHint").textContent = s.has_gemini_key
      ? `✅ Đã cấu hình Gemini API Key (${s.gemini_key_masked}) — dùng model ${s.gemini_model}.`
      : "⚠️ Chưa có key — hệ thống dùng Smart Quiz Offline (nhập key để dùng Gemini 4 Hydrogen).";
  } catch (err) {
    showToast(err.message, "error");
  }
}

function initModalsAndHeader() {
  document.getElementById("openSettingsBtn")?.addEventListener("click", openSettingsModal);
  document.getElementById("openNotifSettingsBtn")?.addEventListener("click", () => {
    document.getElementById("notifPopover").hidden = true;
    openSettingsModal();
  });
  document.getElementById("closeSettingsBtn")?.addEventListener("click", () => {
    document.getElementById("settingsModal").hidden = true;
  });
  document.getElementById("cancelSettingsBtn")?.addEventListener("click", () => {
    document.getElementById("settingsModal").hidden = true;
  });

  document.getElementById("settingsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const rawTimes = document.getElementById("setReminderTimes").value
      .split(",")
      .map((x) => x.trim())
      .filter((x) => /^\d{2}:\d{2}$/.test(x));
    const geminiInput = document.getElementById("setGeminiKey").value.trim();

    try {
      await api.updateSettings({
        user_name: document.getElementById("setUserName").value.trim() || "Nhân Trần",
        daily_new_goal: Number(document.getElementById("setDailyGoal").value) || 3,
        exam_date: document.getElementById("setExamDate").value || "2027-08-25",
        reminder_times: rawTimes.length ? rawTimes : ["19:30", "21:30"],
        notifications_enabled: document.getElementById("setNotifEnabled").checked,
        sound_enabled: document.getElementById("setSoundEnabled").checked,
        gemini_api_key: geminiInput ? geminiInput : "__UNCHANGED__",
        gsheets_spreadsheet_id: document.getElementById("setSheetsId").value.trim(),
      });
      document.getElementById("settingsModal").hidden = true;
      showToast("Đã lưu cài đặt thành công!", "success");
      updateSidebarStats();
      refreshNotifications({ navigate, showToast });
      navigate(appState.currentView);
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  document.getElementById("syncSheetsNowBtn")?.addEventListener("click", async () => {
    const sid = document.getElementById("setSheetsId").value.trim();
    try {
      const res = await api.syncGSheets(sid);
      showToast(res.message, res.ok ? "success" : "error");
    } catch (err) {
      showToast(err.message, "error");
    }
  });

  const bellBtn = document.getElementById("notifBellBtn");
  const pop = document.getElementById("notifPopover");
  bellBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    pop.hidden = !pop.hidden;
    if (!pop.hidden) refreshNotifications({ navigate, showToast });
  });
  document.addEventListener("click", (e) => {
    if (pop && !pop.hidden && !pop.contains(e.target) && e.target !== bellBtn) {
      pop.hidden = true;
    }
  });

  document.getElementById("enableBrowserNotifBtn")?.addEventListener("click", () => {
    requestBrowserNotificationPermission(showToast);
  });
  document.getElementById("testChimeBtn")?.addEventListener("click", () => {
    playChime();
    showToast("🔔 Đã phát âm báo nhắc ôn Spaced Repetition!", "success");
  });

  document.getElementById("quickStudyBtn")?.addEventListener("click", () => navigate("flashcards"));

  document.getElementById("mobileMenuBtn")?.addEventListener("click", () => {
    document.getElementById("sidebar")?.classList.toggle("open");
    document.getElementById("sidebarBackdrop")?.classList.toggle("open");
  });
  document.getElementById("sidebarBackdrop")?.addEventListener("click", () => {
    document.getElementById("sidebar")?.classList.remove("open");
    document.getElementById("sidebarBackdrop")?.classList.remove("open");
  });
}

document.addEventListener("DOMContentLoaded", () => {
  initTheme();
  initModalsAndHeader();

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => navigate(btn.dataset.view));
  });

  navigate("dashboard");
  refreshNotifications({ navigate, showToast });
  setInterval(() => refreshNotifications({ navigate, showToast }), 60000);
});
