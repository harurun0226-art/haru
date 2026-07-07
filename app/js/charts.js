/* =====================================================================
 * charts.js — 自作Canvasチャート（外部チャートライブラリ不使用）
 *
 * デザイン仕様（datavizスキル準拠・白基調）：
 *  - バーは厚さ24px以下・データ端のみ4px角丸（ベースライン側は直角）
 *  - グリッドは1pxヘアライン実線・後退色。テキストは常にインク色（系列色にしない）
 *  - 積み上げの隣接ブロック間は2pxのサーフェス色ギャップで区切る（枠線は引かない）
 *  - ホバーでツールチップ表示（全チャート共通レイヤー）
 *  - 表示単位は既存ツールと同じ：金額＝万円、比率＝％
 * ===================================================================== */
(function (global) {
"use strict";

const C = {
  surface: "#fcfcfb", ink: "#0b0b0b", ink2: "#52514e", muted: "#898781",
  grid: "#e1e0d9", baseline: "#c3c2b7",
  blue: "#2a78d6", blueLight: "#86b6ef", aqua: "#1baf7a",
  red: "#e34948", redLight: "#f2b3b2", critical: "#d03b3b",
};
// 年度オーディナルランプ（青・古い年＝薄い→新しい年＝濃い。最薄はstep250相当）
const ORDINAL_BLUE = ["#86b6ef", "#6da7ec", "#5598e7", "#3987e5", "#2a78d6", "#256abf", "#1c5cab", "#184f95", "#104281"];
function yearRampColor(idx, n) {
  if (n <= 1) return C.blue;
  const t = idx / (n - 1);
  return ORDINAL_BLUE[Math.round(t * (ORDINAL_BLUE.length - 1))];
}

const FONT = 'system-ui, -apple-system, "Segoe UI", "Yu Gothic UI", Meiryo, sans-serif';
const man = v => (v / 10000).toLocaleString("ja-JP", { maximumFractionDigits: 0 }) + "万";
const manFull = v => (v < 0 ? "−" : "") + (Math.abs(v) / 10000).toLocaleString("ja-JP", { maximumFractionDigits: 0 }) + "万円";

// ---- Canvasセットアップ（DPR対応）----
function setup(canvas, cssH) {
  const cssW = canvas.clientWidth || 460;
  const dpr = global.devicePixelRatio || 1;
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.height = cssH + "px";
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  return { ctx, W: cssW, H: cssH };
}

// データ端のみ角丸のバー（正：上端丸め／負：下端丸め。ベースライン側は直角）
function dataBar(ctx, x, yTop, w, h, positive, r) {
  r = Math.min(r == null ? 4 : r, w / 2, h);
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, yTop, w, h, positive ? [r, r, 0, 0] : [0, 0, r, r]);
  } else {
    ctx.rect(x, yTop, w, h);
  }
  ctx.fill();
}

// ---- ツールチップ（共通レイヤー）----
let tipEl = null;
function tip() {
  if (!tipEl) {
    tipEl = document.createElement("div");
    tipEl.className = "viz-tooltip";
    tipEl.hidden = true;
    document.body.appendChild(tipEl);
  }
  return tipEl;
}
function attachHover(canvas) {
  if (canvas.__hoverAttached) return;
  canvas.__hoverAttached = true;
  canvas.addEventListener("mousemove", e => {
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const hit = (canvas.__regions || []).find(r => px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h);
    const t = tip();
    if (hit) {
      t.textContent = hit.label;
      t.style.left = e.clientX + "px";
      t.style.top = e.clientY + "px";
      t.hidden = false;
    } else t.hidden = true;
  });
  canvas.addEventListener("mouseleave", () => { tip().hidden = true; });
}

// ---- Y軸グリッド＋目盛り（万円）----
function yAxis(ctx, m, plotW, plotH, yMin, yMax, fmt) {
  const range = (yMax - yMin) || 1;
  const yOf = v => m.top + plotH * (1 - (v - yMin) / range);
  ctx.lineWidth = 1;
  ctx.textBaseline = "middle";
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const val = yMin + range * i / ticks;
    const y = yOf(val);
    ctx.strokeStyle = C.grid;
    ctx.beginPath(); ctx.moveTo(m.left, y); ctx.lineTo(m.left + plotW, y); ctx.stroke();
    ctx.fillStyle = C.muted;
    ctx.font = "10px " + FONT;
    ctx.textAlign = "right";
    ctx.fillText(fmt(val), m.left - 6, y);
  }
  // ゼロ基準線
  const zy = yOf(0);
  ctx.strokeStyle = C.baseline;
  ctx.beginPath(); ctx.moveTo(m.left, zy); ctx.lineTo(m.left + plotW, zy); ctx.stroke();
  return yOf;
}

