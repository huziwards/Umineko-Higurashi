(function () {
  'use strict';

  const STORAGE_KEY_RECORDS = 'pachislot_tech_records_v1';
  const STORAGE_KEY_DRAFT = 'pachislot_tech_draft_v1';
  const DRAFT_PHOTO_KEY = '__draft__';
  const MAX_PHOTOS_PER_RECORD = 4;

  const {
    MACHINES,
    EMPTY_COUNTS,
    toNonNegativeInt,
    normalizeCounts,
    normalizeMachineId,
    computeCountsMetrics,
    sortRecordsChronological,
    extractYearMonthOptions,
    filterRecordsByPeriod,
    aggregateByGranularity,
    recordsToCsv
  } = window.TechStats;

  const {
    renderGrowthChart,
    renderCategoryChart,
    renderLossChart
  } = window.TechCharts;

  const PhotoStore = window.PhotoStore;

  function todayStr() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function generateId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function createEmptyDraft() {
    return {
      machine: 'umineko2',
      date: todayStr(),
      games: '',
      memo: '',
      counts: { ...EMPTY_COUNTS }
    };
  }

  function loadRecords() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_RECORDS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveRecords(records) {
    localStorage.setItem(STORAGE_KEY_RECORDS, JSON.stringify(records));
  }

  function loadDraft() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_DRAFT);
      if (!raw) return createEmptyDraft();
      const parsed = JSON.parse(raw);
      return {
        machine: MACHINES[parsed.machine] ? parsed.machine : 'umineko2',
        date: parsed.date || todayStr(),
        games: parsed.games || '',
        memo: parsed.memo || '',
        counts: normalizeCounts(parsed.counts)
      };
    } catch {
      return createEmptyDraft();
    }
  }

  function saveDraft(draft) {
    localStorage.setItem(STORAGE_KEY_DRAFT, JSON.stringify(draft));
  }

  const state = {
    records: loadRecords(),
    draft: loadDraft(),
    draftPhotos: [],
    editPhotos: [],
    machineFilter: 'all',
    granularity: 'session',
    statsYear: 'all',
    statsMonth: 'all',
    historyYear: 'all',
    historyMonth: 'all',
    historyMachine: 'all',
    activeTab: 'tab-count'
  };

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 2200);
  }

  function formatRate(rate) {
    return rate === null || rate === undefined ? '--.-%' : `${rate.toFixed(1)}%`;
  }

  function vibrateLight() {
    if (navigator.vibrate) {
      navigator.vibrate(10);
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== 写真UI・ライトボックス ====================
  function openLightbox(dataUrl) {
    if (!dataUrl) return;
    document.getElementById('lightbox-img').src = dataUrl;
    document.getElementById('lightbox').classList.remove('hidden');
  }

  function closeLightbox() {
    document.getElementById('lightbox').classList.add('hidden');
    document.getElementById('lightbox-img').src = '';
  }

  function renderPhotoStrip(container, photos, onRemove) {
    if (!photos || photos.length === 0) {
      container.innerHTML = '';
      container.classList.add('hidden');
      return;
    }
    container.classList.remove('hidden');
    container.innerHTML = '';
    photos.forEach((p, idx) => {
      const wrap = document.createElement('div');
      wrap.className = 'photo-thumb-wrap';

      const img = document.createElement('img');
      img.className = 'photo-thumb';
      img.src = p.dataUrl;
      img.alt = `写真${idx + 1}`;
      img.addEventListener('click', () => openLightbox(p.dataUrl));
      wrap.appendChild(img);

      if (typeof onRemove === 'function') {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'photo-remove-btn';
        rm.textContent = '✕';
        rm.setAttribute('aria-label', '写真を削除');
        rm.addEventListener('click', (e) => {
          e.stopPropagation();
          onRemove(idx);
        });
        wrap.appendChild(rm);
      }
      container.appendChild(wrap);
    });
  }

  async function appendCompressedPhotos(fileList, targetArray) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return 0;
    const remain = MAX_PHOTOS_PER_RECORD - targetArray.length;
    if (remain <= 0) {
      showToast(`写真は最大${MAX_PHOTOS_PER_RECORD}枚まで添付できます`);
      return 0;
    }
    const picked = files.slice(0, remain);
    let added = 0;
    for (const file of picked) {
      try {
        const item = await PhotoStore.compressImageFile(file, 960, 0.72);
        targetArray.push(item);
        added++;
      } catch {
        // skip invalid image
      }
    }
    if (files.length > remain) {
      showToast(`最大${MAX_PHOTOS_PER_RECORD}枚までのため一部のみ追加しました`);
    }
    return added;
  }

  function renderDraftPhotosUI() {
    document.getElementById('draft-photo-count').textContent = `${state.draftPhotos.length} / ${MAX_PHOTOS_PER_RECORD}枚`;
    renderPhotoStrip(
      document.getElementById('draft-photo-preview'),
      state.draftPhotos,
      async (idx) => {
        state.draftPhotos.splice(idx, 1);
        await PhotoStore.setPhotos(DRAFT_PHOTO_KEY, state.draftPhotos);
        renderDraftPhotosUI();
      }
    );
  }

  function renderEditPhotosUI() {
    document.getElementById('edit-photo-count').textContent = `${state.editPhotos.length} / ${MAX_PHOTOS_PER_RECORD}枚`;
    renderPhotoStrip(
      document.getElementById('edit-photo-preview'),
      state.editPhotos,
      (idx) => {
        state.editPhotos.splice(idx, 1);
        renderEditPhotosUI();
      }
    );
  }

  // ==================== カウント画面更新 ====================
  function updateLiveMetricsUI() {
    const m = computeCountsMetrics(state.draft.counts);
    document.getElementById('live-pure-rate').textContent = formatRate(m.pureTechRate);
    document.getElementById('live-pure-count').textContent = `${m.pureTechSuccess} / ${m.pureTechTotal}`;
    document.getElementById('live-loss').textContent = `${m.totalLoss}枚`;
    document.getElementById('live-impact-rate').textContent = `主要 ${formatRate(m.impactTechRate)}`;
    document.getElementById('live-art50-rate').textContent = formatRate(m.art50Rate);
    document.getElementById('live-art50-count').textContent = `${m.art50Success} / ${m.art50Total}`;

    document.getElementById('stat-artHigh').textContent = `${formatRate(m.artHighRate)} (${m.counts.artHighSuccess}/${m.artHighTotal})`;
    document.getElementById('stat-big').textContent = `${formatRate(m.bigRate)} (${m.counts.bigSuccess}/${m.bigTotal})`;
    document.getElementById('stat-czFall').textContent = `${formatRate(m.czFallRate)} (${m.counts.czFallSuccess}/${m.czFallTotal})`;
    document.getElementById('stat-artLow').textContent = `${m.counts.artLowSuccess}回`;
  }

  function renderDraftUI() {
    const d = state.draft;
    document.querySelectorAll('.machine-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.machine === d.machine);
    });

    document.getElementById('draft-date').value = d.date;
    document.getElementById('draft-games').value = d.games;
    document.getElementById('draft-memo').value = d.memo;

    for (const [key, val] of Object.entries(d.counts)) {
      const numEl = document.getElementById(`val-${key}`);
      if (numEl && document.activeElement !== numEl) {
        numEl.value = String(val);
      }
    }

    updateLiveMetricsUI();
    document.getElementById('header-total-sessions').textContent = `${state.records.length}稼働`;
    renderDraftPhotosUI();
  }

  // ==================== 年・月セレクト同期 ====================
  function syncPeriodSelectOptions(yearSelectEl, monthSelectEl, selectedYear, selectedMonth) {
    const { years, months } = extractYearMonthOptions(state.records);

    const prevYear = years.includes(selectedYear) ? selectedYear : 'all';
    yearSelectEl.innerHTML = '<option value="all">すべての年</option>' +
      years.map((y) => `<option value="${y}">${y}年</option>`).join('');
    yearSelectEl.value = prevYear;

    const visibleMonths = prevYear === 'all'
      ? months
      : months.filter((m) => m.startsWith(`${prevYear}-`));
    const prevMonth = visibleMonths.includes(selectedMonth) ? selectedMonth : 'all';
    monthSelectEl.innerHTML = '<option value="all">すべての月</option>' +
      visibleMonths.map((m) => {
        const [yy, mm] = m.split('-');
        return `<option value="${m}">${yy}年${Number(mm)}月</option>`;
      }).join('');
    monthSelectEl.value = prevMonth;

    return { year: prevYear, month: prevMonth };
  }

  // ==================== グラフ・分析画面更新 ====================
  function showPointDetail(point) {
    const box = document.getElementById('growth-point-detail');
    const machineLabel = point.machine === 'mixed'
      ? '全機種合算'
      : (MACHINES[point.machine] ? MACHINES[point.machine].shortName : point.machine);
    const titleDate = point.granularity === 'year'
      ? `${point.periodKey}年`
      : point.granularity === 'month'
        ? `${point.periodKey.replace('-', '年')}月`
        : point.date;
    const countBadge = point.sessionCount > 1 ? ` (${point.sessionCount}稼働合算)` : '';
    const m = point.metrics;
    const memoHtml = point.memo ? `<div>メモ: ${escapeHtml(point.memo)}</div>` : '';
    box.innerHTML = `
      <div><strong>${escapeHtml(titleDate)} [${escapeHtml(machineLabel)}]${escapeHtml(countBadge)}</strong></div>
      <div>期間純ビタ: <strong>${formatRate(point.sessionPureRate)}</strong> (${m.pureTechSuccess}/${m.pureTechTotal}) ／ 累積: <strong>${formatRate(point.cumulativePureRate)}</strong></div>
      <div>①ART高 ${m.counts.artHighSuccess}/${m.artHighTotal} ・ ④BIG ${m.counts.bigSuccess}/${m.bigTotal} ・ ③CZ ${m.counts.czFallSuccess}/${m.czFallTotal} ・ ②低 ${m.counts.artLowSuccess}</div>
      <div>欠損: <strong>${m.totalLoss}枚</strong> (①-${m.lossArtHigh} / ④-${m.lossBig})</div>
      ${memoHtml}
    `;
    box.classList.remove('hidden');
  }

  function renderStatsUI() {
    document.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.filter === state.machineFilter);
    });
    document.querySelectorAll('.gran-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.gran === state.granularity);
    });

    const synced = syncPeriodSelectOptions(
      document.getElementById('stats-year-filter'),
      document.getElementById('stats-month-filter'),
      state.statsYear,
      state.statsMonth
    );
    state.statsYear = synced.year;
    state.statsMonth = synced.month;

    const agg = aggregateByGranularity(
      state.records,
      state.machineFilter,
      state.granularity,
      5,
      { year: state.statsYear, month: state.statsMonth }
    );
    const s = agg.summary;

    document.getElementById('kpi-pure-rate').textContent = formatRate(s.pureTechRate);
    document.getElementById('kpi-pure-detail').textContent = `${s.pureTechSuccess} / ${s.pureTechTotal}回 (${agg.sessionCount}稼働)`;

    document.getElementById('kpi-impact-rate').textContent = formatRate(s.impactTechRate);
    document.getElementById('kpi-impact-detail').textContent = `${s.impactTechSuccess} / ${s.impactTechTotal}回`;

    document.getElementById('kpi-total-loss').textContent = `${s.totalLoss.toLocaleString()}枚`;
    const avgText = agg.lossPer1000G !== null
      ? `平均 ${Math.round(agg.avgLossPerSession)}枚/稼働 ・ ${agg.lossPer1000G.toFixed(1)}枚/1000G`
      : `平均 ${Math.round(agg.avgLossPerSession)}枚/稼働`;
    document.getElementById('kpi-loss-detail').textContent = avgText;

    document.getElementById('kpi-art50-rate').textContent = formatRate(s.art50Rate);
    document.getElementById('kpi-art50-detail').textContent = `${s.art50Success} / ${s.art50Total}回 (②${s.counts.artLowSuccess}回含む)`;

    document.getElementById('growth-point-detail').classList.add('hidden');

    renderGrowthChart(
      document.getElementById('growth-chart-container'),
      agg.series,
      showPointDetail
    );
    renderCategoryChart(
      document.getElementById('category-chart-container'),
      s
    );
    renderLossChart(
      document.getElementById('loss-chart-container'),
      agg.series,
      showPointDetail
    );
  }

  // ==================== 履歴画面更新 ====================
  async function renderHistoryUI() {
    const synced = syncPeriodSelectOptions(
      document.getElementById('history-year-filter'),
      document.getElementById('history-month-filter'),
      state.historyYear,
      state.historyMonth
    );
    state.historyYear = synced.year;
    state.historyMonth = synced.month;
    document.getElementById('history-machine-filter').value = state.historyMachine;

    let filtered = filterRecordsByPeriod(state.records, state.historyYear, state.historyMonth);
    if (state.historyMachine !== 'all') {
      filtered = filtered.filter((r) => r.machine === state.historyMachine);
    }

    const sortedDesc = sortRecordsChronological(filtered).reverse();
    document.getElementById('history-count-label').textContent = `${sortedDesc.length}件`;
    document.getElementById('header-total-sessions').textContent = `${state.records.length}稼働`;

    const listEl = document.getElementById('history-list');
    if (sortedDesc.length === 0) {
      listEl.innerHTML = '<div class="card chart-empty">該当する稼働履歴がありません。「カウント」から記録するか、上の「サンプル投入」でグラフの動きを試せます。</div>';
      return;
    }

    listEl.innerHTML = sortedDesc
      .map((rec) => {
        const m = computeCountsMetrics(rec.counts);
        const machineInfo = MACHINES[rec.machine] || { shortName: rec.machine, id: rec.machine };
        const gamesChip = rec.games ? `<span class="chip">${Number(rec.games).toLocaleString()}G</span>` : '';
        const memoHtml = rec.memo ? `<p class="history-memo">${escapeHtml(rec.memo)}</p>` : '';
        return `
          <article class="card history-item" data-id="${escapeHtml(rec.id)}">
            <div class="history-top">
              <div class="history-date-machine">
                <span class="history-date">${escapeHtml(rec.date)}</span>
                <span class="machine-tag ${escapeHtml(machineInfo.id)}">${escapeHtml(machineInfo.shortName)}</span>
              </div>
              <span class="history-rate">${formatRate(m.pureTechRate)}</span>
            </div>
            <div class="history-chips">
              <span class="chip">①高 ${m.counts.artHighSuccess}/${m.artHighTotal}</span>
              <span class="chip">④BIG ${m.counts.bigSuccess}/${m.bigTotal}</span>
              <span class="chip">③CZ ${m.counts.czFallSuccess}/${m.czFallTotal}</span>
              <span class="chip">②低 ${m.counts.artLowSuccess}</span>
              <span class="chip loss">欠損 -${m.totalLoss}枚</span>
              ${gamesChip}
            </div>
            ${memoHtml}
            <div class="photo-strip hidden" id="history-photos-${escapeHtml(rec.id)}"></div>
            <div class="history-actions">
              <button type="button" class="mini-btn" data-action="edit" data-id="${escapeHtml(rec.id)}">編集</button>
              <button type="button" class="mini-btn danger" data-action="delete" data-id="${escapeHtml(rec.id)}">削除</button>
            </div>
          </article>
        `;
      })
      .join('');

    // 非同期で写真サムネイルを差し込み
    for (const rec of sortedDesc) {
      const stripEl = document.getElementById(`history-photos-${rec.id}`);
      if (!stripEl) continue;
      const photos = await PhotoStore.getPhotos(rec.id);
      if (photos.length > 0) {
        renderPhotoStrip(stripEl, photos, null);
      }
    }
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === tabId);
    });
    document.querySelectorAll('.nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tabId);
    });
    if (tabId === 'tab-stats') {
      renderStatsUI();
    } else if (tabId === 'tab-history') {
      renderHistoryUI();
    } else {
      renderDraftUI();
    }
  }

  // ==================== 編集モーダル ====================
  async function openEditModal(id) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    const c = normalizeCounts(rec.counts);
    document.getElementById('edit-id').value = rec.id;
    document.getElementById('edit-machine').value = MACHINES[rec.machine] ? rec.machine : 'umineko2';
    document.getElementById('edit-date').value = rec.date || todayStr();
    document.getElementById('edit-games').value = rec.games || '';
    document.getElementById('edit-memo').value = rec.memo || '';
    for (const key of Object.keys(EMPTY_COUNTS)) {
      document.getElementById(`edit-${key}`).value = c[key];
    }
    state.editPhotos = await PhotoStore.getPhotos(rec.id);
    renderEditPhotosUI();
    document.getElementById('edit-modal').classList.remove('hidden');
  }

  function closeEditModal() {
    document.getElementById('edit-modal').classList.add('hidden');
    state.editPhotos = [];
  }

  // ==================== ファイル入出力・サンプル ====================
  function downloadTextFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function buildSampleRecords() {
    const base = Date.now() - 86400000 * 60;
    return [
      {
        id: 'sample_1',
        date: '2026-10-18',
        machine: 'higurashi2',
        games: 3800,
        memo: '初回記録・BIG中に少し早ミス',
        counts: { artHighSuccess: 3, artHighFail: 2, artLowSuccess: 2, czFallSuccess: 2, czFallFail: 1, bigSuccess: 16, bigFail: 4 },
        createdAt: base + 1
      },
      {
        id: 'sample_2',
        date: '2026-10-29',
        machine: 'umineko2',
        games: 4200,
        memo: 'うみねこ初打ち・ART高で緊張',
        counts: { artHighSuccess: 4, artHighFail: 2, artLowSuccess: 1, czFallSuccess: 3, czFallFail: 1, bigSuccess: 18, bigFail: 4 },
        createdAt: base + 2
      },
      {
        id: 'sample_3',
        date: '2026-11-08',
        machine: 'higurashi2',
        games: 5100,
        memo: 'タイミング掴めてきた',
        counts: { artHighSuccess: 6, artHighFail: 2, artLowSuccess: 3, czFallSuccess: 4, czFallFail: 1, bigSuccess: 22, bigFail: 3 },
        createdAt: base + 3
      },
      {
        id: 'sample_4',
        date: '2026-11-19',
        machine: 'umineko2',
        games: 4600,
        memo: '中段青7の基準見直し',
        counts: { artHighSuccess: 5, artHighFail: 1, artLowSuccess: 2, czFallSuccess: 3, czFallFail: 1, bigSuccess: 21, bigFail: 2 },
        createdAt: base + 4
      },
      {
        id: 'sample_5',
        date: '2026-12-01',
        machine: 'higurashi2',
        games: 6000,
        memo: '終日稼働・ビタ安定',
        counts: { artHighSuccess: 8, artHighFail: 1, artLowSuccess: 4, czFallSuccess: 5, czFallFail: 0, bigSuccess: 28, bigFail: 2 },
        createdAt: base + 5
      },
      {
        id: 'sample_6',
        date: '2026-12-03',
        machine: 'umineko2',
        games: 3900,
        memo: 'ART突入高を全成功！',
        counts: { artHighSuccess: 6, artHighFail: 0, artLowSuccess: 2, czFallSuccess: 4, czFallFail: 1, bigSuccess: 19, bigFail: 1 },
        createdAt: base + 6
      },
      {
        id: 'sample_7',
        date: '2026-12-06',
        machine: 'higurashi2',
        games: 5400,
        memo: '103%完全攻略ペース',
        counts: { artHighSuccess: 7, artHighFail: 0, artLowSuccess: 3, czFallSuccess: 4, czFallFail: 0, bigSuccess: 25, bigFail: 1 },
        createdAt: base + 7
      }
    ];
  }

  // ==================== イベントバインド ====================
  function initEvents() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('.machine-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.draft.machine = btn.dataset.machine;
        saveDraft(state.draft);
        renderDraftUI();
      });
    });

    document.getElementById('draft-date').addEventListener('change', (e) => {
      state.draft.date = e.target.value || todayStr();
      saveDraft(state.draft);
    });
    document.getElementById('draft-games').addEventListener('input', (e) => {
      state.draft.games = e.target.value;
      saveDraft(state.draft);
    });
    document.getElementById('draft-memo').addEventListener('input', (e) => {
      state.draft.memo = e.target.value;
      saveDraft(state.draft);
    });

    // 写真追加（カウント画面）
    document.getElementById('btn-add-draft-photo').addEventListener('click', () => {
      document.getElementById('draft-photo-input').click();
    });
    document.getElementById('draft-photo-input').addEventListener('change', async (e) => {
      const files = e.target.files;
      const added = await appendCompressedPhotos(files, state.draftPhotos);
      e.target.value = '';
      if (added > 0) {
        await PhotoStore.setPhotos(DRAFT_PHOTO_KEY, state.draftPhotos);
        renderDraftPhotosUI();
        showToast(`${added}枚の写真を追加しました`);
      }
    });

    // カウントボタン（+1 / -1）
    document.querySelectorAll('.tap-btn, .undo-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.key;
        const delta = Number(btn.dataset.delta);
        const cur = state.draft.counts[key] || 0;
        const next = Math.max(0, cur + delta);
        if (next === cur) return;
        state.draft.counts[key] = next;
        saveDraft(state.draft);
        vibrateLight();
        renderDraftUI();
      });
    });

    // 数値の直接入力
    document.querySelectorAll('.tap-num-input').forEach((input) => {
      input.addEventListener('focus', () => {
        input.select();
      });
      input.addEventListener('input', () => {
        const key = input.dataset.key;
        const next = input.value === '' ? 0 : toNonNegativeInt(input.value);
        state.draft.counts[key] = next;
        saveDraft(state.draft);
        updateLiveMetricsUI();
      });
      input.addEventListener('blur', () => {
        const key = input.dataset.key;
        input.value = String(state.draft.counts[key] || 0);
      });
    });

    // リセット
    document.getElementById('btn-reset-draft').addEventListener('click', async () => {
      const hasCount = Object.values(state.draft.counts).some((v) => v > 0);
      if ((hasCount || state.draftPhotos.length > 0) && !window.confirm('現在のカウント・写真をリセットしますか？')) {
        return;
      }
      const keepMachine = state.draft.machine;
      state.draft = createEmptyDraft();
      state.draft.machine = keepMachine;
      state.draftPhotos = [];
      saveDraft(state.draft);
      await PhotoStore.deletePhotos(DRAFT_PHOTO_KEY);
      renderDraftUI();
      showToast('カウントをリセットしました');
    });

    // 稼働保存
    document.getElementById('btn-save-session').addEventListener('click', async () => {
      const m = computeCountsMetrics(state.draft.counts);
      const totalAny = m.pureTechTotal + m.counts.artLowSuccess;
      if (totalAny === 0 && !String(state.draft.memo || '').trim() && state.draftPhotos.length === 0) {
        showToast('カウント・メモ・写真のいずれかを入力してください');
        return;
      }
      const gamesNum = Number(state.draft.games);
      const newId = generateId();
      const newRecord = {
        id: newId,
        date: state.draft.date || todayStr(),
        machine: state.draft.machine,
        games: Number.isFinite(gamesNum) && gamesNum > 0 ? Math.floor(gamesNum) : null,
        memo: String(state.draft.memo || '').trim(),
        photoCount: state.draftPhotos.length,
        counts: { ...m.counts },
        createdAt: Date.now()
      };
      state.records.push(newRecord);
      saveRecords(state.records);
      if (state.draftPhotos.length > 0) {
        await PhotoStore.setPhotos(newId, state.draftPhotos);
      }

      const keepMachine = state.draft.machine;
      state.draft = createEmptyDraft();
      state.draft.machine = keepMachine;
      state.draftPhotos = [];
      saveDraft(state.draft);
      await PhotoStore.deletePhotos(DRAFT_PHOTO_KEY);
      renderDraftUI();
      showToast('稼働を保存しました！');
    });

    // グラフフィルタ & 日/月/年粒度
    document.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.machineFilter = btn.dataset.filter;
        renderStatsUI();
      });
    });
    document.querySelectorAll('.gran-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.granularity = btn.dataset.gran;
        renderStatsUI();
      });
    });
    document.getElementById('stats-year-filter').addEventListener('change', (e) => {
      state.statsYear = e.target.value;
      state.statsMonth = 'all';
      renderStatsUI();
    });
    document.getElementById('stats-month-filter').addEventListener('change', (e) => {
      state.statsMonth = e.target.value;
      renderStatsUI();
    });

    // 履歴フィルタ
    document.getElementById('history-year-filter').addEventListener('change', (e) => {
      state.historyYear = e.target.value;
      state.historyMonth = 'all';
      renderHistoryUI();
    });
    document.getElementById('history-month-filter').addEventListener('change', (e) => {
      state.historyMonth = e.target.value;
      renderHistoryUI();
    });
    document.getElementById('history-machine-filter').addEventListener('change', (e) => {
      state.historyMachine = e.target.value;
      renderHistoryUI();
    });

    // 履歴の編集・削除
    document.getElementById('history-list').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      if (btn.dataset.action === 'edit') {
        openEditModal(id);
      } else if (btn.dataset.action === 'delete') {
        if (!window.confirm('この稼働記録を削除しますか？')) return;
        state.records = state.records.filter((r) => r.id !== id);
        saveRecords(state.records);
        await PhotoStore.deletePhotos(id);
        renderHistoryUI();
        showToast('記録を削除しました');
      }
    });

    // 編集モーダル操作
    document.getElementById('btn-close-modal').addEventListener('click', closeEditModal);
    document.getElementById('btn-cancel-edit').addEventListener('click', closeEditModal);
    document.getElementById('edit-modal-backdrop').addEventListener('click', closeEditModal);

    document.getElementById('btn-add-edit-photo').addEventListener('click', () => {
      document.getElementById('edit-photo-input').click();
    });
    document.getElementById('edit-photo-input').addEventListener('change', async (e) => {
      const added = await appendCompressedPhotos(e.target.files, state.editPhotos);
      e.target.value = '';
      if (added > 0) {
        renderEditPhotosUI();
      }
    });

    document.getElementById('edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('edit-id').value;
      const idx = state.records.findIndex((r) => r.id === id);
      if (idx === -1) return;

      const gamesVal = Number(document.getElementById('edit-games').value);
      const counts = {};
      for (const key of Object.keys(EMPTY_COUNTS)) {
        counts[key] = document.getElementById(`edit-${key}`).value;
      }

      state.records[idx] = {
        ...state.records[idx],
        machine: document.getElementById('edit-machine').value,
        date: document.getElementById('edit-date').value || todayStr(),
        games: Number.isFinite(gamesVal) && gamesVal > 0 ? Math.floor(gamesVal) : null,
        memo: String(document.getElementById('edit-memo').value || '').trim(),
        photoCount: state.editPhotos.length,
        counts: normalizeCounts(counts)
      };

      saveRecords(state.records);
      await PhotoStore.setPhotos(id, state.editPhotos);
      closeEditModal();
      renderHistoryUI();
      showToast('記録を更新しました');
    });

    // ライトボックス
    document.getElementById('lightbox-close').addEventListener('click', closeLightbox);
    document.getElementById('lightbox-backdrop').addEventListener('click', closeLightbox);

    // データ管理（JSON写真込み保存/復元・CSV・サンプル・全削除）
    document.getElementById('btn-export-json').addEventListener('click', async () => {
      const photos = await PhotoStore.getAllPhotosMap();
      delete photos[DRAFT_PHOTO_KEY];
      const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        records: state.records,
        photos
      };
      downloadTextFile(`pachislot-tech-backup-${todayStr()}.json`, JSON.stringify(payload, null, 2), 'application/json');
      showToast('写真込みJSONバックアップを保存しました');
    });

    document.getElementById('btn-import-json').addEventListener('click', () => {
      document.getElementById('import-file-input').click();
    });

    document.getElementById('import-file-input').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : parsed.records;
        const photosMap = (!Array.isArray(parsed) && parsed.photos && typeof parsed.photos === 'object') ? parsed.photos : {};
        if (!Array.isArray(list)) {
          showToast('JSONの形式が正しくありません');
          return;
        }
        const existingIds = new Set(state.records.map((r) => r.id));
        let added = 0;
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const id = item.id || generateId();
          if (existingIds.has(id)) continue;
          existingIds.add(id);
          const itemPhotos = Array.isArray(photosMap[id]) ? photosMap[id] : [];
          state.records.push({
            id,
            date: item.date || todayStr(),
            machine: normalizeMachineId(item.machine),
            games: item.games || null,
            memo: item.memo || '',
            photoCount: itemPhotos.length,
            counts: normalizeCounts(item.counts),
            createdAt: item.createdAt || Date.now()
          });
          if (itemPhotos.length > 0) {
            await PhotoStore.setPhotos(id, itemPhotos);
          }
          added++;
        }
        saveRecords(state.records);
        renderHistoryUI();
        showToast(`${added}件の記録を読み込みました`);
      } catch {
        showToast('ファイルの読み込みに失敗しました');
      }
    });

    document.getElementById('btn-export-csv').addEventListener('click', () => {
      if (state.records.length === 0) {
        showToast('出力する記録がありません');
        return;
      }
      const csv = recordsToCsv(state.records);
      downloadTextFile(`pachislot-tech-log-${todayStr()}.csv`, csv, 'text/csv;charset=utf-8');
      showToast('CSVファイルを出力しました');
    });

    document.getElementById('btn-download-template').addEventListener('click', () => {
      const template = [
        {
          date: '2026-11-15',
          machine: 'umineko2',
          games: 4200,
          memo: 'うみねこ2の例（不要ならgamesやmemoは省略可）',
          counts: {
            artHighSuccess: 5,
            artHighFail: 1,
            artLowSuccess: 2,
            czFallSuccess: 3,
            czFallFail: 0,
            bigSuccess: 20,
            bigFail: 2
          }
        },
        {
          date: '2026-11-20',
          machine: 'higurashi2',
          games: 5000,
          memo: 'ひぐらし祭2の例',
          counts: {
            artHighSuccess: 6,
            artHighFail: 0,
            artLowSuccess: 3,
            czFallSuccess: 4,
            czFallFail: 1,
            bigSuccess: 24,
            bigFail: 1
          }
        }
      ];
      downloadTextFile('pachislot-import-template.json', JSON.stringify(template, null, 2), 'application/json');
      showToast('JSON雛形をダウンロードしました');
    });

    document.getElementById('btn-load-sample').addEventListener('click', () => {
      const samples = buildSampleRecords();
      const existingIds = new Set(state.records.map((r) => r.id));
      let added = 0;
      for (const s of samples) {
        if (!existingIds.has(s.id)) {
          state.records.push(s);
          added++;
        }
      }
      saveRecords(state.records);
      renderHistoryUI();
      showToast(added > 0 ? `サンプル${added}件を追加しました` : 'サンプルは既に入っています');
    });

    document.getElementById('btn-clear-all').addEventListener('click', async () => {
      if (state.records.length === 0) {
        showToast('削除する記録がありません');
        return;
      }
      if (!window.confirm('保存されているすべての稼働記録と写真を削除します。よろしいですか？')) {
        return;
      }
      state.records = [];
      saveRecords(state.records);
      await PhotoStore.clearAllPhotos();
      renderHistoryUI();
      showToast('すべての記録を削除しました');
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }

  async function bootstrap() {
    initEvents();
    state.draftPhotos = await PhotoStore.getPhotos(DRAFT_PHOTO_KEY);
    renderDraftUI();
    registerServiceWorker();
  }

  bootstrap();
}());
