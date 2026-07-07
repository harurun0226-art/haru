/* =====================================================================
 * app.js — 診断ページコントローラ
 * アップロード（CSV/Excel/サンプル）→ Phase1エンジン → 結果レンダリング。
 * 全処理ブラウザ内。外部送信なし（Excel読込のSheetJSはライブラリ取得のみ）。
 * ===================================================================== */
(function () {
"use strict";

const DEFS = HaruEngine.METRIC_DEFS;
const LABELS = HaruAccounts.CATEGORY_LABELS;
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---- 表示フォーマット ----
const yen = v => (v < 0 ? "−" : "") + "¥" + Math.abs(v).toLocaleString("ja-JP");
function metricValueText(mr, opts) {
  opts = opts || {};
  if (!mr) return { text: "判定不可", cls: "na" };
  if (mr.status === "ok") {
    let t;
    if (mr.unit === "円") t = yen(mr.value);
    else if (mr.unit === "回") t = mr.value.toLocaleString("ja-JP", { maximumFractionDigits: 2 }) + "回";
    else if (mr.unit === "日") t = mr.value.toLocaleString("ja-JP", { maximumFractionDigits: 1 }) + "日";
    else t = (opts.signed && mr.value >= 0 ? "+" : "") + mr.value.toLocaleString("ja-JP", { maximumFractionDigits: 1 }) + (mr.unit || "");
    return { text: t, cls: mr.value < 0 ? "negative" : "ok" };
  }
  if (mr.status === "qualitative") return { text: mr.label, cls: "ok", note: mr.detail };
  if (mr.status === "excluded") {
    const raw = (mr.rawValue != null) ? `（参考値 ${mr.rawValue.toLocaleString("ja-JP", { maximumFractionDigits: 1 })}%）` : "";
    return { text: mr.reason + raw, cls: "na" };
  }
  return { text: mr.reason, cls: "na" };
}

const LEVEL_LABEL = { good: "良好", fair: "平均圏", caution: "注意", bad: "要改善", na: "判定不可" };

// ---- 状態 ----
let S = null;   // {data, analysis, score, comments, sourceName}
const provider = HaruComments.createRuleBasedProvider();

// ============================================================
// 診断実行
// ============================================================
function runWithData(data, sourceName) {
  const analysis = HaruEngine.analyze(data);
  const score = HaruScore.computeScore(analysis);
  const comments = provider.generate(analysis, score);
  S = { data, analysis, score, comments, sourceName: sourceName || "アップロードファイル" };
  renderAll();
  $("view-upload").hidden = true;
  $("view-result").hidden = false;
  window.scrollTo(0, 0);
  drawCharts(); // 表示後（幅確定後）に描画
}
function runDiagnosis(csvText, opts) {
  runWithData(HaruParse.parseCSV(csvText, { unit: opts.unit || "yen" }), opts.sourceName);
}

function backToUpload() {
  $("view-result").hidden = true;
  $("view-confirm").hidden = true;
  $("view-upload").hidden = false;
  setStatus("", "");
  setReadStatus("", "");
  window.scrollTo(0, 0);
}

// ============================================================
// レンダリング
// ============================================================
function renderAll() {
  const { analysis, score, comments } = S;
  const p = analysis.latest;
  const periodText = p === "single" ? "単年度（年度指定なし）"
    : analysis.periods.length > 1 ? `${analysis.periods[0]}年度〜${p}年度（${analysis.periods.length}期）` : `${p}年度`;
  const today = new Date().toLocaleDateString("ja-JP", { year: "numeric", month: "long", day: "numeric" });
  const unitLabel = HaruParse.UNIT_LABELS[S.data.sourceUnit] || "円";

  // ヘッダー・表紙
  $("meta-source").textContent = S.sourceName;
  $("meta-period").textContent = periodText;
  ["cover-date", "premise-date"].forEach(id => { $(id).textContent = today; });
  ["cover-period", "premise-period"].forEach(id => { $(id).textContent = periodText; });
  ["cover-unit", "premise-unit"].forEach(id => { $(id).textContent = unitLabel + "（内部計算は円）"; });
  ["cover-source", "premise-source"].forEach(id => { $(id).textContent = S.sourceName; });

  renderAlerts();
  renderScore(score);
  renderKpis();
  renderComments(comments);
  renderIssues(comments);
  renderMetricsTable();
  renderDataUsage();
  renderTools(comments);
}

// ---- 警告（パース警告・整合チェック不一致） ----
function renderAlerts() {
  const { analysis } = S;
  const msgs = analysis.warnings.slice();
  analysis.periods.forEach(p => {
    analysis.byPeriod[p].checks.forEach(c => {
      if (!c.ok) msgs.push(`【整合チェック不一致】${p === "single" ? "" : p + "年度："}${c.name} — ${c.detail}。入力データをご確認ください。`);
    });
  });
  const box = $("alerts");
  box.innerHTML = msgs.map(msg => `<div class="alert warn">⚠ ${esc(msg)}</div>`).join("");
}

// ---- 総合スコア＋軸メーター＋配点根拠 ----
function meterColor(ratio) {
  return ratio >= 0.75 ? "#0ca30c" : ratio >= 0.5 ? "#fab219" : ratio >= 0.25 ? "#ec835a" : "#d03b3b";
}
function renderScore(score) {
  const AXES = ["収益性", "安全性", "効率性", "成長性", "資金繰り"];
  if (!score || score.total === null) {
    $("score-num").innerHTML = `<span style="font-size:22px;color:var(--muted)">算出不可</span>`;
    $("score-note").textContent = "採点可能な指標がありませんでした。";
  } else {
    $("score-num").innerHTML = `${score.total.toLocaleString("ja-JP", { maximumFractionDigits: 1 })}<small>/100</small>`;
    $("score-note").textContent = `採点対象 ${score.rules.length}指標（配点合計${score.maxAvailable}点を100点換算）`;
  }
  const axisMap = {};
  (score ? score.axes : []).forEach(a => { axisMap[a.axis] = a; });
  $("axis-meters").innerHTML = AXES.map(name => {
    const a = axisMap[name];
    if (!a) {
      const ex = (score ? score.excludedRules : []).filter(r => r.axis === name);
      const reason = ex.length ? ex[0].reason : "対象指標なし";
      return `<div class="meter-row na"><span class="name">${name}</span>` +
        `<span class="track"></span><span class="val" style="font-size:11px">${esc(reason.length > 14 ? "評価対象外" : reason)}</span></div>`;
    }
    const ratio = Math.max(0, Math.min(a.ratio, 1));
    return `<div class="meter-row"><span class="name">${name}</span>` +
      `<span class="track"><span class="fill" style="width:${(ratio * 100).toFixed(0)}%;background:${meterColor(ratio)}"></span></span>` +
      `<span class="val">${a.earned}/${a.max}点</span></div>`;
  }).join("");

  // 配点根拠テーブル（除外指標も理由つきで明示）
  const rows = (score ? score.rules : []).map(r => {
    const v = r.value != null ? r.value.toLocaleString("ja-JP", { maximumFractionDigits: 2 }) : "—";
    const method = r.type === "positive" ? "プラスなら満点" : `目安値${r.targetLabel}で満点（比例配点・上限あり）`;
    return `<tr><td>${r.axis}</td><td>${DEFS[r.metric].name}</td><td>${method}</td>` +
      `<td class="num">${v}</td><td class="num">${r.earned} / ${r.points}点</td></tr>`;
  }).join("");
  const exRows = (score ? score.excludedRules : []).map(r =>
    `<tr><td>${r.axis}</td><td>${DEFS[r.metric].name}</td><td class="na" colspan="2">${esc(r.reason)}</td>` +
    `<td class="num na">対象外（${r.points}点分を除外）</td></tr>`).join("");
  $("score-basis-body").innerHTML = rows + exRows;
}

// ---- 主要指標カード ----
function renderKpis() {
  const entry = S.analysis.byPeriod[S.analysis.latest];
  const items = [
    { key: "opMargin", src: entry.metrics }, { key: "equityRatio", src: entry.metrics },
    { key: "currentRatio", src: entry.metrics }, { key: "assetTurnover", src: entry.metrics },
    { key: "salesGrowth", src: entry.growth, signed: true }, { key: "cfOperating", src: entry.metrics },
  ];
  $("kpi-grid").innerHTML = items.map(it => {
    const mr = it.src[it.key];
    const v = metricValueText(mr, { signed: it.signed });
    const cls = v.cls === "na" ? "na" : v.cls === "negative" ? "negative" : "";
    const valHtml = v.cls === "na" ? `<p class="value na-text">${esc(v.text)}</p>` : `<p class="value">${esc(v.text)}</p>`;
    return `<div class="kpi ${cls}"><p class="label">${DEFS[it.key].name}</p>${valHtml}` +
      `<p class="note">${DEFS[it.key].formula}</p></div>`;
  }).join("");
}

// ---- チャート ----
function drawCharts() {
  const { analysis } = S;
  const p = analysis.latest;
  const agg = analysis.byPeriod[p].agg;

  // PL：損益段階（存在する段階のみ）
  const plStages = [
    { name: "売上高", short: "売上", value: agg.pl.revenue },
    { name: "売上総利益", short: "粗利", value: agg.pl.grossProfit },
    { name: "営業利益", short: "営業", value: agg.pl.operatingIncome },
    { name: "経常利益", short: "経常", value: agg.pl.ordinaryIncome },
    { name: "当期純利益", short: "純利益", value: agg.pl.netIncome },
  ].filter(s => s.value !== undefined);
  if (plStages.length >= 2) {
    $("pl-na").hidden = true; $("pl-canvas").hidden = false;
    HaruCharts.barChart($("pl-canvas"), plStages, 280);
    $("pl-legend").innerHTML = `<span><i style="background:#2a78d6"></i>プラスの段階</span><span><i style="background:#d03b3b"></i>マイナスの段階</span>`;
  } else {
    $("pl-canvas").hidden = true; $("pl-na").hidden = false;
    $("pl-na").textContent = "PLデータが不足しているため損益構造図は表示できません。";
  }

  // BS：構成図（債務超過時・データ不足時は表示しない＝誤った面積表現をしない）
  const bs = agg.bs;
  const bsNa = $("bs-na"), bsCv = $("bs-canvas");
  const Cc = HaruCharts.COLORS;
  let left = null, right = null;
  if (bs.currentAssets !== undefined && bs.fixedAssets !== undefined) {
    left = [{ name: "流動資産", value: bs.currentAssets, color: Cc.blue },
            { name: "固定資産", value: bs.fixedAssets, color: Cc.blueLight }];
  } else if (bs.totalAssets !== undefined) {
    left = [{ name: "総資産", value: bs.totalAssets, color: Cc.blue }];
  }
  if (bs.currentLiabilities !== undefined && bs.fixedLiabilities !== undefined && bs.equity !== undefined) {
    right = [{ name: "流動負債", value: bs.currentLiabilities, color: Cc.red },
             { name: "固定負債", value: bs.fixedLiabilities, color: Cc.redLight },
             { name: "純資産", value: bs.equity, color: Cc.aqua }];
  } else if (bs.totalLiabilities !== undefined && bs.equity !== undefined) {
    right = [{ name: "負債合計", value: bs.totalLiabilities, color: Cc.red },
             { name: "純資産", value: bs.equity, color: Cc.aqua }];
  }
  const negEquity = bs.equity !== undefined && bs.equity < 0;
  if (left && right && !negEquity) {
    bsNa.hidden = true; bsCv.hidden = false;
    HaruCharts.bsChart(bsCv, left, right, 280);
    $("bs-legend").innerHTML = `<span><i style="background:${Cc.blue}"></i>資産</span>` +
      `<span><i style="background:${Cc.red}"></i>負債</span><span><i style="background:${Cc.aqua}"></i>純資産</span>`;
  } else {
    bsCv.hidden = true; bsNa.hidden = false; $("bs-legend").innerHTML = "";
    bsNa.textContent = negEquity
      ? `債務超過（純資産 ${yen(bs.equity)}）のため、面積比例の構成図は表示できません。負債合計 ${bs.totalLiabilities !== undefined ? yen(bs.totalLiabilities) : "—"} が資産合計 ${bs.totalAssets !== undefined ? yen(bs.totalAssets) : "—"} を上回っています。`
      : "BSデータが不足しているため財務体質図は表示できません。";
  }

  // CF：データがある場合のみ
  const hasCf = S.analysis.availability[p].cf;
  if (hasCf) {
    $("cf-na").hidden = true; $("cf-canvas").hidden = false;
    const cf = agg.cf;
    const items = [
      { name: "営業CF", short: "営業", value: cf.cfOperating },
      { name: "投資CF", short: "投資", value: cf.cfInvesting },
      { name: "財務CF", short: "財務", value: cf.cfFinancing },
    ].filter(s => s.value !== undefined);
    if (cf.cfOperating !== undefined && cf.cfInvesting !== undefined && cf.cfFinancing !== undefined) {
      items.push({ name: "現金増減", short: "現金増減", value: cf.cfOperating + cf.cfInvesting + cf.cfFinancing });
    }
    HaruCharts.barChart($("cf-canvas"), items, 280);
    $("cf-legend").innerHTML = `<span><i style="background:#2a78d6"></i>プラス（流入）</span><span><i style="background:#d03b3b"></i>マイナス（流出）</span>`;
  } else {
    $("cf-canvas").hidden = true; $("cf-na").hidden = false; $("cf-legend").innerHTML = "";
    $("cf-na").textContent = "CFデータなし：キャッシュフロー計算書が取り込まれていません。資金効率は効率性の回転期間（売上債権・棚卸資産・買入債務）をご参照ください。";
  }

  // 3期比較：複数年度がある場合のみ
  const years = S.analysis.periods.filter(x => x !== "single");
  if (years.length >= 2) {
    $("trend-card").hidden = false;
    const get = (p2, fn) => { const e = S.analysis.byPeriod[p2]; const v = fn(e); return (v == null || !isFinite(v)) ? null : v; };
    const series = [
      { name: "売上高", unit: "万円", values: years.map(y => get(y, e => e.agg.pl.revenue !== undefined ? e.agg.pl.revenue / 10000 : null)) },
      { name: "営業利益", unit: "万円", values: years.map(y => get(y, e => e.agg.pl.operatingIncome !== undefined ? e.agg.pl.operatingIncome / 10000 : null)) },
      { name: "当期純利益", unit: "万円", values: years.map(y => get(y, e => e.agg.pl.netIncome !== undefined ? e.agg.pl.netIncome / 10000 : null)) },
      { name: "自己資本比率", unit: "％", values: years.map(y => get(y, e => e.metrics.equityRatio.status === "ok" ? e.metrics.equityRatio.value : null)) },
    ];
    HaruCharts.trendChart($("trend-canvas"), years, series, 400);
    $("trend-legend").innerHTML = years.map((y, i) =>
      `<span><i style="background:${HaruCharts.yearRampColor(i, years.length)}"></i>${y}年</span>`).join("");
  } else {
    $("trend-card").hidden = true;
  }
}

// ---- 5観点コメント ----
function renderComments(comments) {
  $("comment-sections").innerHTML = comments.sections.map(sec => {
    const basis = sec.basis.map(b => `<span class="b-item">${esc(b.text)}</span>`).join("");
    return `<div class="comment-sec"><h3>${esc(sec.axis)}` +
      `<span class="level-chip level-${sec.level}">${LEVEL_LABEL[sec.level] || sec.level}</span></h3>` +
      `<p class="body">${esc(sec.text)}</p>` +
      `<p class="basis-list">根拠：${basis}</p></div>`;
  }).join("");
  $("comment-summary").textContent = comments.summary;
}

// ---- 課題トップ3＋改善アクション ----
function renderIssues(comments) {
  if (!comments.issues.length) {
    $("issues").innerHTML = `<div class="no-issue">主要指標からは、直ちに改善が必要と判定される項目は検出されませんでした。定期的なデータ更新による継続確認をおすすめします。</div>`;
    return;
  }
  $("issues").innerHTML = comments.issues.map((it, i) => {
    const why = it.basis.map(b => `<b>${esc(b.text)}</b>（${esc(b.formula)}）`).join("、");
    return `<div class="issue"><h3><span class="rank">課題${i + 1}</span>${esc(it.title)}</h3>` +
      `<p class="action">${esc(it.action)}</p>` +
      `<p class="why">このアクションの根拠：${why} が判定基準に該当したため。</p></div>`;
  }).join("");
}

// ---- 計算根拠（全指標テーブル） ----
function renderMetricsTable() {
  const entry = S.analysis.byPeriod[S.analysis.latest];
  const naList = [];
  const rows = Object.keys(DEFS).map(key => {
    const mr = entry.metrics[key] !== undefined ? entry.metrics[key] : entry.growth[key];
    const v = metricValueText(mr, { signed: /Growth$/.test(key) });
    if (v.cls === "na") naList.push(DEFS[key].name);
    const cls = v.cls === "na" ? ' class="na"' : "";
    return `<tr><td>${DEFS[key].name}</td><td style="color:var(--muted)">${DEFS[key].formula}</td>` +
      `<td class="num"${cls}>${esc(v.text)}${v.note ? `<br><small>${esc(v.note)}</small>` : ""}</td></tr>`;
  }).join("");
  $("metrics-body").innerHTML = rows;
  $("na-list").textContent = naList.length ? naList.join("、") : "なし（全指標を算出できました）";
}

// ---- 使ったデータ／使えなかったデータ ----
function renderDataUsage() {
  const { analysis } = S;
  const p = analysis.latest;
  const entry = analysis.byPeriod[p];
  const derivedMap = {};
  entry.derived.forEach(d => { derivedMap[d.category] = d; });
  const ST_NAMES = { pl: "損益計算書", bs: "貸借対照表", cf: "キャッシュフロー" };
  const rows = [];
  ["pl", "bs", "cf"].forEach(st => {
    Object.keys(entry.agg[st]).forEach(cat => {
      const d = derivedMap[cat];
      rows.push(`<tr><td>${ST_NAMES[st]}</td><td>${LABELS[cat] || cat}</td>` +
        `<td class="num">${yen(entry.agg[st][cat])}</td>` +
        `<td>${d ? `導出（${esc(d.formula)}${d.notes.length ? "・" + esc(d.notes.join("、")) : ""}）` : "入力値"}</td></tr>`);
    });
  });
  $("used-body").innerHTML = rows.join("") || `<tr><td colspan="4" class="na">なし</td></tr>`;

  const un = analysis.unclassified;
  $("unused-body").innerHTML = un.length
    ? un.map(u => `<tr><td>${esc(u.accountName)}</td><td>${esc(u.period === "single" ? "—" : u.period)}</td>` +
        `<td class="num">${yen(u.amount)}</td><td class="na">科目を分類できず、集計対象外</td></tr>`).join("")
    : `<tr><td colspan="4" style="color:var(--good-text)">なし（すべての行を分類できました）</td></tr>`;
}

// ---- おすすめツール（広告枠・プレースホルダー） ----
const TOOLS = [
  { id: "accounting", title: "クラウド会計ソフト", desc: "日々の記帳と月次の試算表作成を自動化し、財務状況を早期に把握できます。", forIssues: ["opMarginNegative", "lowOpMargin", "lowEquity", "insolvency"] },
  { id: "invoice", title: "請求書・入金管理ツール", desc: "請求漏れ・入金遅延の管理を自動化し、回収サイトの改善に役立ちます。", forIssues: ["lowCurrentRatio", "receivableGap", "negativeOpCf"] },
  { id: "inventory", title: "在庫管理ツール", desc: "在庫の見える化と発注量の最適化で、滞留在庫の削減に役立ちます。", forIssues: ["slowInventory"] },
];
function renderTools(comments) {
  const issueIds = comments.issues.map(i => i.id);
  const sorted = TOOLS.slice().sort((a, b) => {
    const am = a.forIssues.some(id => issueIds.indexOf(id) >= 0) ? 0 : 1;
    const bm = b.forIssues.some(id => issueIds.indexOf(id) >= 0) ? 0 : 1;
    return am - bm;
  });
  $("tools-grid").innerHTML = sorted.map(t =>
    `<div class="tool-card"><h3><span class="ad-label">広告</span>${esc(t.title)}</h3>` +
    `<p>${esc(t.desc)}</p>` +
    `<a class="btn" href="#" onclick="return false;" rel="sponsored nofollow" aria-disabled="true">リンク準備中</a></div>`).join("");
}

// ============================================================
// アップロードUI
// ============================================================
function setStatus(msg, cls) {
  const el = $("upload-status");
  el.textContent = msg;
  el.className = "upload-status" + (cls ? " " + cls : "");
}

function handleFile(file) {
  if (!file) return;
  const lower = (file.name || "").toLowerCase();
  const isExcel = lower.endsWith(".xlsx") || lower.endsWith(".xls");
  const unit = $("unit-select").value;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      if (isExcel) {
        if (typeof XLSX === "undefined") throw new Error("Excel読込ライブラリの読み込みに失敗しました。通信環境をご確認いただくか、CSVでお試しください。");
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
        runWithData(HaruParse.parseWorkbook(wb, { unit }), file.name);
      } else {
        runDiagnosis(e.target.result, { unit, sourceName: file.name });
      }
    } catch (err) {
      setStatus("読み込みエラー：" + err.message, "err");
    }
  };
  reader.onerror = () => setStatus("ファイルを読み込めませんでした。", "err");
  if (isExcel) reader.readAsArrayBuffer(file);
  else reader.readAsText(file, "UTF-8");
}

