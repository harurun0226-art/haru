/* =====================================================================
 * readcheck.js — 読み取り確認モデルと品質チェック（UI非依存の純粋ロジック）
 *
 * 役割（Fable5 §2 確認・修正画面の安全網）：
 *  1. ReadResult（readers.js）→ 編集可能な確認モデル buildModel()
 *  2. 品質チェック runQualityChecks()：貸借一致／PL整合／必須科目欠落／
 *     年度重複・欠落／金額の数値化不能／低信頼度／単位確認
 *  3. ユーザー確定後 → 共通内部データ形式 toFinancialData()（Phase1エンジンへ）
 *
 * 原則：曖昧な値は確定しない。数値化できない金額は amount=null のまま保持し、
 * チェックで「確認が必要」と警告する（推測で埋めない）。
 * ===================================================================== */
(function (global) {
"use strict";

const A = global.HaruAccounts;
const P = global.HaruParse;

const CONFIDENCE_THRESHOLD = 0.85;   // これ未満は「要確認」として強調

let seq = 0;
function newId() { return "r" + (++seq); }

// 1行分：読み取ったままの文字列(amountRaw)と、数値化結果(amount|null)を両方保持
function makeItem(src) {
  const raw = String(src.amountRaw == null ? "" : src.amountRaw).trim();
  const amount = raw === "" ? null : (isNaN(P.parseAmount(raw)) ? null : P.parseAmount(raw));
  const cls = A.classify(src.accountName, "");
  return {
    id: newId(),
    accountName: src.accountName || "",
    amountRaw: raw,
    amount,                                  // null = 未入力 or 数値化不能
    invalid: raw !== "" && amount === null,  // 数値化不能（要確認）
    period: String(src.period == null ? "" : src.period).trim(),
    category: cls.cat, statement: cls.st,    // 推定分類（科目名編集時に再判定）
    confidence: src.confidence == null ? 1.0 : src.confidence,
    source: src.source || "ocr",
    excluded: false,
    added: !!src.added,                      // 手入力追加行
  };
}

/** ReadResult → 確認モデル */
function buildModel(readResult) {
  const model = {
    sourceName: readResult.sourceName,
    demo: !!readResult.demo,
    preview: readResult.preview || { kind: "none" },
    unit: readResult.unitGuess || "yen",
    unitGuessed: readResult.unitGuess != null,
    items: (readResult.items || []).map(makeItem),
  };
  // 「初期値に戻す」用スナップショット
  model._initial = JSON.stringify({ unit: model.unit, items: model.items });
  return model;
}

/** 初期値に戻す */
function resetModel(model) {
  const snap = JSON.parse(model._initial);
  model.unit = snap.unit;
  model.items = snap.items;
  return model;
}

/** 行の編集を反映（科目名変更で分類を再判定、金額文字列を再数値化） */
function updateItem(model, id, field, value) {
  const it = model.items.filter(x => x.id === id)[0];
  if (!it) return;
  if (field === "accountName") {
    it.accountName = value;
    const cls = A.classify(value, "");
    it.category = cls.cat; it.statement = cls.st;
  } else if (field === "amountRaw") {
    it.amountRaw = String(value).trim();
    if (it.amountRaw === "") { it.amount = null; it.invalid = false; }
    else {
      const v = P.parseAmount(it.amountRaw);
      it.amount = isNaN(v) ? null : v;
      it.invalid = isNaN(v);
    }
    it.confidence = 1.0;  // ユーザーが修正した値は確認済み扱い
    it.source = it.source === "ocr" ? "manual" : it.source;
  } else if (field === "period") {
    it.period = String(value).trim();
  }
}

/** 手入力行の追加 */
function addItem(model, period) {
  const it = makeItem({ accountName: "", amountRaw: "", period: period || "", confidence: 1.0, source: "manual", added: true });
  model.items.push(it);
  return it;
}

// ---- 集計ヘルパー（有効行＝除外されておらず金額が数値化できた行）----
function activeItems(model) {
  return model.items.filter(it => !it.excluded && it.amount !== null && it.accountName);
}
function sumBy(model, period, category) {
  let sum = null;
  activeItems(model).forEach(it => {
    if (it.period === period && it.category === category) sum = (sum || 0) + it.amount;
  });
  return sum;   // null = 該当なし
}

/**
 * 品質チェック。結果は [{level:"error"|"warn"|"info", code, message}]
 * error: 数値の信頼性に関わる不整合（貸借不一致・数値化不能 等）
 * warn : 分析の質に関わる欠落・重複・低信頼度
 * info : 確認のリマインド（単位確認 等）
 */
function runQualityChecks(model) {
  const checks = [];
  const add = (level, code, message) => checks.push({ level, code, message });
  const unitLabel = P.UNIT_LABELS[model.unit] || "円";
  const fmtU = v => v.toLocaleString("ja-JP") + unitLabel;

  const items = activeItems(model);
  const periods = [];
  items.forEach(it => { if (it.period && periods.indexOf(it.period) < 0) periods.push(it.period); });
  periods.sort();

  // 単位確認（常時リマインド。表単位での見落とし防止）
  add("info", "unit", `金額単位は「${unitLabel}」として全科目を一括換算します。決算書の表頭（例：「単位：千円」）と一致しているかご確認ください。`);

  // 数値化できない金額（推測せず確認を促す）
  model.items.forEach(it => {
    if (!it.excluded && it.invalid) {
      add("error", "invalid-amount", `「${it.accountName || "（科目名なし）"}」の金額「${it.amountRaw}」を数値として読み取れません。修正するか、行を除外してください。`);
    }
  });
  // 金額未入力（確定時は除外される）
  const empties = model.items.filter(it => !it.excluded && !it.invalid && it.amount === null && it.accountName);
  if (empties.length) {
    add("info", "empty-amount", `金額が未入力の行が${empties.length}件あります（確定時には集計対象外になります）：${empties.slice(0, 5).map(i => i.accountName).join("、")}${empties.length > 5 ? " ほか" : ""}`);
  }

  // 低信頼度の強調（要確認）
  const low = items.filter(it => it.confidence < CONFIDENCE_THRESHOLD);
  if (low.length) {
    add("warn", "low-confidence", `読み取りの信頼度が低い項目が${low.length}件あります。元の決算書と突き合わせて金額をご確認ください：${low.map(i => `${i.accountName}（${Math.round(i.confidence * 100)}%）`).join("、")}`);
  }

  if (!items.length) {
    add("error", "no-data", "有効な財務データがありません。金額を入力するか、行を追加してください。");
    return checks;
  }

  periods.forEach(period => {
    const pfx = periods.length > 1 ? `${period}年度：` : "";
    const v = cat => sumBy(model, period, cat);

    // 貸借一致：資産合計 ＝ 負債合計 ＋ 純資産合計（そろっている場合のみ）
    const ta = v("totalAssets"), tl = v("totalLiabilities"), eq = v("equity");
    if (ta !== null && tl !== null && eq !== null) {
      const diff = ta - (tl + eq);
      if (Math.abs(diff) > Math.max(1e-6 * Math.abs(ta), 0.0001)) {
        add("error", "balance", `${pfx}貸借が一致しません。資産合計 ${fmtU(ta)} に対し、負債＋純資産は ${fmtU(tl + eq)}（差額 ${fmtU(Math.abs(diff))}${diff > 0 ? "・資産側が大きい" : "・負債純資産側が大きい"}）。読み取り誤りがないかご確認ください。`);
      }
    }

    // PL整合
    const rev = v("revenue"), cogs = v("cogs"), gp = v("grossProfit"),
          sga = v("sga"), op = v("operatingIncome"),
          nor = v("nonOpRev"), noe = v("nonOpExp"), ord = v("ordinaryIncome");
    const near = (a, b) => Math.abs(a - b) <= Math.max(1e-6 * Math.abs(b), 0.0001);
    if (rev !== null && cogs !== null && gp !== null && !near(cogs + gp, rev)) {
      add("error", "pl-gross", `${pfx}PLが整合しません。売上原価＋売上総利益 ＝ ${fmtU(cogs + gp)} が売上高 ${fmtU(rev)} と一致しません。`);
    }
    if (gp !== null && sga !== null && op !== null && !near(gp - sga, op)) {
      add("error", "pl-op", `${pfx}PLが整合しません。売上総利益−販管費 ＝ ${fmtU(gp - sga)} が営業利益 ${fmtU(op)} と一致しません。`);
    }
    if (op !== null && nor !== null && noe !== null && ord !== null && !near(op + nor - noe, ord)) {
      add("error", "pl-ord", `${pfx}PLが整合しません。営業利益＋営業外収益−営業外費用 ＝ ${fmtU(op + nor - noe)} が経常利益 ${fmtU(ord)} と一致しません。`);
    }

    // 分析必須科目の欠落
    if (rev === null) add("warn", "missing-revenue", `${pfx}売上高が見つかりません。収益性・効率性・成長性の大半が判定不可になります。`);
    const hasTa = ta !== null || (v("currentAssets") !== null && v("fixedAssets") !== null);
    if (!hasTa) add("warn", "missing-assets", `${pfx}総資産（資産合計、または流動資産＋固定資産）が見つかりません。安全性・効率性の大半が判定不可になります。`);

    // 同一年度内の科目重複（合算される旨を警告）
    const seen = {};
    items.forEach(it => {
      if (it.period !== period || it.category === "unclassified") return;
      const key = it.category;
      if (seen[key]) {
        if (!seen[key].warned) {
          add("warn", "duplicate", `${pfx}「${A.CATEGORY_LABELS[it.category]}」に該当する行が複数あります（確定時は合算されます）。重複読み取りでないかご確認ください。`);
          seen[key].warned = true;
        }
      } else seen[key] = { warned: false };
    });
  });

  // 年度の欠落（連続しない年）
  const years = periods.map(Number).filter(n => !isNaN(n)).sort((a, b) => a - b);
  for (let i = 1; i < years.length; i++) {
    if (years[i] - years[i - 1] > 1) {
      add("warn", "year-gap", `年度が連続していません（${years[i - 1]}年度の次が${years[i]}年度）。抜けている年度がないかご確認ください。`);
    }
  }

  // 分類できない科目（集計対象外になる旨）
  const uncls = items.filter(it => it.category === "unclassified");
  if (uncls.length) {
    add("warn", "unclassified", `分類できない科目が${uncls.length}件あります（診断では集計対象外・「使えなかったデータ」に表示）：${uncls.slice(0, 5).map(i => i.accountName).join("、")}${uncls.length > 5 ? " ほか" : ""}`);
  }

  return checks;
}

/**
 * 確定：確認モデル → 共通内部データ形式（Phase1エンジン入力）。
 * CSV/Excel経路（HaruParse.parseCSV）と同一の形へ変換する。
 */
function toFinancialData(model) {
  const factor = P.UNIT_FACTORS[model.unit] || 1;
  const statements = { pl: [], bs: [], cf: [] };
  const unclassified = [];
  const periodSet = {};
  activeItems(model).forEach(it => {
    const period = it.period || "single";
    periodSet[period] = true;
    const entry = {
      accountName: it.accountName,
      category: it.category,
      period,
      amount: it.amount * factor,   // 円へ換算
      source: it.source,
      confidence: it.confidence,
    };
    if (it.category === "unclassified") unclassified.push(entry);
    else statements[it.statement].push(entry);
  });
  const keys = Object.keys(periodSet);
  const nums = keys.filter(k => k !== "single" && !isNaN(Number(k))).sort((a, b) => Number(a) - Number(b));
  const others = keys.filter(k => k !== "single" && isNaN(Number(k))).sort();
  let periods = nums.concat(others);
  if (!periods.length && keys.indexOf("single") >= 0) periods = ["single"];
  if (!periods.length) throw new Error("有効なデータがありません。");
  return {
    companyName: null,
    periods,
    unit: "yen",
    sourceUnit: model.unit,
    statements,
    unclassified,
    warnings: [],
  };
}

global.HaruReadCheck = {
  buildModel, resetModel, updateItem, addItem,
  runQualityChecks, toFinancialData, activeItems,
  CONFIDENCE_THRESHOLD,
};

})(typeof window !== "undefined" ? window : globalThis);
