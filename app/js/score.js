/* =====================================================================
 * score.js — 財務健全度スコア（簡易・参考値）
 *
 * ブラックボックス化しない（Fable5 §5）：
 *  - 配点ルールは SCORE_RULES に宣言的に定義し、結果画面・PDFにそのまま表示する。
 *  - 基準値（target）は既存ダッシュボードRADARの目安値換算と整合させている
 *    （収益性10%・安全性50%・効率性1.5回・成長性20%・流動比率200%）。
 *  - 算出不可・評価対象外の指標は除外し、残りの満点で100点換算する
 *    （除外した指標と理由は excludedRules に明示する）。
 *  - このスコアは信用評価・格付・融資審査に用いるものではない（表示側で但し書き必須）。
 * ===================================================================== */
(function (global) {
"use strict";

// type "linear": min(値 ÷ target, 1) × points（値が負なら0点）
// type "positive": 値 > 0 なら points、そうでなければ0点
const SCORE_RULES = [
  { axis: "収益性",   metric: "opMargin",      type: "linear",   target: 10,  targetLabel: "10%",   points: 15 },
  { axis: "収益性",   metric: "roa",           type: "linear",   target: 5,   targetLabel: "5%",    points: 10 },
  { axis: "安全性",   metric: "equityRatio",   type: "linear",   target: 50,  targetLabel: "50%",   points: 15 },
  { axis: "安全性",   metric: "currentRatio",  type: "linear",   target: 200, targetLabel: "200%",  points: 10 },
  { axis: "効率性",   metric: "assetTurnover", type: "linear",   target: 1.5, targetLabel: "1.5回", points: 25 },
  { axis: "成長性",   metric: "salesGrowth",   type: "linear",   target: 20,  targetLabel: "20%",   points: 25 },
  // 資金繰り軸はCFデータがある場合のみ採点対象に入る
  { axis: "資金繰り", metric: "cfOperating",   type: "positive", targetLabel: "営業CFがプラス",   points: 15, requiresCf: true },
  { axis: "資金繰り", metric: "fcf",           type: "positive", targetLabel: "フリーCFがプラス", points: 10, requiresCf: true },
];

// 成長性の定性表示（黒字転換など）の扱い：数値換算せず除外し、ラベルを注記する
function scoreOneRule(rule, metricResult) {
  if (!metricResult || metricResult.status === "na") {
    return { earned: null, reason: metricResult ? metricResult.reason : "指標なし" };
  }
  if (metricResult.status === "excluded") {
    return { earned: null, reason: metricResult.reason };
  }
  if (metricResult.status === "qualitative") {
    return { earned: null, reason: "定性評価（" + metricResult.label + "）のため点数換算対象外" };
  }
  const v = metricResult.value;
  if (rule.type === "positive") {
    return { earned: v > 0 ? rule.points : 0 };
  }
  // linear
  const frac = Math.max(0, Math.min(v / rule.target, 1));
  return { earned: Math.round(frac * rule.points * 10) / 10 };
}

/**
 * 最新年度の指標からスコアを算出する。
 * @param {object} analysis  HaruEngine.analyze の戻り値
 * @param {string} [period]  対象年度（省略時は最新年度）
 * @returns {{
 *   total: number|null,          // 100点換算の総合スコア（採点可能な指標が無い場合 null）
 *   maxAvailable: number,        // 採点対象になった配点合計
 *   axes: [{axis, earned, max, ratio}],
 *   rules: [{...rule, value, earned, reason}],   // 全ルールの採点明細（根拠表示用）
 *   excludedRules: [{...}],      // 除外された指標と理由
 *   note: string                 // 但し書き（表示必須）
 * }}
 */
function computeScore(analysis, period) {
  const p = period || analysis.latest;
  const entry = analysis.byPeriod[p];
  if (!entry) return null;
  const hasCf = analysis.availability[p].cf;

  const rules = [];
  const excludedRules = [];
  const axisMap = {};

  SCORE_RULES.forEach(rule => {
    if (rule.requiresCf && !hasCf) {
      excludedRules.push(Object.assign({}, rule, { reason: "CFデータなしのため資金繰り軸は採点対象外" }));
      return;
    }
    const mr = entry.metrics[rule.metric] !== undefined ? entry.metrics[rule.metric] : entry.growth[rule.metric];
    const s = scoreOneRule(rule, mr);
    const detail = Object.assign({}, rule, {
      value: mr && mr.status === "ok" ? mr.value : null,
      qualitativeLabel: mr && mr.status === "qualitative" ? mr.label : null,
      earned: s.earned, reason: s.reason || null,
    });
    if (s.earned === null) {
      excludedRules.push(detail);
    } else {
      rules.push(detail);
      if (!axisMap[rule.axis]) axisMap[rule.axis] = { axis: rule.axis, earned: 0, max: 0 };
      axisMap[rule.axis].earned += s.earned;
      axisMap[rule.axis].max += rule.points;
    }
  });

  const maxAvailable = rules.reduce((s, r) => s + r.points, 0);
  const earned = rules.reduce((s, r) => s + r.earned, 0);
  const total = maxAvailable > 0 ? Math.round(earned / maxAvailable * 1000) / 10 : null;

  return {
    period: p,
    total, maxAvailable,
    axes: Object.keys(axisMap).map(k => {
      const a = axisMap[k];
      return { axis: a.axis, earned: Math.round(a.earned * 10) / 10, max: a.max,
               ratio: a.max ? a.earned / a.max : 0 };
    }),
    rules, excludedRules,
    note: "本スコアは公開された配点ルールに基づく簡易・参考値であり、信用評価・格付・融資審査に用いるものではありません。",
  };
}

global.HaruScore = { computeScore, SCORE_RULES };

})(typeof window !== "undefined" ? window : globalThis);