function loadSample(key) {
  const s = HaruSamples[key];
  if (!s) { setStatus("サンプルが見つかりません：" + key, "err"); return; }
  try {
    runDiagnosis(s.csv, { unit: s.unit, sourceName: s.name });
  } catch (err) {
    setStatus("サンプル読み込みエラー：" + err.message, "err");
  }
}

// ============================================================
// 読み取り確認・修正画面（Phase 3）
// adapter（readers.js）の出力は確定値にせず、必ずこの画面を経由する
// ============================================================
let M = null;   // 確認モデル（HaruReadCheck.buildModel の戻り値）
const RC = HaruReadCheck;
const mockReader = HaruReaders.createMockReaderProvider();
const manualReader = HaruReaders.createManualEntryProvider();

function setReadStatus(msg, cls) {
  const el = $("read-status");
  if (!el) return;
  el.textContent = msg;
  el.className = "upload-status" + (cls ? " " + cls : "");
}

function showConfirm(readResult) {
  M = RC.buildModel(readResult);
  renderConfirm();
  $("view-upload").hidden = true;
  $("view-result").hidden = true;
  $("view-confirm").hidden = false;
  window.scrollTo(0, 0);
}

function renderConfirm() {
  $("confirm-demo-banner").hidden = !M.demo;
  const pv = $("confirm-preview");
  if (M.preview.kind === "image" && M.preview.dataUrl) {
    pv.innerHTML = `<img src="${M.preview.dataUrl}" alt="元ファイルのプレビュー">`;
  } else {
    pv.textContent = M.sourceName === "手入力データ"
      ? "手入力モード（元ファイルなし）"
      : "プレビューなし（PDFのサムネイル表示は準備中）";
  }
  $("confirm-filename").textContent = M.sourceName;
  $("confirm-unit").value = M.unit;
  renderConfirmTable();
  renderConfirmChecks();
}

