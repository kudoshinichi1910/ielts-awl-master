/** Pure SVG Data Visualization helpers (Progress Ring, 12-week Heatmap, 30-day Chart) */

export function renderProgressRing(done, goal) {
  const pct = goal > 0 ? Math.min(1, done / goal) : 0;
  const r = 56;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - pct);
  return `
    <div class="ring-wrap">
      <svg width="140" height="140" viewBox="0 0 140 140">
        <circle cx="70" cy="70" r="${r}" fill="none" stroke="rgba(255,255,255,0.2)" stroke-width="11" />
        <circle cx="70" cy="70" r="${r}" fill="none" stroke="${pct >= 1 ? '#34d399' : '#ffffff'}"
          stroke-width="11" stroke-linecap="round"
          stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
          transform="rotate(-90 70 70)" style="transition: stroke-dashoffset 0.5s ease;" />
      </svg>
      <div class="ring-center">
        <div class="ring-big">${done}/${goal}</div>
        <div class="ring-small">${pct >= 1 ? "Hoàn thành!" : "Từ mới hôm nay"}</div>
      </div>
    </div>
  `;
}

export function renderHeatmap(days = [], onClickDate = null) {
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }
  const html = `
    <div class="heatmap-grid" id="heatmapGrid">
      ${weeks
        .map(
          (w) => `
          <div class="heatmap-week">
            ${w
              .map((d) => {
                let lvl = "";
                if (d.goal_met || d.new_count >= 3) lvl = "lvl-3";
                else if (d.total >= 2) lvl = "lvl-2";
                else if (d.total >= 1) lvl = "lvl-1";
                const tip = `${d.date}: ${d.new_count} từ mới, ${d.review_count} lượt ôn`;
                return `<div class="heatmap-cell ${lvl}" data-date="${d.date}" title="${tip}"></div>`;
              })
              .join("")}
          </div>`
        )
        .join("")}
    </div>
  `;
  return {
    html,
    bind(container) {
      if (!onClickDate) return;
      container.querySelectorAll(".heatmap-cell").forEach((cell) => {
        cell.addEventListener("click", () => onClickDate(cell.dataset.date));
      });
    },
  };
}

export function render30DayChart(days = [], goal = 3) {
  if (!days.length) return "<p>Chưa có dữ liệu.</p>";
  const width = 760;
  const height = 190;
  const padL = 28;
  const padB = 26;
  const padT = 16;
  const maxVal = Math.max(goal + 2, ...days.map((d) => d.new_count + d.review_count), 6);
  const innerW = width - padL - 12;
  const innerH = height - padT - padB;
  const barW = Math.max(8, innerW / days.length - 5);

  const goalY = padT + innerH * (1 - goal / maxVal);

  const bars = days
    .map((d, i) => {
      const x = padL + i * (innerW / days.length) + 2;
      const total = d.new_count + d.review_count;
      const barH = Math.max(total > 0 ? 4 : 0, (total / maxVal) * innerH);
      const newH = total > 0 ? (d.new_count / total) * barH : 0;
      const yTotal = padT + innerH - barH;
      const yNew = padT + innerH - newH;
      const label = d.date.slice(5);
      return `
        <g>
          <title>${d.date}: ${d.new_count} từ mới + ${d.review_count} ôn tập</title>
          <rect x="${x.toFixed(1)}" y="${yTotal.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="var(--primary-soft)" stroke="var(--primary)" stroke-width="0.6" />
          <rect x="${x.toFixed(1)}" y="${yNew.toFixed(1)}" width="${barW.toFixed(1)}" height="${newH.toFixed(1)}" rx="3" fill="var(--emerald)" />
          ${i % 5 === 0 || i === days.length - 1 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle" font-size="10" fill="var(--text-soft)">${label}</text>` : ""}
        </g>
      `;
    })
    .join("");

  return `
    <svg viewBox="0 0 ${width} ${height}" style="width:100%; height:auto; display:block;">
      <line x1="${padL}" y1="${goalY.toFixed(1)}" x2="${width - 10}" y2="${goalY.toFixed(1)}" stroke="var(--amber)" stroke-dasharray="5 4" stroke-width="1.5" />
      <text x="${padL + 4}" y="${Math.max(12, goalY - 5).toFixed(1)}" font-size="10.5" font-weight="700" fill="var(--amber)">Mục tiêu ${goal} từ/ngày</text>
      ${bars}
    </svg>
  `;
}