// ============================================================
// 縦棒チャート（PL損益段階・CF共通）：極性で色分け（正=青／負=赤）
// items: [{name, short?, value}]
// ============================================================
function barChart(canvas, items, cssH) {
  const { ctx, W, H } = setup(canvas, cssH);
  const m = { top: 22, right: 10, bottom: 44, left: 56 };
  const plotW = W - m.left - m.right, plotH = H - m.top - m.bottom;
  const values = items.map(s => s.value);
  const yMax = Math.max.apply(null, values.concat([0]));
  const yMin = Math.min.apply(null, values.concat([0]));
  const yOf = yAxis(ctx, m, plotW, plotH, yMin, yMax, v => man(Math.round(v)));

  const n = items.length, slot = plotW / n;
  const barW = Math.min(slot * 0.6, 24);
  canvas.__regions = [];
  items.forEach((s, i) => {
    const cx = m.left + slot * (i + 0.5);
    const x = cx - barW / 2;
    const positive = s.value >= 0;
    const yTop = yOf(Math.max(s.value, 0));
    const yBot = yOf(Math.min(s.value, 0));
    const h = Math.max(yBot - yTop, 1);
    ctx.fillStyle = positive ? C.blue : C.critical;
    dataBar(ctx, x, yTop, barW, h, positive);
    canvas.__regions.push({ x: m.left + slot * i, y: m.top, w: slot, h: plotH,
      label: s.name + "　" + manFull(s.value) });

    // 値ラベル（データ端の外側・インク色）
    ctx.fillStyle = C.ink;
    ctx.font = "10.5px " + FONT;
    ctx.textAlign = "center";
    if (positive) { ctx.textBaseline = "bottom"; ctx.fillText(man(s.value), cx, yTop - 4); }
    else { ctx.textBaseline = "top"; ctx.fillText(man(s.value), cx, yBot + 4); }

    // X軸ラベル
    ctx.fillStyle = C.ink2;
    ctx.font = "10.5px " + FONT;
    ctx.textBaseline = "top";
    ctx.fillText(s.short || s.name, cx, m.top + plotH + 16);
  });
  attachHover(canvas);
}

// ============================================================
// BS構成図：2本の積み上げ列（面積比例・2pxサーフェスギャップ）
// left/right: [{name, value, color}]（valueはすべて0以上を前提。負は呼出し側で除外）
// ============================================================
function bsChart(canvas, left, right, cssH) {
  const { ctx, W, H } = setup(canvas, cssH);
  const m = { top: 30, right: 16, bottom: 12, left: 16 };
  const plotW = W - m.left - m.right, plotH = H - m.top - m.bottom;
  const colGap = Math.min(plotW * 0.12, 44);
  const colW = (plotW - colGap) / 2;
  const sum = arr => arr.reduce((s, b) => s + b.value, 0);
  const basis = Math.max(sum(left), sum(right)) || 1;
  const GAP = 2; // サーフェスギャップ

  // 列見出し（インク色）
  ctx.fillStyle = C.ink2;
  ctx.font = "700 12px " + FONT;
  ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
  ctx.fillText("資産", m.left + colW / 2, m.top - 10);
  ctx.fillText("負債・純資産", m.left + colW + colGap + colW / 2, m.top - 10);

  canvas.__regions = [];
  function column(x, blocks) {
    let y = m.top;
    blocks.forEach((b, i) => {
      const hFull = b.value / basis * plotH;
      const h = Math.max(hFull - (i < blocks.length - 1 ? GAP : 0), 1);
      ctx.fillStyle = b.color;
      ctx.fillRect(x, y, colW, h);
      canvas.__regions.push({ x, y, w: colW, h, label: b.name + "　" + manFull(b.value) });

      // ブロック内ラベル：収まる場合のみ（輝度で白/インクを選択）
      if (h >= 30) {
        const lum = parseInt(b.color.slice(1, 3), 16) * 0.299 + parseInt(b.color.slice(3, 5), 16) * 0.587 + parseInt(b.color.slice(5, 7), 16) * 0.114;
        ctx.fillStyle = lum > 150 ? C.ink : "#ffffff";
        ctx.textAlign = "center";
        const cy = y + h / 2;
        ctx.font = "11px " + FONT; ctx.textBaseline = "bottom";
        ctx.fillText(b.name, x + colW / 2, cy - 1);
        ctx.font = "10px " + FONT; ctx.textBaseline = "top";
        ctx.fillText(man(b.value), x + colW / 2, cy + 2);
      }
      y += hFull;
    });
  }
  column(m.left, left);
  column(m.left + colW + colGap, right);
  attachHover(canvas);
}