function confidenceBadge(it) {
  if (it.source === "manual") return `<span class="conf-badge manual">手入力</span>`;
  const pctv = Math.round(it.confidence * 100);
  return it.confidence < RC.CONFIDENCE_THRESHOLD
    ? `<span class="conf-badge low">要確認 ${pctv}%</span>`
    : `<span class="conf-badge ok">${pctv}%</span>`;
}
function categoryBadge(it) {
  if (it.category === "unclassified") return `<span class="cat-badge uncls">分類不能</span>`;
  const ST = { pl: "PL", bs: "BS", cf: "CF" };
  return `<span class="cat-badge">${ST[it.statement] || ""}・${LABELS[it.category]}</span>`;
}
function rowHtml(it) {
  const cls = it.excluded ? "excluded" : (it.confidence < RC.CONFIDENCE_THRESHOLD ? "lowconf" : "");
  return `<tr class="${cls}" data-row="${it.id}">` +
    `<td><input type="text" value="${esc(it.accountName)}" data-id="${it.id}" data-field="accountName" ${it.excluded ? "disabled" : ""} placeholder="科目名"></td>` +
    `<td><input type="text" value="${esc(it.period)}" data-id="${it.id}" data-field="period" ${it.excluded ? "disabled" : ""} placeholder="年度"></td>` +
    `<td><input type="text" class="num${it.invalid ? " bad" : ""}" value="${esc(it.amountRaw)}" data-id="${it.id}" data-field="amountRaw" ${it.excluded ? "disabled" : ""} placeholder="金額"></td>` +
    `<td data-cell="cat">${categoryBadge(it)}</td>` +
    `<td data-cell="conf">${confidenceBadge(it)}</td>` +
    `<td><button class="btn-mini" data-exclude="${it.id}">${it.excluded ? "復元" : "除外"}</button></td>` +
    `</tr>`;
}
function renderConfirmTable() {
  $("confirm-tbody").innerHTML = M.items.map(rowHtml).join("");
}

