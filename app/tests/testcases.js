/* =====================================================================
 * testcases.js — Fable5 §13・§B の検算ケース（ブラウザ/ヘッドレス両用）
 * 期待値の出典：Fable5 追補 B-1「期待計算結果表（2026年度）」ほか
 * CSVは file:// でも動くようインラインで保持（app/data/ と同内容）
 * ===================================================================== */
(function (global) {
"use strict";

// ---- テスト用CSV（app/data/sample_*.csv と同一内容）----
const CSV_B1 = `科目,区分,金額,年度
売上高,PL,100000000,2024
売上原価,PL,65000000,2024
売上総利益,PL,35000000,2024
販売費及び一般管理費,PL,28000000,2024
営業利益,PL,7000000,2024
営業外収益,PL,500000,2024
営業外費用,PL,1500000,2024
経常利益,PL,6000000,2024
法人税等,PL,1800000,2024
当期純利益,PL,4200000,2024
現金及び預金,BS,15000000,2024
売掛金,BS,12000000,2024
棚卸資産,BS,8000000,2024
流動資産合計,BS,35000000,2024
建物,BS,20000000,2024
機械装置,BS,10000000,2024
固定資産合計,BS,30000000,2024
資産合計,BS,65000000,2024
買掛金,BS,8000000,2024
短期借入金,BS,7000000,2024
流動負債合計,BS,15000000,2024
長期借入金,BS,25000000,2024
固定負債合計,BS,25000000,2024
負債合計,BS,40000000,2024
資本金,BS,10000000,2024
利益剰余金,BS,15000000,2024
純資産合計,BS,25000000,2024
売上高,PL,120000000,2025
売上原価,PL,78000000,2025
売上総利益,PL,42000000,2025
販売費及び一般管理費,PL,32000000,2025
営業利益,PL,10000000,2025
営業外収益,PL,400000,2025
営業外費用,PL,1400000,2025
経常利益,PL,9000000,2025
法人税等,PL,2700000,2025
当期純利益,PL,6300000,2025
現金及び預金,BS,18000000,2025
売掛金,BS,15000000,2025
棚卸資産,BS,9000000,2025
流動資産合計,BS,42000000,2025
建物,BS,19000000,2025
機械装置,BS,12000000,2025
固定資産合計,BS,31000000,2025
資産合計,BS,73000000,2025
買掛金,BS,9000000,2025
短期借入金,BS,7000000,2025
流動負債合計,BS,16000000,2025
長期借入金,BS,25700000,2025
固定負債合計,BS,25700000,2025
負債合計,BS,41700000,2025
資本金,BS,10000000,2025
利益剰余金,BS,21300000,2025
純資産合計,BS,31300000,2025
売上高,PL,150000000,2026
売上原価,PL,96000000,2026
売上総利益,PL,54000000,2026
販売費及び一般管理費,PL,40000000,2026
営業利益,PL,14000000,2026
営業外収益,PL,500000,2026
営業外費用,PL,1500000,2026
経常利益,PL,13000000,2026
法人税等,PL,3900000,2026
当期純利益,PL,9100000,2026
現金及び預金,BS,22000000,2026
売掛金,BS,19000000,2026
棚卸資産,BS,11000000,2026
流動資産合計,BS,52000000,2026
建物,BS,18000000,2026
機械装置,BS,14000000,2026
固定資産合計,BS,32000000,2026
資産合計,BS,84000000,2026
買掛金,BS,10000000,2026
短期借入金,BS,8000000,2026
流動負債合計,BS,18000000,2026
長期借入金,BS,25600000,2026
固定負債合計,BS,25600000,2026
負債合計,BS,43600000,2026
資本金,BS,10000000,2026
利益剰余金,BS,30400000,2026
純資産合計,BS,40400000,2026
営業活動によるキャッシュフロー,CF,12000000,2026
投資活動によるキャッシュフロー,CF,-5000000,2026
財務活動によるキャッシュフロー,CF,-3000000,2026`;

const CSV_B2 = `科目,区分,金額,年度
売上高,PL,80000000,2026
売上原価,PL,70000000,2026
売上総利益,PL,10000000,2026
販売費及び一般管理費,PL,18000000,2026
営業利益,PL,-8000000,2026
経常利益,PL,-10000000,2026
当期純利益,PL,-10000000,2026
流動資産合計,BS,18000000,2026
固定資産合計,BS,12000000,2026
資産合計,BS,30000000,2026
流動負債合計,BS,20000000,2026
固定負債合計,BS,18000000,2026
負債合計,BS,38000000,2026
純資産合計,BS,-8000000,2026`;

const CSV_B3 = `科目,区分,金額,年度
売上高,PL,90000000,2026
売上原価,PL,72000000,2026
売上総利益,PL,18000000,2026
販売費及び一般管理費,PL,21000000,2026
営業利益,PL,-3000000,2026
経常利益,PL,-3500000,2026
当期純利益,PL,-3500000,2026
流動資産合計,BS,25000000,2026
固定資産合計,BS,20000000,2026
資産合計,BS,45000000,2026
流動負債合計,BS,22000000,2026
固定負債合計,BS,15000000,2026
負債合計,BS,37000000,2026
純資産合計,BS,8000000,2026`;

const CSV_B4 = `科目,区分,金額,年度
売上高,PL,0,2026
売上原価,PL,0,2026
売上総利益,PL,0,2026
営業利益,PL,-2000000,2026
経常利益,PL,-2000000,2026
当期純利益,PL,-2000000,2026
資産合計,BS,10000000,2026
負債合計,BS,4000000,2026
純資産合計,BS,6000000,2026`;

// 旧ダッシュボード形式（data/財務データ_複数年度.csv の2023・2024年分）
const CSV_LEGACY = `科目,区分,金額,年度
売上高,売上,5000000,2024
売上原価,売上原価,3000000,2024
給料手当,販管費,500000,2024
広告宣伝費,販管費,200000,2024
地代家賃,販管費,100000,2024
営業外収益,営業外収益,50000,2024
営業外費用,営業外費用,30000,2024
法人税等,法人税等,220000,2024
流動資産,流動資産,2000000,2024
固定資産,固定資産,3000000,2024
流動負債,流動負債,1200000,2024
固定負債,固定負債,1800000,2024
純資産,純資産,2000000,2024
営業CF,営業CF,800000,2024
投資CF,投資CF,-500000,2024
財務CF,財務CF,-200000,2024
売上高,売上,4800000,2023
売上原価,売上原価,2900000,2023
給料手当,販管費,480000,2023
広告宣伝費,販管費,190000,2023
地代家賃,販管費,100000,2023
営業外収益,営業外収益,40000,2023
営業外費用,営業外費用,30000,2023
法人税等,法人税等,200000,2023
流動資産,流動資産,1800000,2023
固定資産,固定資産,2900000,2023
流動負債,流動負債,1300000,2023
固定負債,固定負債,1900000,2023
純資産,純資産,1500000,2023
営業CF,営業CF,700000,2023
投資CF,投資CF,-400000,2023
財務CF,財務CF,-150000,2023`;

// ---- 検算実行 ----
function run() {
  const { HaruParse, HaruEngine, HaruScore, HaruComments } = global;
  let pass = 0, fail = 0;
  const rows = [];
  function check(label, cond, detail) {
    if (cond) { pass++; rows.push({ ok: true, label }); }
    else { fail++; rows.push({ ok: false, label, detail: detail || "" }); }
  }
  function approx(label, mr, expected, tol) {
    tol = tol == null ? 0.05 : tol;
    if (!mr || mr.status !== "ok") { check(label, false, "status=" + (mr ? mr.status + " " + (mr.reason || "") : "undefined")); return; }
    check(label, Math.abs(mr.value - expected) <= tol, `got ${mr.value} expected ${expected}`);
  }
  function expectStatus(label, mr, status, reasonPart) {
    const okStatus = mr && mr.status === status;
    const okReason = !reasonPart || (mr && String(mr.reason || mr.label || "").indexOf(reasonPart) >= 0);
    check(label, okStatus && okReason, mr ? `status=${mr.status} reason=${mr.reason || mr.label || ""}` : "undefined");
  }

  // ===== B-1 正常系3期（期待計算結果表と突合）=====
  const b1 = HaruParse.parseCSV(CSV_B1);
  check("B-1 年度が昇順に認識される", JSON.stringify(b1.periods) === '["2024","2025","2026"]', JSON.stringify(b1.periods));
  const a1 = HaruEngine.analyze(b1);
  const m = a1.byPeriod["2026"].metrics;
  const g = a1.byPeriod["2026"].growth;
  approx("B-1 売上総利益率 36.0%", m.grossMargin, 36.0);
  approx("B-1 営業利益率 9.33%", m.opMargin, 9.33, 0.01);
  approx("B-1 経常利益率 8.67%", m.ordMargin, 8.67, 0.01);
  approx("B-1 当期純利益率 6.07%", m.netMargin, 6.07, 0.01);
  approx("B-1 自己資本比率 48.1%", m.equityRatio, 48.1);
  approx("B-1 流動比率 288.9%", m.currentRatio, 288.9);
  approx("B-1 当座比率 227.8%", m.quickRatio, 227.8);
  approx("B-1 固定比率 79.2%", m.fixedRatio, 79.2);
  approx("B-1 固定長期適合率 48.5%", m.fixedLongTermRatio, 48.5);
  approx("B-1 ROA 15.5%", m.roa, 15.5);
  approx("B-1 ROE 22.5%", m.roe, 22.5);
  approx("B-1 総資産回転率 1.79回", m.assetTurnover, 1.79, 0.005);
  approx("B-1 売上債権回転期間 46.2日", m.receivableDays, 46.2);
  approx("B-1 棚卸資産回転期間 41.8日", m.inventoryDays, 41.8);
  approx("B-1 買入債務回転期間 38.0日", m.payableDays, 38.0);
  approx("B-1 売上高成長率 +25.0%", g.salesGrowth, 25.0);
  approx("B-1 営業利益成長率 +40.0%", g.opGrowth, 40.0);
  approx("B-1 総資産成長率 +15.1%", g.assetGrowth, 15.1);
  approx("B-1 フリーCF 7,000,000円", m.fcf, 7000000, 1);
  approx("B-1 現金増減 4,000,000円", m.cashChange, 4000000, 1);
  expectStatus("B-1 損益分岐点は算出不可（変動費/固定費区分なし）", m.breakEvenSales, "na", "変動費");
  const checks26 = a1.byPeriod["2026"].checks;
  check("B-1 整合チェック全OK（貸借一致・PL整合・CF現金整合）", checks26.length >= 4 && checks26.every(c => c.ok),
    checks26.map(c => `${c.name}:${c.ok}`).join(", "));
  check("B-1 CF・現金整合（CF合計4,000,000＝現預金増減）", checks26.some(c => c.name === "CF・現金整合" && c.ok));
  check("B-1 全行が分類される（未分類なし）", b1.unclassified.length === 0,
    b1.unclassified.map(u => u.accountName).join(","));
  check("B-1 CFは2026のみ（2024はCFなし）", a1.availability["2026"].cf === true && a1.availability["2024"].cf === false);
  const s1 = HaruScore.computeScore(a1);
  check("B-1 総合スコアが数値（0〜100）", typeof s1.total === "number" && s1.total > 0 && s1.total <= 100, "total=" + s1.total);
  check("B-1 資金繰り軸が採点対象", s1.axes.some(a => a.axis === "資金繰り"));
  check("B-1 全ルールに配点根拠あり", s1.rules.every(r => r.targetLabel && r.points));
  const c1 = HaruComments.createRuleBasedProvider().generate(a1, s1);
  check("B-1 コメントは5観点", c1.sections.length === 5);
  check("B-1 全コメントに根拠（basis）あり", c1.sections.every(s => s.basis && s.basis.length > 0));
  check("B-1 免責に「外部には送信されません」明記", c1.disclaimer.indexOf("外部には送信されません") >= 0);

  // ===== B-2 債務超過 =====
  const a2 = HaruEngine.analyze(HaruParse.parseCSV(CSV_B2));
  const m2 = a2.byPeriod["2026"].metrics;
  expectStatus("B-2 自己資本比率は債務超過で評価対象外", m2.equityRatio, "excluded", "債務超過");
  check("B-2 参考値 -26.7% を保持", Math.abs(m2.equityRatio.rawValue - (-26.7)) < 0.1, "raw=" + m2.equityRatio.rawValue);
  expectStatus("B-2 固定比率も評価対象外", m2.fixedRatio, "excluded", "債務超過");
  expectStatus("B-2 ROEも評価対象外", m2.roe, "excluded", "債務超過");
  expectStatus("B-2 単年度のため成長率はデータ不足", a2.byPeriod["2026"].growth.salesGrowth, "na", "前期データ不足");
  check("B-2 貸借一致（30,000,000＝38,000,000−8,000,000）", a2.byPeriod["2026"].checks.some(c => c.name === "貸借一致" && c.ok));
  const s2 = HaruScore.computeScore(a2);
  check("B-2 スコアが破綻しない", s2.total === null || (typeof s2.total === "number" && isFinite(s2.total)), "total=" + s2.total);
  check("B-2 除外指標すべてに理由明示", s2.excludedRules.every(r => r.reason));
  const c2 = HaruComments.createRuleBasedProvider().generate(a2, s2);
  check("B-2 課題に「債務超過」が挙がる", c2.issues.some(i => i.id === "insolvency"));

  // ===== B-3 赤字（債務超過ではない）=====
  const a3 = HaruEngine.analyze(HaruParse.parseCSV(CSV_B3));
  approx("B-3 営業利益率 -3.33%（マイナスは算出可）", a3.byPeriod["2026"].metrics.opMargin, -3.33, 0.01);
  check("B-3 貸借一致", a3.byPeriod["2026"].checks.some(c => c.name === "貸借一致" && c.ok));
  const c3 = HaruComments.createRuleBasedProvider().generate(a3, null);
  check("B-3 禁止表現（節税・融資断定等）なし", c3.sections.concat([{ text: c3.summary }]).every(s =>
    !/絶対に改善|必ず融資|節税でき|税金が安く|投資すべき|借入すべき/.test(s.text)));

  // ===== B-4 売上ゼロ =====
  const a4 = HaruEngine.analyze(HaruParse.parseCSV(CSV_B4));
  expectStatus("B-4 売上総利益率は算出不可（分母0）", a4.byPeriod["2026"].metrics.grossMargin, "na", "分母が0");
  expectStatus("B-4 営業利益率も算出不可", a4.byPeriod["2026"].metrics.opMargin, "na", "分母が0");
  check("B-4 診断が破綻せず5観点出力", HaruComments.createRuleBasedProvider().generate(a4, HaruScore.computeScore(a4)).sections.length === 5);

  // ===== B-5 変種 =====
  const single26 = CSV_B1.split("\n").filter((l, i) => i === 0 || /,2026\s*$/.test(l)).join("\n");
  expectStatus("B-5 単年度のみ→成長率は前期データ不足",
    HaruEngine.analyze(HaruParse.parseCSV(single26)).byPeriod["2026"].growth.salesGrowth, "na", "前期データ不足");

  const scale = (text, div) => text.split("\n").map((l, i) => {
    if (i === 0) return l;
    const c = l.split(","); c[2] = String(Number(c[2]) / div); return c.join(",");
  }).join("\n");
  const ak = HaruEngine.analyze(HaruParse.parseCSV(scale(CSV_B1, 1000), { unit: "thousand" }));
  approx("B-5 千円単位→円換算で自己資本比率一致", ak.byPeriod["2026"].metrics.equityRatio, 48.1);
  approx("B-5 千円単位→FCFも円で一致", ak.byPeriod["2026"].metrics.fcf, 7000000, 1);
  const am2 = HaruEngine.analyze(HaruParse.parseCSV(scale(CSV_B1, 1e6), { unit: "million" }));
  approx("B-5 百万円単位→流動比率一致", am2.byPeriod["2026"].metrics.currentRatio, 288.9);

  const eText = "account,type,amount,year\n" + CSV_B1.split("\n").slice(1).join("\n");
  approx("B-5 英語ヘッダ（account,type,amount,year）でもROA一致",
    HaruEngine.analyze(HaruParse.parseCSV(eText)).byPeriod["2026"].metrics.roa, 15.5);

  const P = HaruParse.parseAmount;
  check("B-5 △5,000,000 → -5,000,000", P("△5,000,000") === -5000000);
  check("B-5 ▲5,000,000 → -5,000,000", P("▲5,000,000") === -5000000);
  check("B-5 (5,000,000) → -5,000,000", P("(5,000,000)") === -5000000);
  check("B-5 −5,000,000（全角）→ -5,000,000", P("−5,000,000") === -5000000);
  check("B-5 150,000,000（桁区切り）→ 150,000,000", P("150,000,000") === 150000000);
  check("B-5 全角数字１２３４ → 1234", P("１２３４") === 1234);
  check("B-5 変換不能はNaN（勝手に0にしない）", isNaN(P("不明")));

  const negText = CSV_B1.replace("投資活動によるキャッシュフロー,CF,-5000000,2026", "投資活動によるキャッシュ・フロー,CF,△5000000,2026");
  approx("B-5 △表記＋中黒入り科目名でもFCF一致",
    HaruEngine.analyze(HaruParse.parseCSV(negText)).byPeriod["2026"].metrics.fcf, 7000000, 1);

  const noCf = CSV_B1.split("\n").filter(l => l.indexOf(",CF,") < 0).join("\n");
  const acf = HaruEngine.analyze(HaruParse.parseCSV(noCf));
  expectStatus("B-5 CFなし→「CFデータなし」表示", acf.byPeriod["2026"].metrics.cfOperating, "na", "CFデータなし");
  const scf = HaruScore.computeScore(acf);
  check("B-5 CFなし→資金繰り軸は採点対象外（理由明示）", !scf.axes.some(a => a.axis === "資金繰り")
    && scf.excludedRules.some(r => r.axis === "資金繰り" && /CFデータなし/.test(r.reason)));

  const noBs = CSV_B1.split("\n").filter(l => l.indexOf(",BS,") < 0).join("\n");
  const abs_ = HaruEngine.analyze(HaruParse.parseCSV(noBs));
  expectStatus("B-5 BSなし→自己資本比率は判定不可", abs_.byPeriod["2026"].metrics.equityRatio, "na", "データ不足");
  check("B-5 BSなしでもPL指標は算出可", abs_.byPeriod["2026"].metrics.opMargin.status === "ok");

  const badBal = CSV_B2.replace("純資産合計,BS,-8000000,2026", "純資産合計,BS,-7000000,2026");
  check("B-5 貸借不一致データ→警告が出る",
    HaruEngine.analyze(HaruParse.parseCSV(badBal)).byPeriod["2026"].checks.some(c => c.name === "貸借一致" && !c.ok));

  // ===== 旧ダッシュボード形式（後方互換）=====
  const al = HaruEngine.analyze(HaruParse.parseCSV(CSV_LEGACY));
  check("旧形式 年度認識（2023・2024）", JSON.stringify(al.periods) === '["2023","2024"]', JSON.stringify(al.periods));
  const lm = al.byPeriod["2024"].metrics;
  approx("旧形式 営業利益率 24%（販管費合算含む）", lm.opMargin, 24.0);
  approx("旧形式 当期純利益率 20%（利益は恒等式で導出）", lm.netMargin, 20.0);
  approx("旧形式 自己資本比率 40%", lm.equityRatio, 40.0);
  check("旧形式 導出値が derived[] に記録される", al.byPeriod["2024"].derived.some(d => d.category === "netIncome"));
  approx("旧形式 現金増減 100,000円", lm.cashChange, 100000, 1);

  // ===== Phase 3：読み取りadapter・確認モデル・品質チェック =====
  if (global.HaruReaders && global.HaruReadCheck) {
    const RC = global.HaruReadCheck;
    const reader = global.HaruReaders.createMockReaderProvider();
    const mk = variant => ({ status: "ok", sourceName: "テスト", preview: { kind: "none" },
      unitGuess: "thousand", demo: true, items: reader._mock.mockItems(variant) });

    // 誤読あり（default）：貸借不一致・低信頼度・マイナス表記正規化
    const M1 = RC.buildModel(mk("default"));
    const c1 = RC.runQualityChecks(M1);
    check("読取: 貸借不一致を検出（誤読・差額400千円）", c1.some(c => c.code === "balance" && c.level === "error" && c.message.indexOf("400") >= 0),
      JSON.stringify(c1.filter(c => c.code === "balance").map(c => c.message)));
    check("読取: 低信頼度項目の強調（棚卸資産・純資産合計）", c1.some(c => c.code === "low-confidence" && c.message.indexOf("棚卸資産") >= 0 && c.message.indexOf("純資産合計") >= 0));
    check("読取: △表記→負数に正規化", M1.items.filter(i => i.accountName.indexOf("投資活動") >= 0)[0].amount === -5000);
    check("読取: 括弧表記→負数に正規化", M1.items.filter(i => i.accountName.indexOf("財務活動") >= 0)[0].amount === -3000);

    // ユーザー修正 → 貸借一致・確認済み扱い
    const eqItem = M1.items.filter(i => i.accountName === "純資産合計")[0];
    RC.updateItem(M1, eqItem.id, "amountRaw", "40,400");
    check("読取: 修正後は貸借一致エラーが消える", !RC.runQualityChecks(M1).some(c => c.code === "balance"));
    check("読取: 修正値は確認済み扱い（confidence=1）", eqItem.confidence === 1);

    // 確定 → 共通内部データ形式 → Phase1エンジン → B-1(2026)期待値と一致
    const fd = RC.toFinancialData(M1);
    check("読取: 確定データはCSV経路と同一の共通形式", fd.unit === "yen" && fd.sourceUnit === "thousand"
      && Array.isArray(fd.statements.pl) && Array.isArray(fd.statements.bs) && Array.isArray(fd.statements.cf));
    check("読取: source/confidence が引き継がれる", fd.statements.pl.every(e => e.source && e.confidence != null));
    const ar = HaruEngine.analyze(fd);
    const rm = ar.byPeriod["2026"].metrics;
    approx("読取: 千円→円換算後 自己資本比率 48.1%", rm.equityRatio, 48.1);
    approx("読取: 流動比率 288.9%", rm.currentRatio, 288.9);
    approx("読取: 当座比率 227.8%", rm.quickRatio, 227.8);
    approx("読取: 売上債権回転期間 46.2日", rm.receivableDays, 46.2);
    approx("読取: フリーCF 7,000,000円", rm.fcf, 7000000, 1);
    check("読取: 確定後の貸借一致チェックもOK", ar.byPeriod["2026"].checks.some(c => c.name === "貸借一致" && c.ok));

    // 誤読なし（clean）／検出なし（none）
    check("読取: cleanはerrorなし", !RC.runQualityChecks(RC.buildModel(mk("clean"))).some(c => c.level === "error"));
    check("読取: 検出なしはno-dataエラー（推測しない）", RC.runQualityChecks(RC.buildModel(mk("none"))).some(c => c.code === "no-data"));

    // 数値化不能（曖昧な値は確定しない）
    const Mx = RC.buildModel(mk("clean"));
    RC.updateItem(Mx, Mx.items[0].id, "amountRaw", "十五万");
    check("読取: 数値化不能は「確認が必要」＆amount=null", RC.runQualityChecks(Mx).some(c => c.code === "invalid-amount") && Mx.items[0].amount === null);

    // 必須科目欠落
    const Mm = RC.buildModel(mk("clean"));
    Mm.items.filter(i => i.accountName === "売上高")[0].excluded = true;
    check("読取: 売上高欠落を警告", RC.runQualityChecks(Mm).some(c => c.code === "missing-revenue"));

    // 同一年度の科目重複
    const Md = RC.buildModel(mk("clean"));
    const dup = RC.addItem(Md, "2026");
    RC.updateItem(Md, dup.id, "accountName", "売上高");
    RC.updateItem(Md, dup.id, "amountRaw", "1");
    check("読取: 同一年度の科目重複を警告（合算注意）", RC.runQualityChecks(Md).some(c => c.code === "duplicate"));

    // 年度の欠落
    const My = RC.buildModel(mk("clean"));
    const y24 = RC.addItem(My, "2024");
    RC.updateItem(My, y24.id, "accountName", "売上高");
    RC.updateItem(My, y24.id, "amountRaw", "100,000");
    check("読取: 年度の欠落（2024→2026）を警告", RC.runQualityChecks(My).some(c => c.code === "year-gap"));

    // 読み取り不可（空ファイル・非対応形式）
    const insp = reader._mock.inspectFile;
    check("読取: 空ファイルは読み取り不可", insp({ name: "a.png", type: "image/png", size: 0 }).ok === false);
    check("読取: 非対応形式（.txt）は読み取り不可", insp({ name: "a.txt", type: "text/plain", size: 100 }).ok === false);
    check("読取: 画像ファイルは読み取り対象", insp({ name: "a.jpg", type: "image/jpeg", size: 100 }).ok === true);

    // 初期値に戻す
    const Mr = RC.buildModel(mk("default"));
    const e2 = Mr.items.filter(i => i.accountName === "純資産合計")[0];
    RC.updateItem(Mr, e2.id, "amountRaw", "99");
    RC.resetModel(Mr);
    check("読取: 初期値に戻す（編集を破棄）", Mr.items.filter(i => i.accountName === "純資産合計")[0].amountRaw === "40,000");
  }

  // ===== 例外処理の単体確認 =====
  const gw = HaruEngine._internal.growthOf;
  check("前期赤字→当期黒字＝「黒字転換」（定性表示）", (function () { const r = gw(500000, -200000); return r.status === "qualitative" && r.label === "黒字転換"; })());
  check("前期赤字→当期赤字＝「赤字継続」（定性表示）", (function () { const r = gw(-300000, -200000); return r.status === "qualitative" && r.label === "赤字継続"; })());
  check("前期ゼロ→「前期データ不足」", (function () { const r = gw(100, 0); return r.status === "na" && /前期データ不足/.test(r.reason); })());

  return { pass, fail, rows };
}

global.HaruTests = { run };

})(typeof window !== "undefined" ? window : globalThis);
