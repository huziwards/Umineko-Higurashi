(function (root) {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function createEl(tag, attrs, text) {
    const el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) {
          el.setAttribute(k, String(v));
        }
      }
    }
    if (text !== undefined && text !== null) {
      el.textContent = String(text);
    }
    return el;
  }

  function formatShortDate(dateStr) {
    if (!dateStr) return '';
    const parts = String(dateStr).split('-');
    if (parts.length === 3) {
      return `${Number(parts[1])}/${Number(parts[2])}`;
    }
    return dateStr;
  }

  function clearAndEmpty(container, message) {
    container.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'chart-empty';
    empty.textContent = message;
    container.appendChild(empty);
  }

  function renderGrowthChart(container, series, onSelectPoint) {
    const validPoints = (series || []).filter((s) => s.metrics.pureTechTotal > 0);
    if (validPoints.length === 0) {
      clearAndEmpty(container, '技術介入（①③④）の記録が保存されると成長グラフが表示されます。');
      return;
    }

    container.innerHTML = '';
    const width = 640;
    const height = 270;
    const pad = { top: 22, right: 18, bottom: 34, left: 42 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    // Y軸の下限をデータに応じて調整して変化を見やすくする
    const allValues = [];
    for (const p of validPoints) {
      if (p.sessionPureRate !== null) allValues.push(p.sessionPureRate);
      if (p.cumulativePureRate !== null) allValues.push(p.cumulativePureRate);
      if (p.movingAvgPureRate !== null) allValues.push(p.movingAvgPureRate);
    }
    const minVal = Math.min(...allValues);
    const yMin = minVal >= 75 ? 60 : minVal >= 55 ? 40 : 0;
    const yMax = 100;

    const xFor = (idx) => {
      if (validPoints.length === 1) return pad.left + plotW / 2;
      return pad.left + (idx / (validPoints.length - 1)) * plotW;
    };
    const yFor = (val) => {
      const clamped = Math.max(yMin, Math.min(yMax, val));
      const ratio = (clamped - yMin) / (yMax - yMin);
      return pad.top + plotH - ratio * plotH;
    };

    const svg = createEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'chart-svg',
      role: 'img',
      'aria-label': 'ビタ押し精度の成長推移グラフ'
    });

    // グリッド線 & Y軸ラベル
    const tickCount = 4;
    for (let i = 0; i <= tickCount; i++) {
      const val = yMin + ((yMax - yMin) * i) / tickCount;
      const y = yFor(val);
      svg.appendChild(
        createEl('line', {
          x1: pad.left,
          y1: y,
          x2: width - pad.right,
          y2: y,
          stroke: 'rgba(148, 163, 184, 0.16)',
          'stroke-width': 1
        })
      );
      svg.appendChild(
        createEl(
          'text',
          {
            x: pad.left - 7,
            y: y + 4,
            'text-anchor': 'end',
            fill: '#94a3b8',
            'font-size': 11
          },
          `${Math.round(val)}%`
        )
      );
    }

    // X軸ラベル（最大6個程度に間引く）
    const labelStep = Math.max(1, Math.ceil(validPoints.length / 6));
    for (let i = 0; i < validPoints.length; i++) {
      if (i % labelStep === 0 || i === validPoints.length - 1) {
        svg.appendChild(
          createEl(
            'text',
            {
              x: xFor(i),
              y: height - 10,
              'text-anchor': 'middle',
              fill: '#94a3b8',
              'font-size': 10.5
            },
            validPoints[i].label || formatShortDate(validPoints[i].date)
          )
        );
      }
    }

    function buildPath(getter) {
      let d = '';
      validPoints.forEach((p, i) => {
        const v = getter(p);
        if (v === null || v === undefined) return;
        const cmd = d === '' ? 'M' : 'L';
        d += `${cmd}${xFor(i).toFixed(1)},${yFor(v).toFixed(1)} `;
      });
      return d.trim();
    }

    // 1) 単日・単稼働セッションの折れ線（薄め）
    if (validPoints.length > 1) {
      svg.appendChild(
        createEl('path', {
          d: buildPath((p) => p.sessionPureRate),
          fill: 'none',
          stroke: 'rgba(148, 163, 184, 0.45)',
          'stroke-width': 1.5
        })
      );
      // 2) 直近5稼働移動平均（シアン点線）
      svg.appendChild(
        createEl('path', {
          d: buildPath((p) => p.movingAvgPureRate),
          fill: 'none',
          stroke: '#38bdf8',
          'stroke-width': 2.2,
          'stroke-dasharray': '5 4'
        })
      );
      // 3) 累積成功率（ゴールド太線）
      svg.appendChild(
        createEl('path', {
          d: buildPath((p) => p.cumulativePureRate),
          fill: 'none',
          stroke: '#f59e0b',
          'stroke-width': 3,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        })
      );
    }

    // データポイント & タップ領域
    const hitGroup = createEl('g');
    validPoints.forEach((p, i) => {
      const cx = xFor(i);
      const cySession = yFor(p.sessionPureRate);
      const cyCum = yFor(p.cumulativePureRate);
      const dotColor = p.machine === 'umineko2' ? '#fb7185' : p.machine === 'higurashi2' ? '#38bdf8' : '#a78bfa';

      // 単日点
      svg.appendChild(
        createEl('circle', {
          cx,
          cy: cySession,
          r: 3.5,
          fill: dotColor,
          stroke: '#0f172a',
          'stroke-width': 1.2
        })
      );

      // 累積点
      svg.appendChild(
        createEl('circle', {
          cx,
          cy: cyCum,
          r: 4,
          fill: '#f59e0b',
          stroke: '#0f172a',
          'stroke-width': 1.5
        })
      );

      // タップ用透明サークル
      const hit = createEl('circle', {
        cx,
        cy: cySession,
        r: 18,
        fill: 'transparent',
        class: 'chart-hit-target'
      });
      hit.addEventListener('click', () => {
        if (typeof onSelectPoint === 'function') {
          onSelectPoint(p, i);
        }
      });
      hitGroup.appendChild(hit);
    });

    svg.appendChild(hitGroup);
    container.appendChild(svg);
  }

  function renderCategoryChart(container, summary) {
    if (!summary) {
      clearAndEmpty(container, 'データがありません。');
      return;
    }

    const items = [
      {
        label: '① ART突入（難易度高）',
        sub: '成功で50G / ミス-50枚',
        rate: summary.artHighRate,
        success: summary.counts.artHighSuccess,
        total: summary.artHighTotal,
        color: '#f43f5e'
      },
      {
        label: '④ BIG中ビタ',
        sub: 'ミス-10枚（実力指標）',
        rate: summary.bigRate,
        success: summary.counts.bigSuccess,
        total: summary.bigTotal,
        color: '#f59e0b'
      },
      {
        label: '③ CZ転落',
        sub: '成功で穢れ（参考精度）',
        rate: summary.czFallRate,
        success: summary.counts.czFallSuccess,
        total: summary.czFallTotal,
        color: '#38bdf8'
      },
      {
        label: '②込み ART 50G達成率',
        sub: '(①成功+②抽選) ÷ (①試行+②)',
        rate: summary.art50Rate,
        success: summary.art50Success,
        total: summary.art50Total,
        color: '#10b981'
      }
    ];

    const hasAny = items.some((it) => it.total > 0);
    if (!hasAny) {
      clearAndEmpty(container, 'まだ記録がありません。カウント画面から記録を追加してください。');
      return;
    }

    container.innerHTML = '';
    const list = document.createElement('div');
    list.className = 'category-bars';

    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'category-bar-row';

      const head = document.createElement('div');
      head.className = 'category-bar-head';

      const left = document.createElement('div');
      left.innerHTML = `<span class="category-bar-title">${item.label}</span><span class="category-bar-sub">${item.sub}</span>`;

      const right = document.createElement('div');
      right.className = 'category-bar-val';
      if (item.rate !== null) {
        right.textContent = `${item.rate.toFixed(1)}% (${item.success}/${item.total})`;
      } else {
        right.textContent = '--- (0/0)';
      }

      head.appendChild(left);
      head.appendChild(right);

      const track = document.createElement('div');
      track.className = 'category-bar-track';

      const fill = document.createElement('div');
      fill.className = 'category-bar-fill';
      fill.style.width = `${item.rate !== null ? Math.max(2, item.rate) : 0}%`;
      fill.style.backgroundColor = item.color;

      track.appendChild(fill);
      row.appendChild(head);
      row.appendChild(track);
      list.appendChild(row);
    }

    container.appendChild(list);
  }

  function renderLossChart(container, series, onSelectPoint) {
    const items = series || [];
    if (items.length === 0) {
      clearAndEmpty(container, '稼働記録が保存されると欠損枚数の推移が表示されます。');
      return;
    }

    container.innerHTML = '';
    const width = 640;
    const height = 210;
    const pad = { top: 20, right: 18, bottom: 32, left: 48 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxLoss = Math.max(100, ...items.map((s) => s.metrics.totalLoss));
    const yMax = Math.ceil(maxLoss / 50) * 50;

    const svg = createEl('svg', {
      viewBox: `0 0 ${width} ${height}`,
      class: 'chart-svg',
      role: 'img',
      'aria-label': '稼働ごとの欠損枚数推移グラフ'
    });

    // グリッド
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const val = (yMax * i) / steps;
      const y = pad.top + plotH - (val / yMax) * plotH;
      svg.appendChild(
        createEl('line', {
          x1: pad.left,
          y1: y,
          x2: width - pad.right,
          y2: y,
          stroke: 'rgba(148, 163, 184, 0.16)',
          'stroke-width': 1
        })
      );
      svg.appendChild(
        createEl(
          'text',
          {
            x: pad.left - 7,
            y: y + 4,
            'text-anchor': 'end',
            fill: '#94a3b8',
            'font-size': 11
          },
          `${Math.round(val)}枚`
        )
      );
    }

    const slotW = plotW / items.length;
    const barW = Math.min(28, Math.max(6, slotW * 0.62));
    const labelStep = Math.max(1, Math.ceil(items.length / 6));

    items.forEach((p, i) => {
      const xCenter = pad.left + slotW * i + slotW / 2;
      const x = xCenter - barW / 2;
      const hArt = (p.metrics.lossArtHigh / yMax) * plotH;
      const hBig = (p.metrics.lossBig / yMax) * plotH;

      // 下段: ①ミス(-50枚)
      if (hArt > 0) {
        svg.appendChild(
          createEl('rect', {
            x,
            y: pad.top + plotH - hArt,
            width: barW,
            height: hArt,
            rx: 2,
            fill: '#f43f5e'
          })
        );
      }

      // 上段: ④ミス(-10枚)
      if (hBig > 0) {
        svg.appendChild(
          createEl('rect', {
            x,
            y: pad.top + plotH - hArt - hBig,
            width: barW,
            height: hBig,
            rx: 2,
            fill: '#fb923c'
          })
        );
      }

      // 0枚の場合は小さなグリーンラインを表示（完璧回！）
      if (p.metrics.totalLoss === 0) {
        svg.appendChild(
          createEl('rect', {
            x,
            y: pad.top + plotH - 3,
            width: barW,
            height: 3,
            rx: 1.5,
            fill: '#10b981'
          })
        );
      }

      if (i % labelStep === 0 || i === items.length - 1) {
        svg.appendChild(
          createEl(
            'text',
            {
              x: xCenter,
              y: height - 10,
              'text-anchor': 'middle',
              fill: '#94a3b8',
              'font-size': 10.5
            },
            p.label || formatShortDate(p.date)
          )
        );
      }

      const hit = createEl('rect', {
        x: pad.left + slotW * i,
        y: pad.top,
        width: slotW,
        height: plotH,
        fill: 'transparent',
        class: 'chart-hit-target'
      });
      hit.addEventListener('click', () => {
        if (typeof onSelectPoint === 'function') {
          onSelectPoint(p, i);
        }
      });
      svg.appendChild(hit);
    });

    container.appendChild(svg);
  }

  root.TechCharts = {
    renderGrowthChart,
    renderCategoryChart,
    renderLossChart
  };
}(typeof self !== 'undefined' ? self : this));
