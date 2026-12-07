const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {
  computeCountsMetrics,
  normalizeMachineId,
  extractYearMonthOptions,
  aggregateByGranularity,
  aggregateRecords,
  recordsToCsv
} = require('../stats.js');

// 1. ②(artLowSuccess)が純ビタ精度(①③④)の分母・分子から除外され、ART50G達成率にのみ含まれることを検証
{
  const metrics = computeCountsMetrics({
    artHighSuccess: 3, // ①成功
    artHighFail: 1,    // ①ミス (-50枚)
    artLowSuccess: 4,  // ②50G獲得 (技術介入外)
    czFallSuccess: 2,  // ③成功
    czFallFail: 0,     // ③ミス
    bigSuccess: 15,    // ④成功
    bigFail: 3         // ④ミス (-30枚)
  });

  // 純ビタ = (3+2+15) / (4+2+18) = 20 / 24 = 83.333...%
  assert.strictEqual(metrics.pureTechSuccess, 20);
  assert.strictEqual(metrics.pureTechTotal, 24);
  assert(Math.abs(metrics.pureTechRate - (20 / 24) * 100) < 1e-9);

  // 主要ビタ(①+④) = (3+15) / (4+18) = 18 / 22
  assert.strictEqual(metrics.impactTechSuccess, 18);
  assert.strictEqual(metrics.impactTechTotal, 22);

  // ART 50G達成率 = (3+4) / (4+4) = 7 / 8 = 87.5%
  assert.strictEqual(metrics.art50Success, 7);
  assert.strictEqual(metrics.art50Total, 8);
  assert.strictEqual(metrics.art50Rate, 87.5);

  // 欠損枚数 = 1*50 + 3*10 = 80枚
  assert.strictEqual(metrics.lossArtHigh, 50);
  assert.strictEqual(metrics.lossBig, 30);
  assert.strictEqual(metrics.totalLoss, 80);
}

// 2. 機種フィルタと時系列累積・移動平均・1000Gあたり欠損の検証
{
  const records = [
    {
      id: 'r2',
      date: '2026-12-02',
      machine: 'umineko2',
      games: 4000,
      counts: { artHighSuccess: 5, artHighFail: 0, artLowSuccess: 1, czFallSuccess: 0, czFallFail: 0, bigSuccess: 5, bigFail: 0 },
      createdAt: 200
    },
    {
      id: 'r1',
      date: '2026-12-01',
      machine: 'umineko2',
      games: 2000,
      counts: { artHighSuccess: 1, artHighFail: 1, artLowSuccess: 0, czFallSuccess: 0, czFallFail: 0, bigSuccess: 3, bigFail: 1 },
      createdAt: 100
    },
    {
      id: 'r3',
      date: '2026-12-03',
      machine: 'higurashi2',
      games: 3000,
      counts: { artHighSuccess: 2, artHighFail: 0, artLowSuccess: 2, czFallSuccess: 1, czFallFail: 0, bigSuccess: 7, bigFail: 0 },
      createdAt: 300
    }
  ];

  const uminekoOnly = aggregateRecords(records, 'umineko2', 5);
  assert.strictEqual(uminekoOnly.sessionCount, 2);
  assert.strictEqual(uminekoOnly.series[0].id, 'r1'); // 日付昇順
  assert.strictEqual(uminekoOnly.series[1].id, 'r2');

  // r1: 4/6 = 66.67%, r2: 10/10 = 100% -> 累積: 14/16 = 87.5%
  assert(Math.abs(uminekoOnly.series[0].sessionPureRate - (4 / 6) * 100) < 1e-9);
  assert.strictEqual(uminekoOnly.series[1].cumulativePureRate, 87.5);
  assert.strictEqual(uminekoOnly.summary.totalLoss, 60); // 1*50 + 1*10
  assert.strictEqual(uminekoOnly.totalGames, 6000);
  assert.strictEqual(uminekoOnly.lossPer1000G, 10); // 60枚 / 6000G * 1000G = 10枚

  const allAgg = aggregateRecords(records, 'all', 5);
  assert.strictEqual(allAgg.sessionCount, 3);
  assert.strictEqual(allAgg.summary.counts.artLowSuccess, 3);
}