// ============================================================
// 3期比較：スモールマルチプル 2×2（X=年度・色=年度オーディナル青）
// series: [{name, unit("万円"|"％"), values:[数値|null]}]
// ============================================================
function trendChart(canvas, years, series, cssH) {
  const { ctx, W, H } = setup(canvas, cssH);
  const cols = 2, rows = Math.ceil(series.length / 2);
  const outer = { top: 4, right: 6, bottom: 4, left: 6 };
  const gapX = 26, gapY = 26;
  const cellW = (W - outer.left - outer.right - gapX * (cols - 1)) / cols;
  const cellH = (H - outer.top - outer.bottom - gapY * (rows - 1)) / rows;
  canvas.__regions = [];

  function niceCeil(v) {
    if (!(v > 0)) return 1;
    const pow = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / pow;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
  }
  const fmtVal = (s, v) => s.unit === "％"
    ? v.toLocaleString("ja-JP", { maximumFractionDigits: 1 }) + "%"
    : Math.round(v).toLocaleString("ja-JP") + "万";

  function mini(s, X, Y, Wc, Hc) {
    // タイトル（科目名＋単位）
    ctx.fillStyle = C.ink;
    ctx.font = "700 11.5px " + FONT;
    ctx.textAlign = "left"; ctx.textBaseline = "top";
    ctx.fillText(s.name + "（" + s.unit + "）", X, Y);

    const vals = s.values.filter(v => v != null && isFinite(v));
    if (!vals.length) {
      ctx.fillStyle = C.muted; ctx.font = "11px " + FONT;
      ctx.fillText("データ不足", X, Y + 22);
      return;
    }
    const pad = { top: 22, right: 6, bottom: 18, left: 42 };
    const px = X + pad.left, py = Y + pad.top;
    const pw = Wc - pad.left - pad.right, ph = Hc - pad.top - pad.bottom;
    const topV = Math.max.apply(null, vals.concat([0]));
    const botV = Math.min.apply(null, vals.concat([0]));
    const aMax = niceCeil(topV || 1);
    const aMin = botV < 0 ? -niceCeil(-botV) : 0;
    const rng = (aMax - aMin) || 1;
    const yOf = v => py + ph * (1 - (v - aMin) / rng);

    // グリッド（3本）＋目盛り
    ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.font = "8.5px " + FONT;
    for (let t = 0; t <= 2; t++) {
      const val = aMin + rng * t / 2, gy = yOf(val);
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(px, gy); ctx.lineTo(px + pw, gy); ctx.stroke();
      ctx.fillStyle = C.muted;
      ctx.fillText(s.unit === "％" ? Math.round(val) + "%" : Math.round(val).toLocaleString("ja-JP"), px - 4, gy);
    }
    const zy = yOf(0);
    ctx.strokeStyle = C.baseline;
    ctx.beginPath(); ctx.moveTo(px, zy); ctx.lineTo(px + pw, zy); ctx.stroke();

    // 年度ごとのバー
    const n = years.length, slot = pw / n, barW = Math.min(slot * 0.6, 24);
    years.forEach((yr, i) => {
      const v = s.values[i];
      // X軸：年度（値の有無に関わらず表示）
      ctx.fillStyle = C.muted; ctx.font = "8.5px " + FONT;
      ctx.textAlign = "center"; ctx.textBaseline = "top";
      ctx.fillText(String(yr), px + slot * (i + 0.5), py + ph + 3);
      if (v == null || !isFinite(v)) return;
      const vy = yOf(v);
      const positive = v >= 0;
      const top = Math.min(vy, zy), bh = Math.max(Math.abs(vy - zy), 1);
      const bx = px + slot * i + (slot - barW) / 2;
      ctx.fillStyle = yearRampColor(i, n);
      dataBar(ctx, bx, top, barW, bh, positive);
      canvas.__regions.push({ x: px + slot * i, y: py, w: slot, h: ph,
        label: yr + "年 " + s.name + "　" + fmtVal(s, v) });
      // 値ラベル（バー幅が十分なときのみ・インク色）
      if (barW >= 16) {
        ctx.fillStyle = C.ink2; ctx.font = "8.5px " + FONT; ctx.textAlign = "center";
        if (positive) { ctx.textBaseline = "bottom"; ctx.fillText(fmtVal(s, v), bx + barW / 2, vy - 2); }
        else { ctx.textBaseline = "top"; ctx.fillText(fmtVal(s, v), bx + barW / 2, vy + 2); }
      }
    });
  }

  series.forEach((s, si) => {
    const X = outer.left + (si % cols) * (cellW + gapX);
    const Y = outer.top + Math.floor(si / cols) * (cellH + gapY);
    mini(s, X, Y, cellW, cellH);
  });
  attachHover(canvas);
}

global.HaruCharts = { barChart, bsChart, trendChart, yearRampColor, COLORS: C };

})(typeof window !== "undefined" ? window : globalThis);
