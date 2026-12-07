(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TechStats = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MACHINES = {
    umineko2: {
      id: 'umineko2',
      name: 'Lパチスロうみねこのなく頃に2',
      shortName: 'うみねこ2',
      color: '#e11d48'
    },
    higurashi2: {
      id: 'higurashi2',
      name: 'Lパチスロひぐらしのなく頃に祭2',
      shortName: 'ひぐらし祭2',
      color: '#0ea5e9'
    }
  };

  const EMPTY_COUNTS = {
    artHighSuccess: 0,
    artHighFail: 0,
    artLowSuccess: 0,
    czFallSuccess: 0,
    czFallFail: 0,
    bigSuccess: 0,
    bigFail: 0
  };

  function toNonNegativeInt(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.floor(n);
  }

  function normalizeCounts(raw) {
    const src = raw || {};
    return {
      artHighSuccess: toNonNegativeInt(src.artHighSuccess),
      artHighFail: toNonNegativeInt(src.artHighFail),
      artLowSuccess: toNonNegativeInt(src.artLowSuccess),
      czFallSuccess: toNonNegativeInt(src.czFallSuccess),
      czFallFail: toNonNegativeInt(src.czFallFail),
      bigSuccess: toNonNegativeInt(src.bigSuccess),
      bigFail: toNonNegativeInt(src.bigFail)
    };
  }

  function normalizeMachineId(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'higurashi2' || s.includes('ひぐらし') || s.includes('higurashi')) {
      return 'higurashi2';
    }
    if (s === 'umineko2' || s.includes('うみねこ') || s.includes('umineko')) {
      return 'umineko2';
    }
    return 'umineko2';
  }

  function calcRate(success, total) {
    if (!total || total <= 0) return null;
    return (success / total) * 100;
  }

  function computeCountsMetrics(rawCounts) {
    const c = normalizeCounts(rawCounts);
    const artHighTotal = c.artHighSuccess + c.artHighFail;
    const czFallTotal = c.czFallSuccess + c.czFallFail;
    const bigTotal = c.bigSuccess + c.bigFail;

    // ②(artLowSuccess)は技術介入ではないため純ビタ精度の分母・分子から除外
    const pureTechSuccess = c.artHighSuccess + c.czFallSuccess + c.bigSuccess;
    const pureTechTotal = artHighTotal + czFallTotal + bigTotal;

    // 機械割直結ビタ（①と④）
    const impactTechSuccess = c.artHighSuccess + c.bigSuccess;
    const impactTechTotal = artHighTotal + bigTotal;

    // ART 50Gスタート率（①成功 + ② / ①試行 + ②）
    const art50Success = c.artHighSuccess + c.artLowSuccess;
    const art50Total = artHighTotal + c.artLowSuccess;

    const lossArtHigh = c.artHighFail * 50;
    const lossBig = c.bigFail * 10;
    const totalLoss = lossArtHigh + lossBig;

    return {
      counts: c,
      artHighTotal,
      artHighRate: calcRate(c.artHighSuccess, artHighTotal),
      czFallTotal,
      czFallRate: calcRate(c.czFallSuccess, czFallTotal),
      bigTotal,
      bigRate: calcRate(c.bigSuccess, bigTotal),
      pureTechSuccess,
      pureTechTotal,
      pureTechRate: calcRate(pureTechSuccess, pureTechTotal),
      impactTechSuccess,
      impactTechTotal,
      impactTechRate: calcRate(impactTechSuccess, impactTechTotal),
      art50Success,
      art50Total,
      art50Rate: calcRate(art50Success, art50Total),
      lossArtHigh,
      lossBig,
      totalLoss
    };
  }

  function sortRecordsChronological(records) {
    return [...(records || [])].sort((a, b) => {
      const dateCmp = String(a.date || '').localeCompare(String(b.date || ''));
      if (dateCmp !== 0) return dateCmp;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
  }

  function getPeriodKey(dateStr, granularity) {
    const str = String(dateStr || '');
    if (granularity === 'year') return str.slice(0, 4) || 'unknown';
    if (granularity === 'month') return str.slice(0, 7) || 'unknown';
    return str || 'unknown';
  }

  function formatPeriodLabel(periodKey, granularity) {
    if (granularity === 'year') return `${periodKey}年`;
    if (granularity === 'month') {
      const parts = periodKey.split('-');
      return parts.length === 2 ? `${parts[0].slice(2)}/${Number(parts[1])}月` : periodKey;
    }
    const parts = periodKey.split('-');
    return parts.length === 3 ? `${Number(parts[1])}/${Number(parts[2])}` : periodKey;
  }

  function extractYearMonthOptions(records) {
    const years = new Set();
    const months = new Set();
    for (const r of records || []) {
      const d = String(r.date || '');
      if (d.length >= 4) years.add(d.slice(0, 4));
      if (d.length >= 7) months.add(d.slice(0, 7));
    }
    return {
      years: [...years].sort().reverse(),
      months: [...months].sort().reverse()
    };
  }

  function filterRecordsByPeriod(records, yearFilter, monthFilter) {
    return (records || []).filter((r) => {
      const d = String(r.date || '');
      if (yearFilter && yearFilter !== 'all' && d.slice(0, 4) !== yearFilter) return false;
      if (monthFilter && monthFilter !== 'all' && d.slice(0, 7) !== monthFilter) return false;
      return true;
    });
  }

  function aggregateByGranularity(records, machineFilter, granularity, movingWindow, periodFilter) {
    const mode = granularity || 'session';
    const windowSize = movingWindow && movingWindow > 0 ? movingWindow : 5;
    const pf = periodFilter || {};

    let filtered = (records || []).filter((r) => {
      if (!machineFilter || machineFilter === 'all') return true;
      return r.machine === machineFilter;
    });
    filtered = filterRecordsByPeriod(filtered, pf.year, pf.month);

    const sorted = sortRecordsChronological(filtered);

    const totalCounts = { ...EMPTY_COUNTS };
    let totalGames = 0;

    // まず期間（sessionなら1レコードごと、day/month/yearならキーごと）にまとめる
    const buckets = [];
    const bucketMap = new Map();

    for (let i = 0; i < sorted.length; i++) {
      const rec = sorted[i];
      const m = computeCountsMetrics(rec.counts);

      for (const key of Object.keys(EMPTY_COUNTS)) {
        totalCounts[key] += m.counts[key];
      }
      const g = Number.isFinite(Number(rec.games)) && Number(rec.games) > 0 ? Math.floor(Number(rec.games)) : 0;
      totalGames += g;

      if (mode === 'session') {
        buckets.push({
          id: rec.id,
          date: rec.date,
          periodKey: rec.date,
          label: formatPeriodLabel(rec.date, 'day'),
          machine: rec.machine,
          memo: rec.memo || '',
          games: rec.games || null,
          sessionCount: 1,
          counts: { ...m.counts }
        });
      } else {
        const key = getPeriodKey(rec.date, mode);
        let bucket = bucketMap.get(key);
        if (!bucket) {
          bucket = {
            id: `${mode}_${key}`,
            date: key,
            periodKey: key,
            label: formatPeriodLabel(key, mode),
            machine: machineFilter && machineFilter !== 'all' ? machineFilter : 'mixed',
            memo: '',
            games: 0,
            sessionCount: 0,
            counts: { ...EMPTY_COUNTS }
          };
          bucketMap.set(key, bucket);
          buckets.push(bucket);
        }
        bucket.sessionCount += 1;
        bucket.games += g;
        for (const ck of Object.keys(EMPTY_COUNTS)) {
          bucket.counts[ck] += m.counts[ck];
        }
      }
    }

    let cumSuccess = 0;
    let cumTotal = 0;
    const series = [];

    for (let i = 0; i < buckets.length; i++) {
      const b = buckets[i];
      const m = computeCountsMetrics(b.counts);

      cumSuccess += m.pureTechSuccess;
      cumTotal += m.pureTechTotal;

      const startIdx = Math.max(0, i - windowSize + 1);
      let winSuccess = 0;
      let winTotal = 0;
      for (let j = startIdx; j <= i; j++) {
        const jm = computeCountsMetrics(buckets[j].counts);
        winSuccess += jm.pureTechSuccess;
        winTotal += jm.pureTechTotal;
      }

      series.push({
        id: b.id,
        date: b.date,
        periodKey: b.periodKey,
        label: b.label,
        granularity: mode,
        machine: b.machine,
        memo: b.memo,
        games: b.games || null,
        sessionCount: b.sessionCount,
        metrics: m,
        sessionPureRate: m.pureTechRate,
        cumulativePureRate: calcRate(cumSuccess, cumTotal),
        movingAvgPureRate: calcRate(winSuccess, winTotal)
      });
    }

    const summary = computeCountsMetrics(totalCounts);
    const sessionCount = sorted.length;
    const avgLossPerSession = sessionCount > 0 ? summary.totalLoss / sessionCount : 0;
    const lossPer1000G = totalGames > 0 ? (summary.totalLoss / totalGames) * 1000 : null;

    return {
      granularity: mode,
      sessionCount,
      bucketCount: series.length,
      totalGames,
      avgLossPerSession,
      lossPer1000G,
      summary,
      series
    };
  }

  function aggregateRecords(records, machineFilter, movingWindow) {
    return aggregateByGranularity(records, machineFilter, 'session', movingWindow);
  }

  function recordsToCsv(records) {
    const header = [
      '日付',
      '機種',
      '総回転数',
      '①ART高_成功',
      '①ART高_ミス',
      '②ART低_50G',
      '③CZ転落_成功',
      '③CZ転落_ミス',
      '④BIG中_成功',
      '④BIG中_ミス',
      '純ビタ精度(%)',
      '欠損枚数',
      'メモ',
      '年',
      '月'
    ];
    const sorted = sortRecordsChronological(records);
    const rows = sorted.map((r) => {
      const m = computeCountsMetrics(r.counts);
      const machineName = (MACHINES[r.machine] && MACHINES[r.machine].shortName) || r.machine;
      const rateStr = m.pureTechRate !== null ? m.pureTechRate.toFixed(1) : '';
      const memoEscaped = '"' + String(r.memo || '').replace(/"/g, '""') + '"';
      const d = String(r.date || '');
      const year = d.slice(0, 4);
      const month = d.slice(0, 7);
      return [
        r.date,
        machineName,
        r.games || '',
        m.counts.artHighSuccess,
        m.counts.artHighFail,
        m.counts.artLowSuccess,
        m.counts.czFallSuccess,
        m.counts.czFallFail,
        m.counts.bigSuccess,
        m.counts.bigFail,
        rateStr,
        m.totalLoss,
        memoEscaped,
        year,
        month
      ].join(',');
    });
    return '\uFEFF' + [header.join(','), ...rows].join('\r\n');
  }

  return {
    MACHINES,
    EMPTY_COUNTS,
    toNonNegativeInt,
    normalizeCounts,
    normalizeMachineId,
    calcRate,
    computeCountsMetrics,
    sortRecordsChronological,
    getPeriodKey,
    extractYearMonthOptions,
    filterRecordsByPeriod,
    aggregateByGranularity,
    aggregateRecords,
    recordsToCsv
  };
}));
