/* =====================================================================
 * readers.js — PDF/画像 読み取りアダプター（Reader Provider）
 *
 * Provider 契約（将来のOCR/AI API版もこの契約を実装して差し替える）：
 *   provider = {
 *     name: string,                       // 表示名（外部送信の有無を明示）
 *     read(file, opts?) -> Promise<ReadResult>
 *   }
 *   ReadResult = {
 *     status: "ok" | "unreadable",
 *     reason?: string,                    // unreadable の理由（ユーザー向け日本語）
 *     sourceName: string,                 // ファイル名等
 *     preview: { kind: "image"|"none", dataUrl?: string },  // 元ファイルプレビュー
 *     unitGuess: "yen"|"thousand"|"million"|null,           // 表頭単位の推定
 *     demo: boolean,                      // 仮読み取り（サンプル）かどうか
 *     items: [{ accountName, amountRaw(読み取ったままの文字列), period,
 *               confidence(0-1), source: "ocr"|"manual" }]
 *   }
 *
 * 重要（Fable5 §1・§2）：
 *  - adapter の出力は確定値ではない。必ず確認・修正画面（readcheck.js + UI）を
 *    経てから共通内部データ形式に変換する。
 *  - MVPの実装は「仮読み取り」：実ファイルのOCRは行わず、サンプル読み取り結果を
 *    返す（外部送信ゼロ）。UI側で必ず「デモ読み取り」であることを明示する。
 * ===================================================================== */
(function (global) {
"use strict";

// ---- 仮読み取りのサンプル結果 ----
// 追補B-1の2026年度・千円単位を「OCRが読んだ」体で返す。
// 実OCRで起こる事象を意図的に含める：
//  - マイナス表記ゆれ（△・括弧）
//  - 低信頼度項目（棚卸資産 0.62・純資産合計 0.71）
//  - 誤読1件（純資産合計 40,400→40,000 と誤読 → 貸借一致チェックが差額400千円を検出）
function mockItems(variant) {
  const I = (accountName, amountRaw, confidence) =>
    ({ accountName, amountRaw, period: "2026", confidence, source: "ocr" });
  if (variant === "none") return [];   // 財務データを検出できなかったケース
  const equity = (variant === "clean") ? I("純資産合計", "40,400", 0.95)
                                       : I("純資産合計", "40,000", 0.71); // 誤読＋低信頼度
  return [
    I("売上高", "150,000", 0.97),
    I("売上原価", "96,000", 0.95),
    I("売上総利益", "54,000", 0.93),
    I("販売費及び一般管理費", "40,000", 0.90),
    I("営業利益", "14,000", 0.96),
    I("営業外収益", "500", 0.88),
    I("営業外費用", "1,500", 0.87),
    I("経常利益", "13,000", 0.94),
    I("法人税等", "3,900", 0.91),
    I("当期純利益", "9,100", 0.95),
    I("現金及び預金", "22,000", 0.92),
    I("売掛金", "19,000", 0.89),
    I("棚卸資産", "11,000", 0.62),          // 低信頼度（要確認の強調対象）
    I("流動資産合計", "52,000", 0.94),
    I("固定資産合計", "32,000", 0.93),
    I("資産合計", "84,000", 0.96),
    I("買掛金", "10,000", 0.90),
    I("流動負債合計", "18,000", 0.92),
    I("固定負債合計", "25,600", 0.91),
    I("負債合計", "43,600", 0.93),
    equity,
    I("営業活動によるキャッシュフロー", "12,000", 0.86),
    I("投資活動によるキャッシュフロー", "△5,000", 0.84),   // △表記
    I("財務活動によるキャッシュフロー", "(3,000)", 0.83),   // 括弧表記
  ];
}

// ファイルが読み取り対象として妥当かの検査（同期・テスト用に公開）
function inspectFile(file) {
  if (!file) return { ok: false, reason: "ファイルが選択されていません。" };
  const name = (file.name || "").toLowerCase();
  const isPdf = name.endsWith(".pdf") || file.type === "application/pdf";
  const isImage = /\.(png|jpe?g|gif|webp|bmp|heic)$/.test(name) || /^image\//.test(file.type || "");
  if (!isPdf && !isImage) {
    return { ok: false, reason: "対応していないファイル形式です（PDF・画像のみ）。CSV / Excel は上のアップロード欄をご利用ください。" };
  }
  if (file.size === 0) {
    return { ok: false, reason: "ファイルが空のため読み取れません。手入力で作成するか、別のファイルをお試しください。" };
  }
  return { ok: true, isImage };
}

/**
 * 仮読み取りProvider（MVP・外部送信ゼロ）。
 * 実ファイルの内容は解析しない。画像はプレビュー用にdataURL化のみ行う。
 * opts.variant: "default"（誤読あり）| "clean"（誤読なし）| "none"（検出不可）
 */
function createMockReaderProvider() {
  return {
    name: "仮読み取り（デモ・ブラウザ内・外部送信なし）",
    read(file, opts) {
      opts = opts || {};
      const variant = opts.variant || "default";
      return new Promise(resolve => {
        const insp = inspectFile(file);
        if (!insp.ok) {
          resolve({ status: "unreadable", reason: insp.reason,
                    sourceName: file && file.name || "（不明なファイル）",
                    preview: { kind: "none" }, unitGuess: null, demo: true, items: [] });
          return;
        }
        const done = dataUrl => resolve({
          status: "ok",
          sourceName: file.name,
          preview: dataUrl ? { kind: "image", dataUrl } : { kind: "none" },
          unitGuess: "thousand",   // 表頭「（単位：千円）」を検出した想定
          demo: true,
          items: mockItems(variant),
        });
        if (insp.isImage) {
          const r = new FileReader();
          r.onload = e => done(e.target.result);
          r.onerror = () => done(null);
          r.readAsDataURL(file);
        } else {
          done(null);  // PDFのサムネイル生成は外部ライブラリが必要なためMVPでは省略
        }
      });
    },
    // テスト用：ファイルなしで同期的にReadResult相当を得る
    _mock: { mockItems, inspectFile },
  };
}

/**
 * 手入力補助Provider：よく使う科目のテンプレート行（金額空欄）を返す。
 * 確認・修正画面上でユーザーが金額を入力して確定する。
 */
function createManualEntryProvider() {
  const TEMPLATE = [
    "売上高", "売上原価", "販売費及び一般管理費", "営業利益", "経常利益", "当期純利益", "法人税等",
    "流動資産合計", "固定資産合計", "資産合計",
    "流動負債合計", "固定負債合計", "負債合計", "純資産合計",
  ];
  return {
    name: "手入力（テンプレート）",
    read(_file, opts) {
      const year = (opts && opts.year) || String(new Date().getFullYear());
      return Promise.resolve({
        status: "ok",
        sourceName: "手入力データ",
        preview: { kind: "none" },
        unitGuess: "yen",
        demo: false,
        items: TEMPLATE.map(name =>
          ({ accountName: name, amountRaw: "", period: year, confidence: 1.0, source: "manual" })),
      });
    },
  };
}

global.HaruReaders = { createMockReaderProvider, createManualEntryProvider };

})(typeof window !== "undefined" ? window : globalThis);
