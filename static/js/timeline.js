/* timeline.js - horizontal time-block timeline used by the Schedule Optimizer,
   project details and the Algorithm Analysis trace.
   Works with date-times (ISO strings) or plain numbers. */
const Timeline = (() => {
  const { esc } = TF;

  const LEGENDS = {
    optimizer: [['linear-gradient(90deg,#22c55e,#16a34a)', 'Selected (optimized schedule)'],
      ['repeating-linear-gradient(135deg,#f87171,#f87171 4px,#ef4444 4px,#ef4444 8px)', 'Rejected: overlaps a selected task'],
      ['repeating-linear-gradient(135deg,#cbd5e1,#cbd5e1 4px,#b6c2d3 4px,#b6c2d3 8px)', 'Excluded: misses deadline (hard mode)']],
    trace: [['#f59e0b', 'Examining now'], ['#16a34a', 'Selected'], ['#ef4444', 'Rejected'], ['#cbd5e1', 'Not examined yet']],
  };

  function legend(el, kind) {
    el.innerHTML = (LEGENDS[kind] || []).map(([bg, t]) => `<span><i style="background:${bg}"></i>${esc(t)}</span>`).join('');
  }

  const isNum = (v) => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v));
  const toVal = (v) => (isNum(v) ? Number(v) : TF.toDate(v).getTime());

  function ticksFor(min, max, numeric) {
    const out = [];
    if (numeric) {
      const span = max - min;
      const step = [1, 2, 5, 10, 20, 50, 100].find((s) => span / s <= 14) || Math.ceil(span / 14);
      for (let t = Math.ceil(min / step) * step; t <= max; t += step) out.push({ t, label: String(t) });
      return out;
    }
    const spanH = (max - min) / 36e5;
    const stepH = [1, 2, 3, 4, 6, 12, 24, 48, 72, 168].find((s) => spanH / s <= 12) || 168;
    const start = new Date(min);
    start.setMinutes(0, 0, 0);
    if (stepH >= 24) start.setHours(0);
    else start.setHours(Math.floor(start.getHours() / stepH) * stepH);
    let prevDay = null;
    for (let d = start; d.getTime() <= max; d = new Date(d.getTime() + stepH * 36e5)) {
      if (d.getTime() < min) continue;
      const dayKey = d.toDateString();
      const isNewDay = dayKey !== prevDay;
      prevDay = dayKey;
      const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      const day = d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
      out.push({ t: d.getTime(), label: stepH >= 24 ? day : isNewDay ? `${day}<br>${time}` : time, day: isNewDay && stepH < 24 });
    }
    return out;
  }

  /**
   * items: [{id, label, start, finish, state, title}]
   * opts:  { marker: {at, label} }
   */
  function render(el, items, opts = {}) {
    if (!items.length) { el.innerHTML = TF.empty('Nothing to show', 'There are no tasks for this timeline.', 'calendar'); return; }
    const numeric = isNum(items[0].start);
    let min = Math.min(...items.map((i) => toVal(i.start)));
    let max = Math.max(...items.map((i) => toVal(i.finish)));
    if (!numeric) { const pad = (max - min) * 0.02; min -= pad; max += pad; }
    const span = Math.max(1, max - min);
    const pct = (v) => ((toVal(v) - min) / span) * 100;
    const ticks = ticksFor(min, max, numeric);

    const axis = ticks.map((k) => `<span class="tl-tick${k.day ? ' day' : ''}" style="left:${((k.t - min) / span) * 100}%">${k.label}</span>`).join('');
    const grid = ticks.map((k) => `<i class="${k.day ? 'day' : ''}" style="left:${((k.t - min) / span) * 100}%"></i>`).join('');
    const rows = items.map((i) => {
      const left = pct(i.start);
      const width = Math.max(0.6, pct(i.finish) - left);
      return `<div class="tl-row"><span class="tl-label" title="${esc(i.label)}">${esc(i.label)}</span>
        <div class="tl-track"><div class="tl-block s-${i.state || 'plain'}" style="left:${left}%;width:${width}%" title="${esc(i.title || i.label)}">${esc(i.text ?? '')}</div></div></div>`;
    }).join('');
    let marker = '';
    if (opts.marker && opts.marker.at !== null && opts.marker.at !== undefined) {
      const p = pct(opts.marker.at) / 100;
      marker = `<div class="tl-marker" style="left:calc(var(--label) + (100% - var(--label)) * ${p})"><span>${esc(opts.marker.label || '')}</span></div>`;
    }
    el.innerHTML = `<div class="tl-axis">${axis}</div><div class="tl-rows"><div class="tl-grid">${grid}</div>${rows}${marker}</div>`;
  }

  return { render, legend };
})();
