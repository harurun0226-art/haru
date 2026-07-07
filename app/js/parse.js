/* =====================================================================
 * parse.js — 入力アダプター（CSV / Excel → 共通内部データ形式）
 *
 * 共通内部データ形式（Fable5 §3）：
 * {
 *   companyName: string|null,
 *   periods: ["2024","2025","2026"],   // 昇順。年度なし単年は ["single"]
 *   unit: "yen",                        // 内部は常に円に換算済み
 *   statements: {
 *     pl: [{ accountName, category, period, amount, source, confidence? }],
 *     bs: [...], cf: [...]
 *   },
 *   unclassified: [...],  // 分類できなかった行（「使えなかったデータ」の明示用）
 *   warnings: [...]       // パース時の警告
 * }
 *
 * 依存：accounts.js（HaruAccounts）／Excel読込時のみ SheetJS(XLSX)
 * adapter追加時の契約：出力は必ずこの形式。OCR等は confidence を必須とし、
 * 確認画面を経てから確定する（adapterの出力を確定値にしない）。
 * ===================================================================== */
(function (global) {
"use strict";

const A = global.HaruAccounts;

// ---- 金額単位 ----
const UNIT_FACTORS = { yen: 1, thousand: 1e3, million: 1e6 };
const UNIT_LABELS  = { yen: "円", thousand: "千円", million: "百万円" };

/**
 * 金額文字列を数値（円）に変換する。
 * 対応：カンマ区切り／全角数字／マイナス表記ゆれ（△ ▲ () − － -）／末尾「円」
 * 変換不能は NaN を返す（勝手に0にしない）。
 */
function parseAmount(input) {
  if (typeof input === "number") return input;
  if (input == null) return NaN;
  let t = String(input).trim();
  if (!t) return NaN;

  let neg = false;
  if (/^[△▲]/.test(t)) { neg = true; t = t.slice(1); }
  const paren = t.match(/^[(（](.+)[)）]$/);
  if (paren) { neg = true; t = paren[1]; }
  if (/^[−－ｰ-]/.test(t)) { neg = true; t = t.slice(1); }

  t = t.replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
       .replace(/[,，\s　]/g, "")
       .replace(/円$/, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
  const v = parseFloat(t);
  return neg ? -v : v;
}

// ---- ヘッダー列名の別名（日本語・英語）----
const HEADER_ALIASES = {
  name:   ["科目", "勘定科目", "account", "accountname", "item", "name"],
  kubun:  ["区分", "type", "category", "class", "kubun"],
  amount: ["金額", "amount", "value", "kingaku"],
  year:   ["年度", "year", "period", "fy", "nendo"],
};

function findColumn(header, aliases) {
  const norm = header.map(h => A.normalizeName(h).toLowerCase());
  for (const alias of aliases) {
    const i = norm.indexOf(A.normalizeName(alias).toLowerCase());
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * CSVテキスト → 共通内部データ形式。
 * @param {string} text  CSVテキスト（ヘッダー行必須）
 * @param {object} [opts]
 *   opts.unit   : "yen"|"thousand"|"million"（既定 yen）。表頭単位に合わせ全科目一括換算。
 *   opts.source : "csv"|"excel"|"manual"|"ocr"（既定 csv）
 *   opts.companyName : 会社名（任意）
 * @throws {Error} ヘッダー不備・有効行なしの場合（message はユーザー向け日本語）
 */
function parseCSV(text, opts) {
  opts = opts || {};
  const unit = opts.unit || "yen";
  const factor = UNIT_FACTORS[unit];
  if (!factor) throw new Error("金額単位の指定が不正です：" + unit);
  const source = opts.source || "csv";

  let raw = String(text);
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1); // BOM除去
  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(l => l.length);
  if (lines.length < 2) throw new Error("データ行がありません。ヘッダー行と1行以上のデータが必要です。");

  const header = lines[0].split(",").map(s => s.trim());
  const iName = findColumn(header, HEADER_ALIASES.name);
  const iKubun = findColumn(header, HEADER_ALIASES.kubun);
  const iAmt = findColumn(header, HEADER_ALIASES.amount);
  const iYear = findColumn(header, HEADER_ALIASES.year);
  if (iName < 0 || iAmt < 0) {
    throw new Error("列を確認してください：「科目」「金額」列（または account / amount 等）が必要です。");
  }

  const statements = { pl: [], bs: [], cf: [] };
  const unclassified = [];
  const warnings = [];
  const periodSet = {};

  for (let r = 1; r < lines.length; r++) {
    const cols = lines[r].split(",");
    const accountName = (cols[iName] || "").trim();
    const kubun = iKubun >= 0 ? (cols[iKubun] || "").trim() : "";
    const amtRaw = cols[iAmt];
    if (!accountName) continue;

    const amount = parseAmount(amtRaw);
    if (isNaN(amount)) {
      warnings.push(`${r + 1}行目「${accountName}」：金額を数値として読み取れませんでした（${amtRaw}）。この行は除外しました。`);
      continue;
    }

    let period = "single";
    if (iYear >= 0) {
      const y = (cols[iYear] || "").trim();
      if (y) period = y;
    }
    periodSet[period] = true;

    const cls = A.classify(accountName, kubun);
    const entry = {
      accountName,
      category: cls.cat,
      period,
      amount: amount * factor,   // 内部は円に統一
      source,
    };
    if (opts.confidence != null) entry.confidence = opts.confidence;

    if (cls.cat === "unclassified") {
      unclassified.push(Object.assign({ statementHint: cls.st, kubun }, entry));
    } else {
      statements[cls.st].push(entry);
    }
  }

  const total = statements.pl.length + statements.bs.length + statements.cf.length;
  if (total === 0) {
    throw new Error("分析に使える科目が見つかりませんでした。科目名・区分をご確認ください。");
  }

  // 年度：数値年度は昇順。数値でない年度文字列はそのまま末尾へ
  const keys = Object.keys(periodSet);
  const nums = keys.filter(k => k !== "single" && !isNaN(Number(k))).sort((a, b) => Number(a) - Number(b));
  const others = keys.filter(k => k !== "single" && isNaN(Number(k))).sort();
  const periods = nums.concat(others);
  if (keys.indexOf("single") >= 0) {
    if (periods.length) {
      warnings.push("年度ありの行と年度なしの行が混在しています。年度なしの行は除外しました。");
      ["pl", "bs", "cf"].forEach(st => {
        statements[st] = statements[st].filter(e => e.period !== "single");
      });
    } else {
      periods.push("single");
    }
  }

  return {
    companyName: opts.companyName || null,
    periods,
    unit: "yen",
    sourceUnit: unit,            // 入力時の単位（前提表示用）
    statements,
    unclassified,
    warnings,
  };
}

/**
 * Excel（SheetJSワークブック）→ 共通内部データ形式。
 * 1枚目のシートをCSV化して parseCSV に流す（現行ダッシュボードと同方式）。
 * 呼び出し側で XLSX.read 済みの workbook を渡す。
 */
function parseWorkbook(workbook, opts) {
  const XLSX = global.XLSX;
  if (!XLSX) throw new Error("Excel読込ライブラリ（SheetJS）が読み込まれていません。");
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const csvText = XLSX.utils.sheet_to_csv(sheet);
  return parseCSV(csvText, Object.assign({}, opts, { source: "excel" }));
}

global.HaruParse = { parseCSV, parseWorkbook, parseAmount, UNIT_FACTORS, UNIT_LABELS };

})(typeof window !== "undefined" ? window : globalThis);
