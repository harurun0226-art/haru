/* =====================================================================
 * engine.js — 財務指標計算エンジン（固定計算部分。コメント生成とは完全分離）
 *
 * 原則（Fable5 §0・§4）：
 *  - 情報不足時は推測・補完しない。指標は必ず MetricResult で状態を返す：
 *      { status:"ok",        value, unit }                    … 算出成功
 *      { status:"na",        reason }                         … 算出不可・データ不足
 *      { status:"excluded",  reason, rawValue }               … 債務超過等で評価対象外（参考値は保持）
 *      { status:"qualitative", label, detail }                … 黒字転換など定性表示
 *  - 会計恒等式による導出（売上総利益＝売上高−売上原価 等）のみ許可し、
 *    導出した値は derived[] に根拠つきで記録する。
 *  - 貸借一致・PL整合のチェック結果を checks[] に返す（不一致は警告）。
 * ===================================================================== */
(function (global) {
"use strict";

// ---- MetricResult ヘルパー ----
const ok = (value, unit) => ({ status: "ok", value, unit });
const na = (reason) => ({ status: "na", reason });
const excluded = (reason, rawValue) => ({ status: "excluded", reason, rawValue });
const qualitative = (label, detail) => ({ status: "qualitative", label, detail: detail || "" });

// ---- 指標定義（名称・単位・計算式：根拠明示・PDF出力用）----
const METRIC_DEFS = {
  grossMargin:        { name: "売上総利益率",       unit: "%",  formula: "売上総利益 ÷ 売上高" },
  opMargin:           { name: "営業利益率",         unit: "%",  formula: "営業利益 ÷ 売上高" },
  ordMargin:          { name: "経常利益率",         unit: "%",  formula: "経常利益 ÷ 売上高" },
  netMargin:          { name: "当期純利益率",       unit: "%",  formula: "当期純利益 ÷ 売上高" },
  roa:                { name: "総資本経常利益率（ROA）", unit: "%", formula: "経常利益 ÷ 総資産" },
  roe:                { name: "自己資本当期純利益率（ROE）", unit: "%", formula: "当期純利益 ÷ 純資産" },
  equityRatio:        { name: "自己資本比率",       unit: "%",  formula: "純資産 ÷ 総資産" },
  currentRatio:       { name: "流動比率",           unit: "%",  formula: "流動資産 ÷ 流動負債" },
  quickRatio:         { name: "当座比率",           unit: "%",  formula: "（流動資産 − 棚卸資産）÷ 流動負債" },
  fixedRatio:         { name: "固定比率",           unit: "%",  formula: "固定資産 ÷ 純資産" },
  fixedLongTermRatio: { name: "固定長期適合率",     unit: "%",  formula: "固定資産 ÷（純資産 ＋ 固定負債）" },
  assetTurnover:      { name: "総資産回転率",       unit: "回", formula: "売上高 ÷ 総資産" },
  receivableDays:     { name: "売上債権回転期間",   unit: "日", formula: "売上債権 ÷（売上高 ÷ 365）" },
  inventoryDays:      { name: "棚卸資産回転期間",   unit: "日", formula: "棚卸資産 ÷（売上原価 ÷ 365）" },
  payableDays:        { name: "買入債務回転期間",   unit: "日", formula: "買入債務 ÷（売上原価 ÷ 365）" },
  marginalProfitRatio:{ name: "限界利益率",         unit: "%",  formula: "（売上高 − 変動費）÷ 売上高" },
  breakEvenSales:     { name: "損益分岐点売上高",   unit: "円", formula: "固定費 ÷ 限界利益率" },
  cfOperating:        { name: "営業CF",             unit: "円", formula: "営業活動によるキャッシュフロー" },
  cfInvesting:        { name: "投資CF",             unit: "円", formula: "投資活動によるキャッシュフロー" },
  cfFinancing:        { name: "財務CF",             unit: "円", formula: "財務活動によるキャッシュフロー" },
  fcf:                { name: "フリーCF",           unit: "円", formula: "営業CF ＋ 投資CF" },
  cashChange:         { name: "現金増減",           unit: "円", formula: "営業CF ＋ 投資CF ＋ 財務CF" },
  salesGrowth:        { name: "売上高成長率",       unit: "%",  formula: "当期売上高 ÷ 前期売上高 − 1" },
  opGrowth:           { name: "営業利益成長率",     unit: "%",  formula: "当期営業利益 ÷ 前期営業利益 − 1" },
  assetGrowth:        { name: "総資産成長率",       unit: "%",  formula: "当期総資産 ÷ 前期総資産 − 1" },
};

// ============================================================
// 1. 集計：共通内部データ形式 → 年度ごとのカテゴリ合計
// ============================================================
function aggregate(data) {
  const byPeriod = {};
  data.periods.forEach(p => {
    byPeriod[p] = { pl: {}, bs: {}, cf: {}, has: { pl: false, bs: false, cf: false } };
  });
  ["pl", "bs", "cf"].forEach(st => {
    (data.statements[st] || []).forEach(e => {
      const bucket = byPeriod[e.period];
      if (!bucket) return; // parse側で除外済みのperiodは無視
      bucket[st][e.category] = (bucket[st][e.category] || 0) + e.amount;
      bucket.has[st] = true;
    });
  });
  return byPeriod;
}

// ============================================================
// 2. 導出：会計恒等式による欠損値の補完（導出のみ・推測なし）
//    導出した値は derived[] に記録して透明化する
// ============================================================
function deriveValues(agg) {
  const pl = agg.pl, bs = agg.bs;
  const derived = [];
  const has = k => pl[k] !== undefined;
  const hasBs = k => bs[k] !== undefined;
  const or0 = (k, notes) => {
    if (has(k)) return pl[k];
    notes.push(global.HaruAccounts.CATEGORY_LABELS[k] + "の記載なし＝0として扱う");
    return 0;
  };

  // 売上総利益 ＝ 売上高 − 売上原価
  if (!has("grossProfit") && has("revenue") && has("cogs")) {
    pl.grossProfit = pl.revenue - pl.cogs;
    derived.push({ category: "grossProfit", formula: "売上高 − 売上原価", notes: [] });
  }
  // 営業利益 ＝ 売上総利益 − 販管費
  if (!has("operatingIncome") && has("grossProfit") && has("sga")) {
    pl.operatingIncome = pl.grossProfit - pl.sga;
    derived.push({ category: "operatingIncome", formula: "売上総利益 − 販管費", notes: [] });
  }
  // 経常利益 ＝ 営業利益 ＋ 営業外収益 − 営業外費用（営業外の記載なしは0扱い＝導出注記）
  if (!has("ordinaryIncome") && has("operatingIncome")) {
    const notes = [];
    pl.ordinaryIncome = pl.operatingIncome + or0("nonOpRev", notes) - or0("nonOpExp", notes);
    derived.push({ category: "ordinaryIncome", formula: "営業利益 ＋ 営業外収益 − 営業外費用", notes });
  }
  // 当期純利益 ＝ 経常利益 ＋ 特別損益 − 法人税等（法人税等は必須。なければ導出しない）
  if (!has("netIncome") && has("ordinaryIncome") && has("tax")) {
    const notes = [];
    const extra = has("extraNet") ? pl.extraNet
                : (or0("extraGain", notes) - or0("extraLoss", notes));
    pl.netIncome = pl.ordinaryIncome + extra - pl.tax;
    derived.push({ category: "netIncome", formula: "経常利益 ＋ 特別損益 − 法人税等", notes });
  }

  // 総資産 ＝ 流動資産 ＋ 固定資産（繰延資産等がある決算書では確認画面で総資産を直接入力する前提）
  if (!hasBs("totalAssets") && hasBs("currentAssets") && hasBs("fixedAssets")) {
    bs.totalAssets = bs.currentAssets + bs.fixedAssets;
    derived.push({ category: "totalAssets", formula: "流動資産 ＋ 固定資産", notes: ["繰延資産等は含まれない"] });
  }
  // 負債合計 ＝ 流動負債 ＋ 固定負債
  if (!hasBs("totalLiabilities") && hasBs("currentLiabilities") && hasBs("fixedLiabilities")) {
    bs.totalLiabilities = bs.currentLiabilities + bs.fixedLiabilities;
    derived.push({ category: "totalLiabilities", formula: "流動負債 ＋ 固定負債", notes: [] });
  }
  // 純資産 ＝ 総資産 − 負債合計
  if (!hasBs("equity") && hasBs("totalAssets") && hasBs("totalLiabilities")) {
    bs.equity = bs.totalAssets - bs.totalLiabilities;
    derived.push({ category: "equity", formula: "総資産 − 負債合計", notes: [] });
  }
  return derived;
}

// ============================================================
// 3. 整合チェック：貸借一致・PL整合・CF/現金整合
// ============================================================
function runChecks(agg, prevAgg, derivedCats) {
  const checks = [];
  const pl = agg.pl, bs = agg.bs, cf = agg.cf;
  const isDerived = c => derivedCats.indexOf(c) >= 0;
  // 許容誤差：丸め由来のズレのみ許す（金額の1e-6か1円の大きい方）
  const tol = base => Math.max(1, Math.abs(base) * 1e-6);
  const add = (name, lhs, rhs, label) => {
    const okFlag = Math.abs(lhs - rhs) <= tol(rhs);
    checks.push({ name, ok: okFlag, detail: label + `：${lhs.toLocaleString("ja-JP")} ${okFlag ? "＝" : "≠"} ${rhs.toLocaleString("ja-JP")}` });
  };

  // 貸借一致：資産合計 ＝ 負債合計 ＋ 純資産
  if (bs.totalAssets !== undefined && bs.totalLiabilities !== undefined && bs.equity !== undefined
      && !isDerived("totalAssets") && !isDerived("equity")) {
    add("貸借一致", bs.totalAssets, bs.totalLiabilities + bs.equity, "資産合計 と 負債＋純資産");
  }
  // PL整合（明示値がそろっている段のみ検査。導出値は定義上一致するため対象外）
  if (pl.revenue !== undefined && pl.cogs !== undefined && pl.grossProfit !== undefined && !isDerived("grossProfit")) {
    add("PL整合（売上総利益）", pl.revenue - pl.cogs, pl.grossProfit, "売上高−売上原価 と 売上総利益");
  }
  if (pl.grossProfit !== undefined && pl.sga !== undefined && pl.operatingIncome !== undefined && !isDerived("operatingIncome")) {
    add("PL整合（営業利益）", pl.grossProfit - pl.sga, pl.operatingIncome, "売上総利益−販管費 と 営業利益");
  }
  if (pl.operatingIncome !== undefined && pl.nonOpRev !== undefined && pl.nonOpExp !== undefined
      && pl.ordinaryIncome !== undefined && !isDerived("ordinaryIncome")) {
    add("PL整合（経常利益）", pl.operatingIncome + pl.nonOpRev - pl.nonOpExp, pl.ordinaryIncome, "営業利益＋営業外損益 と 経常利益");
  }
  // CF・現金整合：現金増減 ＝ 現預金の期首期末差（前期BSがある場合のみ・参考情報）
  if (agg.has.cf && cf.cfOperating !== undefined && cf.cfInvesting !== undefined && cf.cfFinancing !== undefined
      && bs.cash !== undefined && prevAgg && prevAgg.bs.cash !== undefined) {
    add("CF・現金整合", cf.cfOperating + cf.cfInvesting + cf.cfFinancing, bs.cash - prevAgg.bs.cash, "CF合計 と 現預金増減");
  }
  return checks;
}

// ============================================================
// 4. 指標計算（単年度）
// ============================================================
// 比率ヘルパー：分母欠損→データ不足／分母0→算出不可／分母負→評価対象外（オプション）
function ratio(num, den, unit, opts) {
  opts = opts || {};
  if (num === undefined || den === undefined) return na("データ不足（" + (opts.missing || "必要科目の記載なし") + "）");
  if (den === 0) return na("算出不可（分母が0）");
  if (den < 0 && opts.negReason) return excluded(opts.negReason, num / den * (opts.mult || 1));
  return ok(num / den * (opts.mult || 1), unit);
}

function computeMetrics(agg) {
  const pl = agg.pl, bs = agg.bs, cf = agg.cf;
  const m = {};
  const P = { mult: 100 };  // %表示

  // ---- 収益性 ----
  m.grossMargin = ratio(pl.grossProfit, pl.revenue, "%", { mult: 100, missing: "売上総利益・売上高" });
  m.opMargin    = ratio(pl.operatingIncome, pl.revenue, "%", { mult: 100, missing: "営業利益・売上高" });
  m.ordMargin   = ratio(pl.ordinaryIncome, pl.revenue, "%", { mult: 100, missing: "経常利益・売上高" });
  m.netMargin   = ratio(pl.netIncome, pl.revenue, "%", { mult: 100, missing: "当期純利益・売上高" });
  m.roa         = ratio(pl.ordinaryIncome, bs.totalAssets, "%", { mult: 100, missing: "経常利益・総資産" });
  m.roe         = ratio(pl.netIncome, bs.equity, "%", { mult: 100, missing: "当期純利益・純資産",
                        negReason: "債務超過のため比率評価対象外" });

  // ---- 安全性 ----
  m.equityRatio = ratio(bs.equity, bs.totalAssets, "%", { mult: 100, missing: "純資産・総資産" });
  // 自己資本比率は分子（純資産）が負のとき評価対象外（分母＝総資産は通常正）
  if (m.equityRatio.status === "ok" && bs.equity < 0) {
    m.equityRatio = excluded("債務超過のため比率評価対象外", m.equityRatio.value);
  }
  m.currentRatio = ratio(bs.currentAssets, bs.currentLiabilities, "%", { mult: 100, missing: "流動資産・流動負債" });
  m.quickRatio = (bs.currentAssets !== undefined && bs.inventory === undefined)
    ? na("データ不足（棚卸資産の記載なし）")
    : ratio(bs.currentAssets === undefined ? undefined : bs.currentAssets - bs.inventory,
            bs.currentLiabilities, "%", { mult: 100, missing: "流動資産・棚卸資産・流動負債" });
  m.fixedRatio = ratio(bs.fixedAssets, bs.equity, "%", { mult: 100, missing: "固定資産・純資産",
                       negReason: "債務超過のため比率評価対象外" });
  m.fixedLongTermRatio = (bs.equity !== undefined && bs.fixedLiabilities !== undefined)
    ? ratio(bs.fixedAssets, bs.equity + bs.fixedLiabilities, "%", { mult: 100, missing: "固定資産",
            negReason: "純資産＋固定負債が負のため比率評価対象外" })
    : na("データ不足（純資産・固定負債の記載なし）");

  // ---- 効率性 ----
  m.assetTurnover  = ratio(pl.revenue, bs.totalAssets, "回", { missing: "売上高・総資産" });
  m.receivableDays = (bs.receivables === undefined) ? na("データ不足（売上債権の記載なし）")
    : ratio(bs.receivables, pl.revenue === undefined ? undefined : pl.revenue / 365, "日", { missing: "売上高" });
  m.inventoryDays  = (bs.inventory === undefined) ? na("データ不足（棚卸資産の記載なし）")
    : ratio(bs.inventory, pl.cogs === undefined ? undefined : pl.cogs / 365, "日", { missing: "売上原価" });
  m.payableDays    = (bs.payables === undefined) ? na("データ不足（買入債務の記載なし）")
    : ratio(bs.payables, pl.cogs === undefined ? undefined : pl.cogs / 365, "日", { missing: "売上原価" });

  // ---- 損益分岐点（変動費・固定費の明示区分がある場合のみ。推計しない）----
  if (pl.variableCost !== undefined && pl.fixedCost !== undefined && pl.revenue !== undefined) {
    if (pl.revenue === 0) {
      m.marginalProfitRatio = na("算出不可（売上高が0）");
      m.breakEvenSales = na("算出不可（売上高が0）");
    } else {
      const mpr = (pl.revenue - pl.variableCost) / pl.revenue;
      m.marginalProfitRatio = ok(mpr * 100, "%");
      m.breakEvenSales = mpr > 0 ? ok(pl.fixedCost / mpr, "円")
                                 : na("算出不可（限界利益率が0以下）");
    }
  } else {
    m.marginalProfitRatio = na("算出不可（変動費・固定費の区分データなし）");
    m.breakEvenSales = na("算出不可（変動費・固定費の区分データなし）");
  }

  // ---- 資金繰り（CFデータがある場合のみ）----
  if (agg.has.cf) {
    m.cfOperating = cf.cfOperating !== undefined ? ok(cf.cfOperating, "円") : na("営業CFの記載なし");
    m.cfInvesting = cf.cfInvesting !== undefined ? ok(cf.cfInvesting, "円") : na("投資CFの記載なし");
    m.cfFinancing = cf.cfFinancing !== undefined ? ok(cf.cfFinancing, "円") : na("財務CFの記載なし");
    m.fcf = (cf.cfOperating !== undefined && cf.cfInvesting !== undefined)
      ? ok(cf.cfOperating + cf.cfInvesting, "円") : na("データ不足（営業CF・投資CF）");
    m.cashChange = (cf.cfOperating !== undefined && cf.cfInvesting !== undefined && cf.cfFinancing !== undefined)
      ? ok(cf.cfOperating + cf.cfInvesting + cf.cfFinancing, "円") : na("データ不足（CF3区分）");
  } else {
    const noCf = na("CFデータなし");
    m.cfOperating = noCf; m.cfInvesting = noCf; m.cfFinancing = noCf; m.fcf = noCf; m.cashChange = noCf;
  }

  return m;
}

// ============================================================
// 5. 成長性（前期比。前期赤字→黒字は「黒字転換」等の定性表示）
// ============================================================
function growthOf(cur, prev, opts) {
  opts = opts || {};
  if (cur === undefined) return na("データ不足（当期値なし）");
  if (prev === undefined) return na("前期データ不足");
  if (prev === 0) return na("前期データ不足（前期が0のため成長率を算出できません）");
  if (prev < 0) {
    // 前期が赤字：％表示は誤解を招くため定性表示（Fable5 §4 例外処理）
    if (cur >= 0) return qualitative("黒字転換", `前期 ${prev.toLocaleString("ja-JP")}円 → 当期 ${cur.toLocaleString("ja-JP")}円`);
    return qualitative("赤字継続", `前期 ${prev.toLocaleString("ja-JP")}円 → 当期 ${cur.toLocaleString("ja-JP")}円（増減額 ${(cur - prev).toLocaleString("ja-JP")}円）`);
  }
  return ok((cur / prev - 1) * 100, "%");
}

function computeGrowth(agg, prevAgg) {
  if (!prevAgg) {
    const nd = na("前期データ不足（単年度データのため成長率を算出できません）");
    return { salesGrowth: nd, opGrowth: nd, assetGrowth: nd };
  }
  return {
    salesGrowth: growthOf(agg.pl.revenue, prevAgg.pl.revenue),
    opGrowth:    growthOf(agg.pl.operatingIncome, prevAgg.pl.operatingIncome),
    assetGrowth: growthOf(agg.bs.totalAssets, prevAgg.bs.totalAssets),
  };
}

// ============================================================
// 6. エントリポイント
// ============================================================
/**
 * 共通内部データ形式 → 分析結果。
 * @returns {{
 *   periods, latest,                       // 年度一覧・最新年度
 *   byPeriod: { <period>: { agg, derived, checks, metrics, growth } },
 *   availability: { <period>: {pl,bs,cf} },
 *   unclassified, warnings                 // 使えなかったデータ・警告（入力から引き継ぎ）
 * }}
 */
function analyze(data) {
  const byPeriodAgg = aggregate(data);
  const periods = data.periods;
  const result = { periods, latest: periods[periods.length - 1], byPeriod: {}, availability: {},
                   unclassified: data.unclassified || [], warnings: (data.warnings || []).slice() };

  periods.forEach((p, i) => {
    const agg = byPeriodAgg[p];
    const prevAgg = i > 0 ? byPeriodAgg[periods[i - 1]] : null;
    const derived = deriveValues(agg);
    if (prevAgg) deriveValues(prevAgg); // 冪等（2回目は no-op：既に導出済みキーはスキップされる）
    const checks = runChecks(agg, prevAgg, derived.map(d => d.category));
    const metrics = computeMetrics(agg);
    const growth = computeGrowth(agg, prevAgg);
    result.byPeriod[p] = { agg, derived, checks, metrics, growth };
    result.availability[p] = { pl: agg.has.pl, bs: agg.has.bs, cf: agg.has.cf };
  });

  return result;
}

global.HaruEngine = { analyze, METRIC_DEFS,
  // 下位関数もテスト用に公開
  _internal: { aggregate, deriveValues, runChecks, computeMetrics, computeGrowth, growthOf, ratio } };

})(typeof window !== "undefined" ? window : globalThis);