function renderConfirmChecks() {
  const checks = RC.runQualityChecks(M);
  const ICON = { error: "✖", warn: "⚠", info: "ℹ" };
  let html = checks.map(c =>
    `<div class="check-item ${c.level}"><span class="ico">${ICON[c.level]}</span><span>${esc(c.message)}</span></div>`).join("");
  if (!checks.some(c => c.level === "error" || c.level === "warn")) {
    html = `<div class="check-item ok"><span class="ico">✓</span><span>品質チェック：重大な不整合は検出されませんでした。内容を確認のうえ「分析へ進む」を押してください。</span></div>` + html;
  }
  $("confirm-checks").innerHTML = html;
}

// 行編集：フォーカスを失わないよう、入力中はモデルとバッジのみ更新
let checkTimer;
function onConfirmInput(e) {
  const t = e.target;
  if (!t.dataset || !t.dataset.field) return;
  RC.updateItem(M, t.dataset.id, t.dataset.field, t.value);
  const it = M.items.filter(x => x.id === t.dataset.id)[0];
  const tr = t.closest("tr");
  if (it && tr) {
    tr.querySelector('[data-cell="cat"]').innerHTML = categoryBadge(it);
    tr.querySelector('[data-cell="conf"]').innerHTML = confidenceBadge(it);
    tr.className = it.excluded ? "excluded" : (it.confidence < RC.CONFIDENCE_THRESHOLD ? "lowconf" : "");
    const amtInput = tr.querySelector('[data-field="amountRaw"]');
    if (amtInput) amtInput.classList.toggle("bad", !!it.invalid);
  }
  clearTimeout(checkTimer);
  checkTimer = setTimeout(renderConfirmChecks, 250);
}

