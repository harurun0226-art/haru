/* =====================================================================
 * accounts.js — 科目名・区分 → 内部カテゴリの分類辞書
 *
 * 方針（Fable5 §3・§4）：
 *  - 合計行（〜合計）を正とし、明細の自動合算は行わない（推測しない）。
 *  - 分類できない科目は category:"unclassified" として保持し、
 *    診断結果で「使えなかったデータ」として明示する。
 *  - 旧ダッシュボード形式（区分＝売上/販管費…）も後方互換で受け付ける。
 * ===================================================================== */
(function (global) {
"use strict";

// ---- 科目名の正規化（表記ゆれ吸収）----
// 全角英数→半角、空白・中黒・読点を除去、大文字化（CF等の英字対応）
function normalizeName(name) {
  return String(name == null ? "" : name)
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[\s　・､、．.]/g, "")
    .toUpperCase();
}

// ---- カテゴリ定義 ----
// st: 帰属する財務諸表（pl / bs / cf）
// re: 正規化済み科目名に対するパターン（先勝ち）
const DEFS = [
  // ===== PL =====
  { cat: "revenue",         st: "pl", re: [/^売上高?$/, /^営業収益$/, /^売上収益$/] },
  { cat: "cogs",            st: "pl", re: [/^売上原価$/, /^仕入高?$/] },
  { cat: "grossProfit",     st: "pl", re: [/^売上総利益$/, /^売上総損失$/, /^粗利益?$/] },
  { cat: "sga",             st: "pl", re: [/^販売費及び一般管理費$/, /^販売費一般管理費$/, /^販管費$/, /^販売管理費$/] },
  { cat: "nonOpRev",        st: "pl", re: [/^営業外収益$/] },
  { cat: "nonOpExp",        st: "pl", re: [/^営業外費用$/] },
  { cat: "operatingIncome", st: "pl", re: [/^営業利益$/, /^営業損失$/] },
  { cat: "ordinaryIncome",  st: "pl", re: [/^経常利益$/, /^経常損失$/] },
  { cat: "extraGain",       st: "pl", re: [/^特別利益$/] },
  { cat: "extraLoss",       st: "pl", re: [/^特別損失$/] },
  { cat: "extraNet",        st: "pl", re: [/^特別損益$/] },
  { cat: "tax",             st: "pl", re: [/^法人税等(合計)?$/, /^法人税住民税及び事業税$/] },
  { cat: "netIncome",       st: "pl", re: [/^当期純?利益$/, /^当期純?損失$/, /^税引後当期純利益$/] },
  { cat: "variableCost",    st: "pl", re: [/^変動費$/] },   // 損益分岐点用（明示指定時のみ）
  { cat: "fixedCost",       st: "pl", re: [/^固定費$/] },

  // ===== BS =====
  { cat: "cash",              st: "bs", re: [/^現金(及び|及)?預金$/, /^現金$/, /^現預金$/] },
  { cat: "receivables",       st: "bs", re: [/^売掛金$/, /^受取手形$/, /^受取手形及び売掛金$/, /^売上債権$/, /^電子記録債権$/] },
  { cat: "inventory",         st: "bs", re: [/^棚卸資産$/, /^商品(及び製品)?$/, /^製品$/, /^原材料$/, /^仕掛品$/, /^貯蔵品$/] },
  { cat: "currentAssets",     st: "bs", re: [/^流動資産(合計)?$/] },
  { cat: "fixedAssets",       st: "bs", re: [/^固定資産(合計)?$/] },
  { cat: "totalAssets",       st: "bs", re: [/^資産(の部)?合計$/, /^総資産$/] },
  { cat: "payables",          st: "bs", re: [/^買掛金$/, /^支払手形$/, /^支払手形及び買掛金$/, /^買入債務$/, /^電子記録債務$/] },
  { cat: "currentLiabilities",st: "bs", re: [/^流動負債(合計)?$/] },
  { cat: "fixedLiabilities",  st: "bs", re: [/^固定負債(合計)?$/] },
  { cat: "totalLiabilities",  st: "bs", re: [/^負債(の部)?合計$/] },
  { cat: "equity",            st: "bs", re: [/^純資産(の部)?(合計)?$/, /^自己資本$/] },
  { cat: "capital",           st: "bs", re: [/^資本金$/] },          // 表示用（指標では未使用）
  { cat: "retainedEarnings",  st: "bs", re: [/^利益剰余金(合計)?$/] }, // 表示用（指標では未使用）
  // 明細科目（表示用。合計行を正とするため指標計算では未使用＝合算しない）
  { cat: "fixedAssetDetail",  st: "bs", re: [/^建物(附属設備)?$/, /^構築物$/, /^機械(及び)?装置$/, /^車両運搬具$/, /^工具器具備品$/, /^土地$/, /^ソフトウェア$/, /^投資有価証券$/, /^敷金(及び)?保証金$/] },
  { cat: "borrowingShort",    st: "bs", re: [/^短期借入金$/] },
  { cat: "borrowingLong",     st: "bs", re: [/^長期借入金$/] },

  // ===== CF =====（正規化で「・」除去済み。営業CF / 営業キャッシュフロー / 営業活動によるキャッシュ・フロー を吸収）
  { cat: "cfOperating", st: "cf", re: [/^営業(活動による)?(キャッシュフロー|CF)$/] },
  { cat: "cfInvesting", st: "cf", re: [/^投資(活動による)?(キャッシュフロー|CF)$/] },
  { cat: "cfFinancing", st: "cf", re: [/^財務(活動による)?(キャッシュフロー|CF)$/] },
];

// ---- 旧ダッシュボード形式の「区分」→カテゴリ（後方互換：v2/dashboard の CSV_MAP と同じ対応）----
const LEGACY_KUBUN_MAP = {
  "売上":       { cat: "revenue",            st: "pl" },
  "売上原価":   { cat: "cogs",               st: "pl" },
  "販管費":     { cat: "sga",                st: "pl" },  // 給料手当・広告宣伝費等は合算
  "営業外収益": { cat: "nonOpRev",           st: "pl" },
  "営業外費用": { cat: "nonOpExp",           st: "pl" },
  "特別損益":   { cat: "extraNet",           st: "pl" },
  "法人税等":   { cat: "tax",                st: "pl" },
  "流動資産":   { cat: "currentAssets",      st: "bs" },
  "固定資産":   { cat: "fixedAssets",        st: "bs" },
  "流動負債":   { cat: "currentLiabilities", st: "bs" },
  "固定負債":   { cat: "fixedLiabilities",   st: "bs" },
  "純資産":     { cat: "equity",             st: "bs" },
  "営業CF":     { cat: "cfOperating",        st: "cf" },
  "投資CF":     { cat: "cfInvesting",        st: "cf" },
  "財務CF":     { cat: "cfFinancing",        st: "cf" },
};

// ---- 区分列からの財務諸表ヒント（分類不能時に statement だけでも保持する）----
const STATEMENT_HINTS = {
  "PL": "pl", "損益計算書": "pl", "損益": "pl",
  "BS": "bs", "貸借対照表": "bs", "貸借": "bs",
  "CF": "cf", "キャッシュフロー計算書": "cf", "キャッシュフロー": "cf",
};

/**
 * 科目名と区分から内部カテゴリを判定する。
 * 優先順位：①旧形式の区分 → ②科目名パターン → ③分類不能（区分から諸表ヒントのみ）
 * @returns {{cat:string, st:string|null}}
 */
function classify(accountName, kubun) {
  const k = String(kubun == null ? "" : kubun).trim();
  if (LEGACY_KUBUN_MAP[k]) return LEGACY_KUBUN_MAP[k];

  const n = normalizeName(accountName);
  for (const def of DEFS) {
    for (const re of def.re) {
      if (re.test(n)) return { cat: def.cat, st: def.st };
    }
  }
  const hint = STATEMENT_HINTS[normalizeName(k)] || null;
  return { cat: "unclassified", st: hint };
}

// カテゴリの日本語名（表示・根拠明示用）
const CATEGORY_LABELS = {
  revenue: "売上高", cogs: "売上原価", grossProfit: "売上総利益", sga: "販売費及び一般管理費",
  nonOpRev: "営業外収益", nonOpExp: "営業外費用", operatingIncome: "営業利益",
  ordinaryIncome: "経常利益", extraGain: "特別利益", extraLoss: "特別損失", extraNet: "特別損益",
  tax: "法人税等", netIncome: "当期純利益", variableCost: "変動費", fixedCost: "固定費",
  cash: "現金及び預金", receivables: "売上債権", inventory: "棚卸資産",
  currentAssets: "流動資産", fixedAssets: "固定資産", totalAssets: "総資産",
  payables: "買入債務", currentLiabilities: "流動負債", fixedLiabilities: "固定負債",
  totalLiabilities: "負債合計", equity: "純資産", capital: "資本金", retainedEarnings: "利益剰余金",
  fixedAssetDetail: "固定資産（明細）", borrowingShort: "短期借入金", borrowingLong: "長期借入金",
  cfOperating: "営業CF", cfInvesting: "投資CF", cfFinancing: "財務CF",
  unclassified: "分類不能",
};

global.HaruAccounts = { classify, normalizeName, CATEGORY_LABELS, LEGACY_KUBUN_MAP };

})(typeof window !== "undefined" ? window : globalThis);
