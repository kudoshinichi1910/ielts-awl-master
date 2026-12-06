/** Dual-mode API client: uses FastAPI backend when available, else staticEngine (GitHub Pages). */
import { staticEngine } from "./static_engine.js";

let backendMode = null; // true = FastAPI backend, false = staticEngine
let probePromise = null;

async function detectBackend() {
  if (backendMode !== null) return backendMode;
  if (!probePromise) {
    probePromise = (async () => {
      if (window.location.hostname.endsWith("github.io") || window.location.protocol === "file:") {
        backendMode = false;
        return false;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1400);
      try {
        const res = await fetch("/api/health", { signal: controller.signal });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          backendMode = data?.status === "ok";
          return backendMode;
        }
      } catch {
        clearTimeout(timer);
      }
      backendMode = false;
      return false;
    })();
  }
  return probePromise;
}

async function request(url, options = {}) {
  const opts = {
    headers: { ...(options.headers || {}) },
    ...options,
  };
  if (opts.body && !(opts.body instanceof FormData) && !opts.headers["Content-Type"]) {
    opts.headers["Content-Type"] = "application/json";
    if (typeof opts.body !== "string") {
      opts.body = JSON.stringify(opts.body);
    }
  }
  const res = await fetch(url, opts);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      detail = err.detail || detail;
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  return res.json();
}

async function call(apiFn, staticFn) {
  const useBackend = await detectBackend();
  return useBackend ? apiFn() : staticFn();
}

export const api = {
  isStaticMode: () => backendMode === false,

  getDashboard: () =>
    call(() => request("/api/dashboard"), () => staticEngine.getDashboard()),

  getQueue: (mode = "daily", sublist = 1, extraNew = 0) =>
    call(
      () => request(`/api/flashcards/queue?mode=${encodeURIComponent(mode)}&sublist=${sublist}&extra_new=${extraNew}`),
      () => staticEngine.getQueue(mode, sublist, extraNew)
    ),

  reviewCard: (cardId, rating) =>
    call(
      () => request(`/api/flashcards/${cardId}/review`, { method: "POST", body: { rating } }),
      () => staticEngine.reviewCard(cardId, rating)
    ),

  listWords: (params = {}) => {
    const { search = "", sublist = "", status = "", page = 1, limit = 50 } = params;
    const q = new URLSearchParams({ search, sublist, status, page: String(page), limit: String(limit) });
    return call(
      () => request(`/api/words?${q.toString()}`),
      () => staticEngine.listWords(params)
    );
  },

  createWord: (payload) =>
    call(
      () => request("/api/words", { method: "POST", body: payload }),
      () => staticEngine.createWord(payload)
    ),

  updateWord: (cardId, payload) =>
    call(
      () => request(`/api/words/${cardId}`, { method: "PATCH", body: payload }),
      () => staticEngine.updateWord(cardId, payload)
    ),

  generateQuiz: (cardIds = [], difficulty = "band75") =>
    call(
      () => request("/api/ai/generate-quiz", { method: "POST", body: { card_ids: cardIds, difficulty } }),
      () => staticEngine.generateQuiz(cardIds, difficulty)
    ),

  submitQuiz: (quizId, answers, weakCardIds = []) =>
    call(
      () => request(`/api/ai/submit-quiz/${quizId}`, { method: "POST", body: { answers, weak_card_ids: weakCardIds } }),
      () => staticEngine.submitQuiz(quizId, answers, weakCardIds)
    ),

  evaluateSentence: (payload) =>
    call(
      () => request("/api/ai/evaluate-sentence", { method: "POST", body: payload }),
      () => staticEngine.evaluateSentence(payload)
    ),

  getQuizHistory: () =>
    call(() => request("/api/ai/history"), () => staticEngine.getQuizHistory()),

  getNotificationsDue: () =>
    call(() => request("/api/notifications/due"), () => staticEngine.getNotificationsDue()),

  getTrackerHistory: (date = "") =>
    call(
      () => request(`/api/tracker/history?date=${encodeURIComponent(date)}`),
      () => staticEngine.getTrackerHistory(date)
    ),

  getRoadmap: () =>
    call(() => request("/api/roadmap"), () => staticEngine.getRoadmap()),

  toggleMilestone: (id, isCompleted) =>
    call(
      () => request(`/api/roadmap/milestones/${id}`, { method: "PATCH", body: { is_completed: isCompleted } }),
      () => staticEngine.toggleMilestone(id, isCompleted)
    ),

  addBandScore: (payload) =>
    call(
      () => request("/api/roadmap/band-scores", { method: "POST", body: payload }),
      () => staticEngine.addBandScore(payload)
    ),

  listKeywords: () =>
    call(() => request("/api/keywords"), () => staticEngine.listKeywords()),

  createKeyword: (payload) =>
    call(
      () => request("/api/keywords", { method: "POST", body: payload }),
      () => staticEngine.createKeyword(payload)
    ),

  deleteKeyword: (id) =>
    call(
      () => request(`/api/keywords/${id}`, { method: "DELETE" }),
      () => staticEngine.deleteKeyword(id)
    ),

  listResources: (params = {}) => {
    const { category = "", sub_category = "", search = "", status = "", favorite = "", page = 1, limit = 40 } = params;
    const q = new URLSearchParams({ category, sub_category, search, status, favorite, page: String(page), limit: String(limit) });
    return call(
      () => request(`/api/resources?${q.toString()}`),
      () => staticEngine.listResources(params)
    );
  },

  createResource: (payload) =>
    call(
      () => request("/api/resources", { method: "POST", body: payload }),
      () => staticEngine.createResource(payload)
    ),

  updateResource: (id, payload) =>
    call(
      () => request(`/api/resources/${id}`, { method: "PATCH", body: payload }),
      () => staticEngine.updateResource(id, payload)
    ),

  deleteResource: (id) =>
    call(
      () => request(`/api/resources/${id}`, { method: "DELETE" }),
      () => staticEngine.deleteResource(id)
    ),

  importChromeBookmarks: (file, englishOnly = true) =>
    call(
      () => {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("english_only", String(englishOnly));
        return request("/api/resources/import-chrome-bookmarks", { method: "POST", body: fd });
      },
      () => staticEngine.importChromeBookmarks(file, englishOnly)
    ),

  getSettings: () =>
    call(() => request("/api/settings"), () => staticEngine.getSettings()),

  updateSettings: (payload) =>
    call(
      () => request("/api/settings", { method: "PUT", body: payload }),
      () => staticEngine.updateSettings(payload)
    ),

  syncCalendar: () =>
    call(
      () => request("/api/integrations/calendar/sync", { method: "POST" }),
      () => staticEngine.syncCalendar()
    ),

  syncGSheets: (spreadsheetId = "") =>
    call(
      () => request("/api/integrations/gsheets/sync", { method: "POST", body: { spreadsheet_id: spreadsheetId } }),
      () => staticEngine.syncGSheets(spreadsheetId)
    ),

  async downloadCsv(kind) {
    const useBackend = await detectBackend();
    if (useBackend) {
      window.location.href = `/api/export/${kind}.csv`;
    } else {
      await staticEngine.downloadCsv(kind);
    }
  },
};
