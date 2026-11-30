/* optimizer.js - Schedule Optimizer page.
   The selection itself is done by the Python backend (POST /api/optimize ->
   algorithm/activity_selection.py). This file only collects the inputs and
   draws the results. */
(() => {
  const { $, $$, icon, esc, api, empty } = TF;
  const params = new URLSearchParams(location.search);
  let mode = params.get('mode') === 'hard' ? 'hard' : 'flexible';
  let lastRun = null;
  let firstLoad = true;

  const MODE_NOTES = {
    flexible: 'Flexible mode: every eligible task goes to the algorithm. Tasks whose time slot ends after their deadline are flagged with a warning but are not excluded.',
    hard: 'Hard deadline mode: tasks that cannot finish before their deadline are excluded first, and the greedy algorithm runs on the remaining tasks.',
  };

  function setMode(m) {
    mode = m;
    $$('[data-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === m);
      b.setAttribute('aria-pressed', String(b.dataset.mode === m));
    });
    $('#modeNote span').textContent = MODE_NOTES[m];
  }

  const selection = () => ({
    project_id: $('#optProject').value,
    member_id: $('#optMember').value,
    include_completed: $('#optCompleted').checked,
  });

  async function loadSelectors() {
    const [projects, members] = await Promise.all([api('GET', '/api/projects'), api('GET', '/api/members')]);
    const prevP = $('#optProject').value;
    const prevM = $('#optMember').value;
    $('#optProject').innerHTML = `<option value="all">All projects</option>${TF.options(projects.map((p) => [p.id, p.name]))}`;
    $('#optMember').innerHTML = `<option value="all">All team members (optimized separately)</option>${TF.options(members.map((m) => [m.id, `${m.name}${m.role ? ` · ${m.role}` : ''}`]))}`;

    if (firstLoad) {
      const wantP = params.get('project_id') || (projects[0] && projects[0].id) || 'all';
      $('#optProject').value = [...$('#optProject').options].some((o) => o.value === String(wantP)) ? String(wantP) : 'all';
      if (params.get('member_id')) $('#optMember').value = params.get('member_id');
      else await pickBusiestMember();
    } else {
      $('#optProject').value = [...$('#optProject').options].some((o) => o.value === prevP) ? prevP : 'all';
      $('#optMember').value = [...$('#optMember').options].some((o) => o.value === prevM) ? prevM : 'all';
    }
  }

  /** Default to the team member with the most open tasks in the chosen project. */
  async function pickBusiestMember() {
    const tasks = await api('GET', `/api/optimizer/tasks?project_id=${$('#optProject').value}&member_id=all`);
    const counts = {};
    tasks.forEach((t) => { counts[t.member_id] = (counts[t.member_id] || 0) + 1; });
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    $('#optMember').value = best ? best[0] : 'all';
  }

  async function loadEligible() {
    const s = selection();
    const box = $('#eligible');
    try {
      const tasks = await api('GET', `/api/optimizer/tasks?project_id=${s.project_id}&member_id=${s.member_id}&include_completed=${s.include_completed ? 1 : 0}`);
      $('#eligibleCount').textContent = tasks.length;
      $('#runBtn').disabled = tasks.length === 0;
      if (!tasks.length) {
        box.innerHTML = empty('No eligible tasks', 'This team member has no tasks in the selected project. Choose another person or project, or add tasks first.', 'list');
        return;
      }
      const showMember = s.member_id === 'all';
      box.innerHTML = `<div class="table-wrap"><table class="table eligible-table"><thead><tr>
        <th>Task</th>${showMember ? '<th>Team member</th>' : ''}${s.project_id === 'all' ? '<th>Project</th>' : ''}<th>Start</th><th>Finish</th><th>Deadline</th><th>Priority</th><th>Status</th></tr></thead><tbody>
        ${tasks.map((t) => `<tr>
          <td class="task-name">${esc(t.name)}</td>
          ${showMember ? `<td>${TF.person(t.member_name, t.member_color)}</td>` : ''}
          ${s.project_id === 'all' ? `<td class="small">${esc(t.project_name)}</td>` : ''}
          <td class="nowrap">${esc(TF.fmtDateTime(t.start_time))}</td>
          <td class="nowrap">${esc(TF.fmtDateTime(t.finish_time))}</td>
          <td class="nowrap">${esc(TF.fmtDateTime(t.deadline))}${t.misses_deadline ? ` <span class="badge b-today" title="The time slot ends after the deadline">${icon('alert', 'ico-sm')}late</span>` : ''}</td>
          <td>${TF.priorityBadge(t.priority)}</td><td>${TF.statusBadge(t.status)}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="small muted" style="margin:10px 0 0">${icon('info', 'ico-sm')} Priority is shown for information only. The greedy algorithm orders tasks strictly by finish time.</p>`;
    } catch (err) {
      box.innerHTML = empty('Could not load tasks', err.message, 'alert');
    }
  }

  async function run() {
    const btn = $('#runBtn');
    btn.disabled = true;
    $('#runBtn span').textContent = 'Running…';
    try {
      const s = selection();
      const data = await api('POST', '/api/optimize', { ...s, mode });
      lastRun = data;
      renderResults(data);
      $('#staleNote').hidden = true;
      history.replaceState(null, '', `/optimizer?project_id=${s.project_id}&member_id=${s.member_id}&mode=${mode}`);
      TF.toast('Optimization complete', `${data.totals.selected} of ${data.totals.submitted} tasks selected (${data.totals.efficiency}% efficiency).`, 'success');
      loadHistory();
      $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      TF.toast('Optimization failed', err.message, 'error');
    } finally {
      btn.disabled = false;
      $('#runBtn span').textContent = lastRun ? 'Run optimization again' : 'Run optimization';
    }
  }

  function summaryCards(t, data) {
    const cards = [
      ['list', 'sky', 'Total submitted tasks', t.submitted, data.member_id === 'all' ? `${data.results.length} team members, each optimized separately` : 'Eligible tasks sent to the algorithm'],
      ['check-circle', 'green', 'Selected tasks', t.selected, 'Maximum set with no overlaps'],
      ['x-circle', 'red', 'Rejected tasks', t.rejected, mode === 'hard' ? 'Overlapping or missing their deadline' : 'Overlap a selected task'],
      ['target', 'violet', 'Schedule efficiency', `${t.efficiency}%`, 'Selected ÷ submitted'],
    ];
    return cards.map(([ico, color, label, value, sub]) => `<div class="stat"><span class="stat-ico ${color}">${icon(ico)}</span>
      <div><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(sub)}</small></div></div>`).join('');
  }

  function chip(t, kind, n) {
    const reason = kind === 'selected' ? t.reason : t.reason;
    return `<div class="task-chip ${kind}">
      <span class="num">${kind === 'selected' ? n : kind === 'infeasible' ? icon('clock', 'ico-sm') : icon('x', 'ico-sm')}</span>
      <div class="grow">
        <div class="title">${esc(t.name)} ${TF.priorityBadge(t.priority)}</div>
        <div class="time">${esc(TF.fmtRange(t.start_time, t.finish_time))}${t.project_name ? ` · ${esc(t.project_name)}` : ''}</div>
        <div class="why">${esc(reason)}</div>
      </div></div>`;
  }

  function memberCard(r, index) {
    const m = r.member;
    const selectedIds = new Set(r.selected.map((t) => t.id));
    const stateOf = new Map(r.rejected.map((t) => [t.id, t.reason_type === 'deadline' ? 'infeasible' : 'rejected']));
    const all = [...r.selected, ...r.rejected].sort((a, b) => a.start_time.localeCompare(b.start_time) || a.finish_time.localeCompare(b.finish_time));
    const tlId = `tl-${index}`;

    const html = `<div class="card member-result">
      <div class="member-head">
        ${TF.avatar(m.name, m.color, 'avatar-lg')}
        <div class="grow"><h2>${esc(m.name)}</h2><span class="small muted">${esc(m.role || 'Team member')} · optimized as one person's timeline</span></div>
        <div class="metrics">
          <span class="metric-pill">Submitted<b>${r.submitted}</b></span>
          <span class="metric-pill green">Selected<b>${r.selected_count}</b></span>
          <span class="metric-pill red">Rejected<b>${r.rejected_count}</b></span>
          <span class="metric-pill">Efficiency<b>${r.efficiency}%</b></span>
          <span class="metric-pill" title="Busy time ÷ time between the first and last selected task">Utilization<b>${r.utilization}%</b></span>
        </div>
      </div>
      ${r.submitted === 0 ? empty('No tasks to optimize', `${m.name} has no eligible tasks for this selection.`, 'list') : `
      <div class="legend" id="${tlId}-legend"></div>
      <div class="timeline-scroll"><div class="timeline" id="${tlId}"></div></div>
      <div class="result-cols">
        <div><div class="col-title green">${icon('check-circle')}Selected tasks (${r.selected_count}), in schedule order</div>
          ${r.selected.map((t, i) => chip(t, 'selected', i + 1)).join('') || '<p class="muted small">None</p>'}</div>
        <div><div class="col-title red">${icon('x-circle')}Rejected tasks (${r.rejected_count}) and reasons</div>
          ${r.rejected.map((t) => chip(t, t.reason_type === 'deadline' ? 'infeasible' : 'rejected')).join('') || '<p class="muted small">None. Every task fits without overlaps!</p>'}</div>
      </div>
      ${r.warnings.length ? `<div class="warn-box"><b>${icon('alert', 'ico-sm')} Deadline warnings (flexible mode)</b>
        <ul>${r.warnings.map((w) => `<li>${esc(w.message)}</li>`).join('')}</ul>
        <span class="small">Switch to <b>Hard deadline</b> mode to exclude these tasks before optimizing.</span></div>` : ''}
      <details class="trace"><summary>Show the step-by-step algorithm trace (${r.trace.length} steps, sorted by finish time)</summary>
        <ol>${r.trace.map((s) => `<li class="${s.decision === 'selected' ? 'sel' : 'rej'}"><b>${s.decision === 'selected' ? '✓' : '✗'}</b> ${esc(s.reason)}</li>`).join('')}</ol>
        ${mode === 'hard' && r.rejected.some((t) => t.reason_type === 'deadline') ? '<p class="small muted" style="margin:8px 0 0">Tasks excluded for missing their deadline were filtered out before the algorithm ran, so they do not appear in the trace.</p>' : ''}
      </details>`}
    </div>`;

    return {
      html,
      draw() {
        if (!r.submitted) return;
        Timeline.legend($(`#${tlId}-legend`), 'optimizer');
        Timeline.render($(`#${tlId}`), all.map((t) => ({
          id: t.id, label: t.name, start: t.start_time, finish: t.finish_time,
          state: selectedIds.has(t.id) ? 'selected' : stateOf.get(t.id),
          text: selectedIds.has(t.id) ? `#${r.selected.find((x) => x.id === t.id).order}` : '',
          title: `${t.name}: ${TF.fmtRange(t.start_time, t.finish_time)} (${selectedIds.has(t.id) ? 'selected' : 'rejected'})`,
        })));
      },
    };
  }

  function renderResults(data) {
    $('#results').hidden = false;
    $('#summary').innerHTML = summaryCards(data.totals, data);
    const cards = data.results.map(memberCard);
    $('#memberResults').innerHTML = cards.map((c) => c.html).join('') + (data.unassigned_excluded
      ? `<p class="small muted" style="margin-top:12px">${icon('info', 'ico-sm')} ${data.unassigned_excluded} unassigned task(s) were not optimized. Assign them to a team member first.</p>` : '');
    cards.forEach((c) => c.draw());
  }

  async function loadHistory() {
    try {
      const runs = await api('GET', '/api/optimizer/history');
      $('#history').innerHTML = runs.length ? `<div class="table-wrap"><table class="table"><thead><tr>
        <th>When</th><th>Team member</th><th>Project</th><th>Mode</th><th>Submitted</th><th>Selected</th><th>Rejected</th><th>Efficiency</th></tr></thead><tbody>
        ${runs.map((r) => `<tr><td class="nowrap small">${esc(TF.fmtDateTime(r.created_at))}</td><td>${esc(r.member_name || '—')}</td>
          <td class="small">${esc(r.project_name || 'All projects')}</td><td><span class="badge plain ${r.mode === 'hard' ? 'b-high' : 'b-upcoming'}">${esc(r.mode)}</span></td>
          <td>${r.submitted}</td><td style="color:var(--success);font-weight:600">${r.selected}</td><td style="color:var(--danger);font-weight:600">${r.rejected}</td><td><b>${r.efficiency}%</b></td></tr>`).join('')}
        </tbody></table></div>` : empty('No runs yet', 'Your optimization history will appear here.', 'activity');
    } catch (e) { $('#history').innerHTML = ''; }
  }

  // Events
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => { setMode(b.dataset.mode); if (lastRun) $('#staleNote').hidden = false; }));
  $('#optProject').addEventListener('change', async () => { await loadEligible(); if (lastRun) $('#staleNote').hidden = false; });
  $('#optMember').addEventListener('change', () => { loadEligible(); if (lastRun) $('#staleNote').hidden = false; });
  $('#optCompleted').addEventListener('change', () => { loadEligible(); if (lastRun) $('#staleNote').hidden = false; });
  $('#runBtn').addEventListener('click', run);
  $('#rerunBtn').addEventListener('click', run);
  document.addEventListener('tf:changed', async () => {
    await loadSelectors();
    await loadEligible();
    if (lastRun) $('#staleNote').hidden = false;
  });

  (async () => {
    setMode(mode);
    try {
      await loadSelectors();
    } catch (err) {
      TF.toast('Could not load projects', err.message, 'error');
    }
    firstLoad = false;
    await loadEligible();
    loadHistory();
  })();
})();
