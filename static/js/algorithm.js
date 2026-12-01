/* algorithm.js - interactive step-by-step trace of the greedy algorithm.
   Decisions come from POST /api/algorithm/trace (Python); this file only animates them. */
(() => {
  const { $, icon, esc, api } = TF;
  const TEXTBOOK = [[1, 4], [3, 5], [0, 6], [5, 7], [3, 9], [5, 9], [6, 10], [8, 11], [8, 12], [2, 14], [12, 16]];
  let data = null;
  let step = 0;
  let timer = null;
  let isDate = false;

  const show = (v) => (isDate ? TF.fmtDateTime(v) : String(v));

  async function loadMembers() {
    try {
      const members = await api('GET', '/api/members');
      $('#traceSource').insertAdjacentHTML('beforeend', members.map((m) => `<option value="member-${m.id}">${esc(m.name)}'s open tasks</option>`).join(''));
    } catch (e) { /* optional */ }
  }

  async function activities() {
    const src = $('#traceSource').value;
    if (src === 'textbook') return TEXTBOOK.map(([s, f], i) => ({ id: `A${i + 1}`, start: s, finish: f }));
    if (src === 'custom') {
      const parts = $('#traceCustom').value.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
      if (!parts.length) throw new Error('Enter activities like 1-4, 3-5, 5-7');
      return parts.map((p, i) => {
        const m = p.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/);
        if (!m) throw new Error(`Could not read "${p}". Use start-finish, for example 3-5.`);
        return { id: `A${i + 1}`, start: Number(m[1]), finish: Number(m[2]) };
      });
    }
    const id = src.split('-')[1];
    const tasks = await api('GET', `/api/optimizer/tasks?project_id=all&member_id=${id}`);
    if (!tasks.length) throw new Error('This team member has no open tasks.');
    return tasks.map((t) => ({ id: `T${t.id}`, label: t.name, start: t.start_time, finish: t.finish_time }));
  }

  async function run() {
    stop();
    try {
      const acts = await activities();
      isDate = typeof acts[0].start === 'string';
      data = await api('POST', '/api/algorithm/trace', { activities: acts });
      step = 0;
      $('#traceArea').hidden = false;
      Timeline.legend($('#traceLegend'), 'trace');
      render();
    } catch (err) {
      TF.toast('Could not run the trace', err.message, 'error', 5000);
    }
  }

  function render() {
    const n = data.steps.length;
    const decided = new Map(data.steps.slice(0, step).map((s) => [s.id, s.decision]));
    const current = step > 0 ? data.steps[step - 1] : null;
    const byId = new Map(data.sorted.map((a) => [a.id, a]));
    const name = (id) => byId.get(id).label || id;

    if (!current) {
      $('#narration').innerHTML = `<div class="n-step">Step 0 of ${n}</div>
        <div class="n-title">${icon('sort')} Sort ${n} activities by finish time</div>
        <p>Sorting costs O(n log n). Press <b>Next step</b> or <b>Auto play</b> to watch the algorithm check each activity in order.</p>`;
    } else {
      const a = byId.get(current.id);
      const ok = current.decision === 'selected';
      const cond = current.last_finish_before === null || current.last_finish_before === undefined
        ? 'first activity in sorted order → select'
        : `start ≥ lastFinish → ${show(a.start)} ≥ ${show(current.last_finish_before)} ${ok ? '✓' : '✗'}`;
      $('#narration').innerHTML = `<div class="n-step">Step ${step} of ${n}</div>
        <div class="n-title">${esc(name(current.id))} <span class="badge ${ok ? 'b-completed' : 'b-overdue'}">${ok ? 'Selected' : 'Rejected'}</span></div>
        <p>${esc(current.reason)}</p><span class="cond">${esc(cond)}</span>
        ${step === n ? `<p style="margin-top:10px"><b>Done:</b> ${data.count} of ${n} activities selected: ${esc(data.selected_ids.map(name).join(', '))}.</p>` : ''}`;
    }

    $('#tCounter').textContent = `${step} / ${n}`;
    $('#tProgress').style.width = `${(step / n) * 100}%`;
    $('#tPrev').disabled = step === 0;
    $('#tNext').disabled = step === n;
    $('#tPlay').innerHTML = timer ? `${icon('pause', 'ico-sm')}Pause` : `${icon('play', 'ico-sm')}${step === n ? 'Replay' : 'Auto play'}`;

    Timeline.render($('#traceTimeline'), data.sorted.map((a) => ({
      id: a.id, label: a.label || a.id, start: a.start, finish: a.finish,
      state: current && a.id === current.id ? 'current' : decided.get(a.id) || 'pending',
      text: isDate ? '' : `${a.start}–${a.finish}`,
      title: `${a.label || a.id}: ${show(a.start)} → ${show(a.finish)}`,
    })), { marker: current ? { at: current.last_finish_after, label: `lastFinish = ${show(current.last_finish_after)}` } : null });

    $('#traceTable tbody').innerHTML = data.sorted.map((a, i) => {
      const d = decided.get(a.id);
      const cls = current && a.id === current.id ? `cur ${d === 'selected' ? 'sel' : 'rej'}` : d === 'selected' ? 'sel' : d === 'rejected' ? 'rej' : 'pend';
      return `<tr class="${cls}"><td>${i + 1}</td><td><b>${esc(a.label || a.id)}</b></td><td class="nowrap small">${esc(show(a.start))}</td>
        <td class="nowrap small">${esc(show(a.finish))}</td><td>${d === 'selected' ? '✓ Selected' : d === 'rejected' ? '✗ Rejected' : '…'}</td></tr>`;
    }).join('');
  }

  function go(to) {
    if (!data) return;
    step = Math.max(0, Math.min(data.steps.length, to));
    render();
  }
  function stop() { clearTimeout(timer); timer = null; }
  function play() {
    if (timer) { stop(); render(); return; }
    if (step === data.steps.length) step = 0;
    const tick = () => {
      if (step >= data.steps.length) { stop(); render(); return; }
      step += 1;
      timer = setTimeout(tick, 1100);
      render();
    };
    timer = setTimeout(tick, 150);
    render();
  }

  const KEYWORDS = new Set(['def', 'return', 'for', 'in', 'if', 'elif', 'else', 'not', 'and', 'or', 'import', 'from', 'as', 'None', 'True', 'False', 'is', 'lambda']);
  function highlight(src) {
    const re = /("""[\s\S]*?"""|f?"[^"\n]*"|f?'[^'\n]*'|#[^\n]*|\b[A-Za-z_][A-Za-z0-9_]*(?=\()|\b[A-Za-z_]+\b)/g;
    let out = ''; let last = 0; let m;
    while ((m = re.exec(src))) {
      out += esc(src.slice(last, m.index));
      const t = m[0];
      let cls = '';
      if (t.startsWith('#') || t.startsWith('"""')) cls = 'c';
      else if (/^f?["']/.test(t)) cls = 's';
      else if (KEYWORDS.has(t)) cls = 'k';
      else if (src[m.index + t.length] === '(') cls = 'f';
      out += cls ? `<span class="${cls}">${esc(t)}</span>` : esc(t);
      last = m.index + t.length;
    }
    return out + esc(src.slice(last));
  }

  $('#sourceCard').addEventListener('toggle', async (e) => {
    if (!e.target.open || $('#sourceCode').dataset.loaded) return;
    try {
      const { source } = await api('GET', '/api/algorithm/source');
      $('#sourceCode').innerHTML = highlight(source);
      $('#sourceCode').dataset.loaded = '1';
    } catch (err) { $('#sourceCode').textContent = `Could not load the source: ${err.message}`; }
  });
  $('#traceSource').addEventListener('change', () => { $('#traceCustom').hidden = $('#traceSource').value !== 'custom'; });
  $('#traceRun').addEventListener('click', run);
  $('#tNext').addEventListener('click', () => { stop(); go(step + 1); });
  $('#tPrev').addEventListener('click', () => { stop(); go(step - 1); });
  $('#tReset').addEventListener('click', () => { stop(); go(0); });
  $('#tPlay').addEventListener('click', play);

  TF.onLeave(stop);   // stop auto-play when navigating away
  loadMembers();
  run();
})();