function confirmProceed() {
  try {
    const fd = RC.toFinancialData(M);
    const label = M.demo ? "（デモ読み取り・確認済み）" : "（読み取り確認済み）";
    runWithData(fd, M.sourceName + label);
  } catch (err) {
    renderConfirmChecks();
    $("confirm-checks").insertAdjacentHTML("afterbegin",
      `<div class="check-item error"><span class="ico">✖</span><span>${esc(err.message)}</span></div>`);
    window.scrollTo(0, 0);
  }
}

// テスト・デモ用：ファイルなしで仮読み取り結果を直接生成
function mockReadResult(variant) {
  return {
    status: "ok",
    sourceName: "デモ読み取りサンプル（" + (variant === "clean" ? "誤読なし" : variant === "none" ? "検出なし" : "誤読あり") + "）",
    preview: { kind: "none" },
    unitGuess: "thousand",
    demo: true,
    items: mockReader._mock.mockItems(variant),
  };
}

// ---- イベント ----
(function init() {
  const input = $("file-input");
  const zone = $("dropzone");
  input.addEventListener("change", () => { handleFile(input.files[0]); input.value = ""; });
  ["dragenter", "dragover"].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.add("drag"); }));
  ["dragleave", "dragend"].forEach(ev => zone.addEventListener(ev, e => { e.preventDefault(); zone.classList.remove("drag"); }));
  zone.addEventListener("drop", e => {
    e.preventDefault(); zone.classList.remove("drag");
    if (e.dataTransfer && e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
  });
  document.querySelectorAll("[data-sample]").forEach(btn =>
    btn.addEventListener("click", () => loadSample(btn.getAttribute("data-sample"))));
  $("btn-back").addEventListener("click", backToUpload);
  $("btn-pdf").addEventListener("click", () => window.print());
  // 印刷（PDF出力）時は配点根拠を必ず展開して出力する
  let detailsWasOpen = null;
  window.addEventListener("beforeprint", () => {
    const d = document.querySelector("details.basis");
    if (d) { detailsWasOpen = d.open; d.open = true; }
  });
  window.addEventListener("afterprint", () => {
    const d = document.querySelector("details.basis");
    if (d && detailsWasOpen !== null) { d.open = detailsWasOpen; detailsWasOpen = null; }
  });
  let rT;
  window.addEventListener("resize", () => {
    if (!S || $("view-result").hidden) return;
    clearTimeout(rT); rT = setTimeout(drawCharts, 150);
  });
  // ---- 読み取り（Phase 3）----
  const readInput = $("read-input");
  readInput.addEventListener("change", () => {
    const file = readInput.files[0];
    readInput.value = "";
    if (!file) return;
    setReadStatus("読み取り中…", "");
    mockReader.read(file).then(res => {
      if (res.status === "unreadable") {
        setReadStatus("読み取り不可：" + res.reason, "err");
      } else {
        setReadStatus("", "");
        showConfirm(res);
      }
    });
  });
  $("btn-manual").addEventListener("click", () => {
    manualReader.read().then(showConfirm);
  });
  // 確認画面
  $("confirm-tbody").addEventListener("input", onConfirmInput);
  $("confirm-tbody").addEventListener("click", e => {
    const id = e.target && e.target.dataset ? e.target.dataset.exclude : null;
    if (!id) return;
    const it = M.items.filter(x => x.id === id)[0];
    if (it) { it.excluded = !it.excluded; renderConfirmTable(); renderConfirmChecks(); }
  });
  $("confirm-unit").addEventListener("change", () => { M.unit = $("confirm-unit").value; renderConfirmChecks(); });
  $("btn-add-row").addEventListener("click", () => {
    const lastPeriod = M.items.length ? M.items[M.items.length - 1].period : "";
    RC.addItem(M, lastPeriod);
    renderConfirmTable(); renderConfirmChecks();
    const rows = $("confirm-tbody").querySelectorAll("tr");
    const inp = rows[rows.length - 1].querySelector("input");
    if (inp) inp.focus();
  });
  $("btn-reset-model").addEventListener("click", () => { RC.resetModel(M); renderConfirm(); });
  $("btn-confirm-back").addEventListener("click", backToUpload);
  $("btn-proceed").addEventListener("click", confirmProceed);

  // URLパラメータ ?sample=normal 等で自動実行（デモ・テスト用）
  const m = location.search.match(/[?&]sample=([a-z]+)/);
  if (m && HaruSamples[m[1]]) loadSample(m[1]);
  // ?mockread=default|clean|none で確認画面を直接表示（&autogo=1 でそのまま確定）
  const mr = location.search.match(/[?&]mockread=(default|clean|none)/);
  if (mr) {
    showConfirm(mockReadResult(mr[1]));
    if (/[?&]autogo=1/.test(location.search)) confirmProceed();
  }
})();

})();
