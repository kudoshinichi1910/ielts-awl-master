/** Web Notifications API, Web Audio gentle chime, and Spaced Repetition + Calendar poller */
import { api } from "./api.js";

let soundEnabled = true;
let notificationsEnabled = true;
const firedToday = new Set();

export function playChime() {
  if (!soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.09;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.36);
    });
  } catch {
    // AudioContext blocked prior to user gesture
  }
}

export async function requestBrowserNotificationPermission(showToast) {
  if (!("Notification" in window)) {
    showToast("Trình duyệt này không hỗ trợ Web Notification.", "error");
    return false;
  }
  const perm = await Notification.requestPermission();
  if (perm === "granted") {
    showToast("Đã bật thông báo nhắc ôn Spaced Repetition!", "success");
    new Notification("AWL Mastery — IELTS 7.0", {
      body: "Thông báo ôn tập Spaced Repetition & lịch học IELTS đã sẵn sàng!",
    });
    return true;
  }
  showToast("Bạn đã từ chối quyền thông báo trên trình duyệt.", "error");
  return false;
}

export function sendOSNotification(title, body) {
  if (!notificationsEnabled || !("Notification" in window)) return;
  if (Notification.permission === "granted") {
    new Notification(title, { body });
    playChime();
  }
}

export async function refreshNotifications({ navigate, showToast, forcePing = false } = {}) {
  try {
    const data = await api.getNotificationsDue();
    soundEnabled = data.sound_enabled;
    notificationsEnabled = data.notifications_enabled;

    const badge = document.getElementById("notifBadgeCount");
    const navDue = document.getElementById("navDueBadge");
    const list = document.getElementById("notifList");

    const alertCount = (data.alerts || []).length;
    if (badge) {
      badge.textContent = String(alertCount);
      badge.hidden = alertCount === 0;
    }
    if (navDue) {
      navDue.textContent = String(data.due_count || 0);
      navDue.hidden = !data.due_count;
    }

    if (list) {
      if (!alertCount) {
        list.innerHTML = `<div class="notif-item"><div class="notif-item-title">🎉 Không có thẻ quá hạn!</div><div class="notif-item-body">Bạn đang theo đúng tiến độ Spaced Repetition hôm nay.</div></div>`;
      } else {
        list.innerHTML = data.alerts
          .map(
            (a) => `
            <div class="notif-item ${a.type}" data-action-view="${a.action_view}">
              <div class="notif-item-title">${a.title}</div>
              <div class="notif-item-body">${a.body}</div>
            </div>`
          )
          .join("");
        list.querySelectorAll(".notif-item[data-action-view]").forEach((el) => {
          el.addEventListener("click", () => {
            const pop = document.getElementById("notifPopover");
            if (pop) pop.hidden = true;
            navigate?.(el.dataset.actionView);
          });
        });
      }
    }

    // Scheduled reminder check
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const reminderTimes = data.reminder_times || [];
    if (
      (forcePing || reminderTimes.includes(hhmm)) &&
      !firedToday.has(`${data.today.date}-${hhmm}`)
    ) {
      firedToday.add(`${data.today.date}-${hhmm}`);
      if (data.due_count > 0 || !data.today.goal_completed) {
        const msg = `Còn ${data.due_count} thẻ đến hạn ôn & ${data.today.remaining_new_today} từ mới hôm nay!`;
        sendOSNotification("Đến giờ ôn AWL (Spaced Repetition)", msg);
        showToast?.(`⏰ ${msg}`);
      }
    }
    return data;
  } catch {
    return null;
  }
}
