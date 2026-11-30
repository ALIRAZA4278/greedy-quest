/* calendar.js - monthly / weekly deadline calendar and deadline lists. */
(() => {
  const { $, $$, icon, esc, api, empty } = TF;
  let view = 'month';
  let cursor = new Date();           // any day inside the visible month / week
  let tasks = [];
  const byId = new Map();

  const dayKey = (d) => TF.isoLocal(d);
  const startOfWeek = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

  function range() {
    if (view === 'week') {
      const s = startOfWeek(cursor);
      return [s, addDays(s, 6)];
    }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const s = startOfWeek(first);
    return [s, addDays(s, 41)];
  }

  const event = (t, withTime = false) => `<button type="button" class="cal-event e-${t.deadline_state}" data-task="${t.id}" title="${esc(t.name)} · ${esc(t.project_name)} · due ${esc(TF.fmtTime(t.deadline))}">
      ${withTime ? `${esc(TF.fmtTime(t.deadline))} · ` : ''}${esc(t.name)}${withTime ? `<small>${esc(t.project_name)} · ${esc(t.member_name || 'Unassigned')}</small>` : ''}</button>`;

  function renderMonth() {
    const [s] = range();
    const grouped = {};
    tasks.forEach((t) => { (grouped[t.deadline.slice(0, 10)] ||= []).push(t); });
    const today = dayKey(new Date());
    const month = cursor.getMonth();
    const dows = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="cal-dow">${d}</div>`).join('');
    let cells = '';
    for (let i = 0; i < 42; i += 1) {
      const d = addDays(s, i);
      const key = dayKey(d);
      const list = grouped[key] || [];
      cells += `<div class="cal-cell${d.getMonth() !== month ? ' other' : ''}${key === today ? ' today' : ''}">
        <div class="cal-day"><b>${d.getDate()}</b>${list.length ? `<span class="muted">${list.length}</span>` : ''}</div>
        ${list.slice(0, 3).map((t) => event(t)).join('')}
        ${list.length > 3 ? `<button type="button" class="cal-more" data-day="${key}">+${list.length - 3} more</button>` : ''}</div>`;
    }
    $('#calendar').innerHTML = `<div class="cal-grid">${dows}${cells}</div>`;
    $('#calTitle').textContent = cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  function renderWeek() {
    const [s, e] = range();
    const today = dayKey(new Date());
    let cols = '';
    for (let i = 0; i < 7; i += 1) {
      const d = addDays(s, i);
      const key = dayKey(d);
      const list = tasks.filter((t) => t.deadline.slice(0, 10) === key);
      cols += `<div class="week-col${key === today ? ' today' : ''}"><h3>${d.toLocaleDateString(undefined, { weekday: 'short' })}<b>${d.getDate()}</b></h3>
        ${list.length ? list.map((t) => event(t, true)).join('') : '<span class="small muted">No deadlines</span>'}</div>`;
    }
    $('#calendar').innerHTML = `<div class="week-grid">${cols}</div>`;
    $('#calTitle').textContent = `${s.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${e.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  }

  function bindEvents() {
    $$('[data-task]').forEach((b) => b.addEventListener('click', () => TF.openTaskDetail(byId.get(Number(b.dataset.task)))));
    $$('[data-day]').forEach((b) => b.addEventListener('click', () => {
      cursor = new Date(`${b.dataset.day}T12:00`);
      setView('week');
    }));
  }

  function renderLists(summary) {
    const row = (t) => `<div class="list-item">${TF.avatar(t.member_name || '?', t.member_color)}
      <div class="grow"><button type="button" class="title" data-task="${t.id}" style="all:unset;cursor:pointer;font-weight:600;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.name)}</button>
      <span class="sub">${esc(t.project_name)} · ${esc(TF.fmtDateTime(t.deadline))}</span></div>
      <span class="small ${t.deadline_state === 'overdue' ? 'neg' : 'muted'} nowrap">${t.status === 'Completed' ? icon('check', 'ico-sm') : esc(TF.relDays(t.deadline))}</span></div>`;
    $('#listToday').innerHTML = summary.today.length ? summary.today.map(row).join('') : empty('Nothing due today', '', 'check-circle');
    $('#listOverdue').innerHTML = summary.overdue.length ? summary.overdue.map(row).join('') : empty('No overdue tasks', '', 'check-circle');
    $('#listUpcoming').innerHTML = summary.upcoming.length ? summary.upcoming.slice(0, 8).map(row).join('') : empty('No upcoming deadlines', '', 'calendar');
    $('#listCompleted').innerHTML = summary.completed.length ? summary.completed.map(row).join('') : empty('No completed tasks yet', '', 'check-circle');
    $('#deadlineStats').innerHTML = [
      ['clock', 'amber', 'Due today', summary.today.length],
      ['alert', 'red', 'Overdue', summary.overdue.length],
      ['calendar', '', 'Upcoming (7 days)', summary.upcoming.length],
      ['check-circle', 'green', 'Completed (recent)', summary.completed.length],
    ].map(([ico, c, l, v]) => `<div class="stat"><span class="stat-ico ${c}">${icon(ico)}</span><div><span>${l}</span><b>${v}</b></div></div>`).join('');
  }

  async function load() {
    const [s, e] = range();
    try {
      const data = await api('GET', `/api/calendar?start=${dayKey(s)}&end=${dayKey(e)}`);
      tasks = data.tasks;
      byId.clear();
      [...data.tasks, ...Object.values(data.summary).flat()].forEach((t) => byId.set(t.id, t));
      if (view === 'month') renderMonth(); else renderWeek();
      renderLists(data.summary);
      bindEvents();
    } catch (err) {
      $('#calendar').innerHTML = empty('Could not load the calendar', err.message, 'alert');
    }
  }

  function setView(v) {
    view = v;
    $$('[data-cal]').forEach((b) => b.classList.toggle('active', b.dataset.cal === v));
    load();
  }

  function move(dir) {
    if (view === 'week') cursor = addDays(cursor, 7 * dir);
    else cursor = new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1);
    load();
  }

  $('#calPrev').addEventListener('click', () => move(-1));
  $('#calNext').addEventListener('click', () => move(1));
  $('#calToday').addEventListener('click', () => { cursor = new Date(); load(); });
  $$('[data-cal]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.cal)));
  document.addEventListener('tf:changed', () => { TF.closeModal(); load(); });
  load();
})();
