/* =====================================================================
 * comments.js — 診断コメント生成（ルールベース・完全ローカル）
 *
 * 設計（Fable5 §2 Phase1-4・§12）：
 *  - MVPでは外部AI APIに一切送信しない。計算済みの指標値のみを条件分岐し、
 *    指標ごとに用意した固定テンプレート文を返す。
 *  - 将来のAPI連携に備え、Provider インターフェースで分離する：
 *      provider = { name, generate(analysis, score, opts) -> CommentResult }
 *    API版は createApiCommentProvider() を別途実装して差し替えるだけでよい
 *    （呼び出し側は provider.generate() しか知らない）。
 *  - 文体：断定しない（〜の可能性があります／〜を確認する価値があります）。
 *    資金調達・投資判断には踏み込まない。改善アクションは業務改善に限定。
 *  - すべてのコメントに basis（根拠となった指標と値）を必ず付ける。
 *    計算していない値は語らない。指標が na のときは「判定不可」を明示する。
 * ===================================================================== */
(function (global) {
"use strict";

const DEFS = global.HaruEngine.METRIC_DEFS;

// ---- 表示ヘルパー ----
function fmtMetric(key, mr) {
  const def = DEFS[key];
  if (!mr) return def.name + "：判定不可";
  if (mr.status === "ok") {
    const v = mr.unit === "円"
      ? mr.value.toLocaleString("ja-JP") + "円"
      : mr.value.toLocaleString("ja-JP", { maximumFractionDigits: 1 }) + mr.unit;
    return def.name + " " + v;
  }
  if (mr.status === "qualitative") return def.name + "：" + mr.label;
  if (mr.status === "excluded") return def.name + "：" + mr.reason;
  return def.name + "：" + mr.reason;
}

function basisOf(metrics, keys) {
  return keys.map(k => ({ metric: k, name: DEFS[k].name, formula: DEFS[k].formula,
                          result: metrics[k] || null, text: fmtMetric(k, metrics[k]) }));
}

// レベル: good（良好圏）/ fair（平均圏）/ caution（注意）/ bad（要改善）/ na（判定不可）
const CLOSING = "詳細は税理士・公認会計士・金融機関等の専門家に確認してください。";

// ---- 各観点のルール ----
// それぞれ (metrics, growth) を受けて {level, text} を返す純関数。値の再計算はしない。
function commentProfitability(m) {
  const op = m.opMargin;
  if (!op || op.status !== "ok") {
    return { level: "na", text: "収益性は、営業利益率が" + (op ? op.reason : "取得できず") + "のため判定不可です。売上高と営業利益のデータを取り込むと評価できます。" };
  }
  const v = op.value;
  if (v < 0)  return { level: "bad", text: `営業利益率は${v.toFixed(1)}%と本業段階で損失が生じています。売上構成や原価・経費の内訳を確認する価値があります。原価把握や経費管理の見直しが改善につながる可能性があります。` };
  if (v < 5)  return { level: "caution", text: `営業利益率は${v.toFixed(1)}%です。一般的には5%前後が中小企業の平均圏とされており、原価や販管費の構成を確認する価値があります。` };
  if (v < 10) return { level: "fair", text: `営業利益率は${v.toFixed(1)}%で、平均圏にあると考えられます。本業で利益を確保できている可能性があります。` };
  return { level: "good", text: `営業利益率は${v.toFixed(1)}%と比較的高い水準にある可能性があります。現在の収益構造を維持できるか、継続的に確認する価値があります。` };
}

function commentSafety(m) {
  const eq = m.equityRatio;
  if (eq && eq.status === "excluded") {
    return { level: "bad", text: "純資産がマイナス（債務超過）のため、自己資本比率などの比率評価は対象外です。財務基盤について早めに専門家へ相談する価値があります。" };
  }
  if (!eq || eq.status !== "ok") {
    return { level: "na", text: "安全性は、自己資本比率が" + (eq ? eq.reason : "取得できず") + "のため判定不可です。貸借対照表（純資産・総資産）のデータを取り込むと評価できます。" };
  }
  const v = eq.value;
  const cr = m.currentRatio;
  const crText = (cr && cr.status === "ok")
    ? `流動比率は${cr.value.toFixed(1)}%で、短期の支払い能力は${cr.value >= 150 ? "一定の余裕がある可能性があります" : cr.value >= 100 ? "概ね確保されていると考えられますが、余裕は大きくない可能性があります" : "注意が必要な水準の可能性があります"}。`
    : "";
  if (v < 20) return { level: "caution", text: `自己資本比率は${v.toFixed(1)}%と低めの水準です。借入等への依存度が高い可能性があり、注意が必要です。${crText}` };
  if (v < 40) return { level: "fair", text: `自己資本比率は${v.toFixed(1)}%で、中小企業では平均的な圏内と考えられます。${crText}` };
  return { level: "good", text: `自己資本比率は${v.toFixed(1)}%と比較的厚い水準にある可能性があります。${crText}` };
}

function commentEfficiency(m) {
  const at = m.assetTurnover;
  if (!at || at.status !== "ok") {
    return { level: "na", text: "効率性は、総資産回転率が" + (at ? at.reason : "取得できず") + "のため判定不可です。" };
  }
  let text = `総資産回転率は${at.value.toFixed(2)}回です。`;
  let level = at.value >= 1.5 ? "good" : at.value >= 1.0 ? "fair" : "caution";
  // 「売上はあるのに現金が残らない」の説明：回転期間ギャップ
  const rd = m.receivableDays, pd = m.payableDays, idv = m.inventoryDays;
  if (rd && rd.status === "ok" && pd && pd.status === "ok") {
    const gap = rd.value + (idv && idv.status === "ok" ? idv.value : 0) - pd.value;
    text += `売上債権回転期間${rd.value.toFixed(1)}日`;
    if (idv && idv.status === "ok") text += `・棚卸資産回転期間${idv.value.toFixed(1)}日`;
    text += `に対して買入債務回転期間は${pd.value.toFixed(1)}日です。`;
    if (gap > 0) {
      text += `入金より支払いが約${gap.toFixed(0)}日先行する構造のため、売上があっても手元資金が薄くなる可能性があります。請求・入金管理や在庫水準を確認する価値があります。`;
      if (gap > 60) level = "caution";
    } else {
      text += "支払いより入金が先行する構造であり、資金繰り面では有利に働く可能性があります。";
    }
  } else {
    text += "売上債権・棚卸資産・買入債務のデータが揃うと、資金化までの日数（回転期間）も評価できます。";
  }
  return { level, text };
}

function commentGrowth(g) {
  const sg = g.salesGrowth;
  if (!sg) return { level: "na", text: "成長性は判定不可です。" };
  if (sg.status === "na") {
    return { level: "na", text: "成長性は" + sg.reason + "。複数年度のデータを取り込むと成長率を算出できます。" };
  }
  if (sg.status === "qualitative") {
    return { level: "fair", text: `売上高成長率は定性評価「${sg.label}」です（${sg.detail}）。` };
  }
  const v = sg.value;
  let text = `売上高成長率（前期比）は${v >= 0 ? "+" : ""}${v.toFixed(1)}%です。`;
  const og = g.opGrowth;
  if (og && og.status === "ok") {
    text += `営業利益成長率は${og.value >= 0 ? "+" : ""}${og.value.toFixed(1)}%で、` +
      (og.value >= v ? "売上の伸びに利益が伴っている可能性があります。" : "売上の伸びに比べ利益の伸びが小さく、原価・経費の増加を確認する価値があります。");
  } else if (og && og.status === "qualitative") {
    text += `営業利益は「${og.label}」です。`;
  }
  return { level: v >= 10 ? "good" : v >= 0 ? "fair" : "caution", text };
}

function commentCashflow(m, hasCf) {
  if (!hasCf) {
    return { level: "na", text: "CFデータなしのため、資金繰りはキャッシュフロー計算書からは評価できません。効率性の回転期間（売上債権・棚卸資産・買入債務）が資金効率の参考になります。" };
  }
  const op = m.cfOperating, fcf = m.fcf;
  if (!op || op.status !== "ok") return { level: "na", text: "営業CFが" + (op ? op.reason : "取得できず") + "のため判定不可です。" };
  let text = `営業CFは${op.value.toLocaleString("ja-JP")}円です。`;
  let level = op.value > 0 ? "fair" : "caution";
  if (op.value > 0) text += "本業で資金を生み出せている可能性があります。";
  else text += "本業段階で資金が流出しており、注意が必要です。入金サイクルや在庫の確認をする価値があります。";
  if (fcf && fcf.status === "ok") {
    text += `フリーCF（営業CF＋投資CF）は${fcf.value.toLocaleString("ja-JP")}円です。`;
    if (op.value > 0 && fcf.value > 0) level = "good";
  }
  return { level, text };
}

// ---- 課題抽出と改善アクション（業務改善に限定・各アクションに根拠を必ず付ける）----
const ISSUE_RULES = [
  { id: "opMarginNegative", severity: 5,
    when: m => m.opMargin && m.opMargin.status === "ok" && m.opMargin.value < 0,
    title: "本業段階の損失",
    action: "商品・サービス別の原価把握と経費の棚卸しを行い、どこで利益が失われているかを特定する価値があります。",
    basisKeys: ["opMargin", "grossMargin"] },
  { id: "insolvency", severity: 5,
    when: m => m.equityRatio && m.equityRatio.status === "excluded",
    title: "債務超過",
    action: "月次での記帳・試算表の作成を徹底し、財務状況を早期に把握できる体制を整えたうえで、専門家に相談する価値があります。",
    basisKeys: ["equityRatio"] },
  { id: "lowEquity", severity: 4,
    when: m => m.equityRatio && m.equityRatio.status === "ok" && m.equityRatio.value < 20,
    title: "自己資本比率が低め",
    action: "利益の内部留保を積み上げられるよう、経費管理と原価把握の精度を高める価値があります。",
    basisKeys: ["equityRatio"] },
  { id: "lowCurrentRatio", severity: 4,
    when: m => m.currentRatio && m.currentRatio.status === "ok" && m.currentRatio.value < 100,
    title: "短期支払い能力に注意",
    action: "請求・入金管理（回収サイトの見直し・請求漏れの確認）と支払予定の一覧化で、資金繰り表を整備する価値があります。",
    basisKeys: ["currentRatio", "quickRatio"] },
  { id: "receivableGap", severity: 3,
    when: m => m.receivableDays && m.receivableDays.status === "ok" &&
               m.payableDays && m.payableDays.status === "ok" &&
               m.receivableDays.value - m.payableDays.value > 30,
    title: "入金より支払いが先行",
    action: "請求サイクルの短縮や入金遅延の管理（督促ルールの整備）を確認する価値があります。",
    basisKeys: ["receivableDays", "payableDays"] },
  { id: "slowInventory", severity: 3,
    when: m => m.inventoryDays && m.inventoryDays.status === "ok" && m.inventoryDays.value > 60,
    title: "在庫の滞留",
    action: "在庫の棚卸しを定期化し、滞留在庫の把握と発注量の見直しを行う価値があります。",
    basisKeys: ["inventoryDays"] },
  { id: "lowOpMargin", severity: 2,
    when: m => m.opMargin && m.opMargin.status === "ok" && m.opMargin.value >= 0 && m.opMargin.value < 5,
    title: "営業利益率が平均圏未満",
    action: "売上構成別の粗利管理（商品・取引先別の原価把握）を確認する価値があります。",
    basisKeys: ["opMargin", "grossMargin"] },
  { id: "negativeOpCf", severity: 4,
    when: m => m.cfOperating && m.cfOperating.status === "ok" && m.cfOperating.value < 0,
    title: "営業CFがマイナス",
    action: "月次の資金繰り表の作成と、入金・支払サイトのずれの把握を行う価値があります。",
    basisKeys: ["cfOperating", "cashChange"] },
];

// ---- ルールベースProvider ----
function createRuleBasedProvider() {
  return {
    name: "rule-based",   // 外部送信なし。API版に差し替える場合もこの generate 契約を維持する
    /**
     * @param {object} analysis HaruEngine.analyze の戻り値
     * @param {object|null} score HaruScore.computeScore の戻り値（任意）
     * @param {object} [opts] { period }
     */
    generate(analysis, score, opts) {
      opts = opts || {};
      const p = opts.period || analysis.latest;
      const entry = analysis.byPeriod[p];
      const m = entry.metrics, g = entry.growth;
      const hasCf = analysis.availability[p].cf;

      const sections = [
        Object.assign({ axis: "収益性", basis: basisOf(m, ["grossMargin", "opMargin", "ordMargin", "netMargin", "roa", "roe"]) }, commentProfitability(m)),
        Object.assign({ axis: "安全性", basis: basisOf(m, ["equityRatio", "currentRatio", "quickRatio", "fixedRatio", "fixedLongTermRatio"]) }, commentSafety(m)),
        Object.assign({ axis: "効率性", basis: basisOf(m, ["assetTurnover", "receivableDays", "inventoryDays", "payableDays"]) }, commentEfficiency(m)),
        Object.assign({ axis: "成長性", basis: basisOf(g, ["salesGrowth", "opGrowth", "assetGrowth"]) }, commentGrowth(g)),
        Object.assign({ axis: "資金繰り", basis: basisOf(m, ["cfOperating", "cfInvesting", "cfFinancing", "fcf", "cashChange"]) }, commentCashflow(m, hasCf)),
      ];

      // 課題トップ3（該当ルールを重症度順に最大3件）
      const issues = ISSUE_RULES
        .filter(r => { try { return r.when(m); } catch (e) { return false; } })
        .sort((a, b) => b.severity - a.severity)
        .slice(0, 3)
        .map(r => ({ id: r.id, title: r.title, action: r.action,
                     basis: basisOf(m, r.basisKeys) }));

      const naCount = sections.filter(s => s.level === "na").length;
      const summary =
        `本診断は取り込まれたデータ（対象年度：${p === "single" ? "単年度" : p + "年度"}）の計算結果に基づく参考情報です。` +
        (naCount ? `${naCount}観点はデータ不足のため判定不可としています。` : "") +
        CLOSING;

      return {
        provider: "rule-based（ブラウザ内生成・外部送信なし）",
        period: p,
        sections, issues, summary,
        disclaimer:
          "本結果は一般的な財務分析による情報提供を目的としたものであり、税務相談・投資助言・融資可否の判断を行うものではありません。" +
          "診断は入力・読み取り結果に基づく参考情報です。最終的な判断は税理士・公認会計士・金融機関等の専門家にご確認ください。" +
          "本MVPでは入力データはすべてブラウザ内で処理され、外部には送信されません。",
      };
    },
  };
}

global.HaruComments = { createRuleBasedProvider, ISSUE_RULES };

})(typeof window !== "undefined" ? window : globalThis);