// 3. CSV出力にヘッダーとBOMが含まれることを検証
{
  const csv = recordsToCsv([
    {
      id: 'c1',
      date: '2026-12-05',
      machine: 'higurashi2',
      games: 1000,
      memo: 'テスト,"メモ"',
      counts: { artHighSuccess: 2, artHighFail: 0, artLowSuccess: 1, czFallSuccess: 1, czFallFail: 0, bigSuccess: 6, bigFail: 1 },
      createdAt: 1
    }
  ]);
  assert(csv.startsWith('\uFEFF日付,機種,総回転数'));
  assert(csv.includes('ひぐらし祭2'));
  assert(csv.includes('"テスト,""メモ"""'));
  assert(csv.includes(',2026,2026-12'));
}

// 4. 日・月・年単位のグルーピング集計および年月フィルタの検証
{
  const multiRecords = [
    { id: 'a1', date: '2025-12-20', machine: 'umineko2', games: 2000, counts: { artHighSuccess: 2, artHighFail: 2, artLowSuccess: 0, czFallSuccess: 0, czFallFail: 0, bigSuccess: 6, bigFail: 0 }, createdAt: 1 },
    { id: 'a2', date: '2026-11-10', machine: 'umineko2', games: 3000, counts: { artHighSuccess: 4, artHighFail: 0, artLowSuccess: 1, czFallSuccess: 0, czFallFail: 0, bigSuccess: 6, bigFail: 0 }, createdAt: 2 },
    { id: 'a3', date: '2026-11-10', machine: 'higurashi2', games: 1500, counts: { artHighSuccess: 1, artHighFail: 1, artLowSuccess: 0, czFallSuccess: 0, czFallFail: 0, bigSuccess: 3, bigFail: 1 }, createdAt: 3 },
    { id: 'a4', date: '2026-12-05', machine: 'higurashi2', games: 4000, counts: { artHighSuccess: 5, artHighFail: 0, artLowSuccess: 2, czFallSuccess: 1, czFallFail: 0, bigSuccess: 14, bigFail: 0 }, createdAt: 4 }
  ];

  const opts = extractYearMonthOptions(multiRecords);
  assert.deepStrictEqual(opts.years, ['2026', '2025']);
  assert.deepStrictEqual(opts.months, ['2026-12', '2026-11', '2025-12']);

  // 日別：2026-11-10 の2稼働が1バケットに合算される（4バケット→3バケット）
  const byDay = aggregateByGranularity(multiRecords, 'all', 'day', 5);
  assert.strictEqual(byDay.bucketCount, 3);
  assert.strictEqual(byDay.series[1].periodKey, '2026-11-10');
  assert.strictEqual(byDay.series[1].sessionCount, 2);
  // 2026-11-10合算: (4+6+1+3)/(4+6+2+4) = 14/16 = 87.5%
  assert.strictEqual(byDay.series[1].sessionPureRate, 87.5);

  // 月別：2025-12, 2026-11, 2026-12 の3バケット
  const byMonth = aggregateByGranularity(multiRecords, 'all', 'month', 5);
  assert.strictEqual(byMonth.bucketCount, 3);
  assert.strictEqual(byMonth.series[2].label, '26/12月');

  // 年別：2025, 2026 の2バケット
  const byYear = aggregateByGranularity(multiRecords, 'all', 'year', 5);
  assert.strictEqual(byYear.bucketCount, 2);
  assert.strictEqual(byYear.series[0].label, '2025年');
  assert.strictEqual(byYear.series[1].label, '2026年');
  assert.strictEqual(byYear.series[1].sessionCount, 3);

  // 年月フィルタ：2026-11 のみ
  const filteredMonth = aggregateByGranularity(multiRecords, 'all', 'session', 5, { year: '2026', month: '2026-11' });
  assert.strictEqual(filteredMonth.sessionCount, 2);
}

// 5. 機種名自動判定と sample-import.json の検証
{
  assert.strictEqual(normalizeMachineId('umineko2'), 'umineko2');
  assert.strictEqual(normalizeMachineId('うみねこ2'), 'umineko2');
  assert.strictEqual(normalizeMachineId('Lパチスロうみねこのなく頃に2'), 'umineko2');
  assert.strictEqual(normalizeMachineId('higurashi2'), 'higurashi2');
  assert.strictEqual(normalizeMachineId('ひぐらし祭2'), 'higurashi2');

  const samplePath = path.join(__dirname, '..', 'sample-import.json');
  const sampleData = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
  assert(Array.isArray(sampleData) && sampleData.length === 2);
  assert.strictEqual(sampleData[0].machine, 'umineko2');
  assert.strictEqual(sampleData[1].machine, 'higurashi2');
}

console.log('All stats tests passed!');
