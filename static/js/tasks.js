/* tasks.js - task table with server-side search, filters and sorting. */
(() => {
  const { $, $$, icon, esc, api, empty } = TF;
  const form = $('#taskFilters');
  let tasks = [];
  let order = 'asc';
  let timer = null;

  // Pre-fill filters from the URL (e.g. /tasks?status=overdue from the dashboard)
  const params = new URLSearchParams(location.search);

  async function loadFilters() {
    try {
      const [projects, members] = await Promise.all([api('GET', '/api/projects'), api('GET', '/api/members')]);
      form.project_id.innerHTML = TF.options(projects.map((p) => [p.id, p.name]), params.get('project_id'), 'All projects');
      form.member_id.innerHTML = TF.options([...members.map((m) => [m.id, m.name]), ['unassigned', 'Unassigned']], params.get('member_id'), 'All members');
    } catch (e) { /* filters stay at defaults */ }
    ['search', 'priority', 'status', 'sort'].forEach((k) => { if (params.get(k)) form[k].value = params.get(k); });
    if (params.get('order') === 'desc') setOrder('desc');
  }

  function setOrder(o) {
    order = o;
    $('#orderBtn span').textContent = o === 'asc' ? 'Asc' : 'Desc';
  }

  function query() {
    const q = new URLSearchParams();
    new FormData(form).forEach((v, k) => { if (v) q.set(k, v); });
    q.set('order', order);
    return q;
  }

  function render() {
    const box = $('#taskTable');
    const filtered = [...new FormData(form).entries()].some(([k, v]) => v && k !== 'sort');
    $('#taskCount').textContent = `${tasks.length} task${tasks.length === 1 ? '' : 's'}${filtered ? ' match your filters' : ''}`;
    if (!tasks.length) {
      box.innerHTML = filtered ? empty('No matching tasks', 'Try changing or clearing the filters.', 'search')
        : `${empty('No tasks yet', 'Add your first task to get started.', 'list')}<div style="text-align:center"><button class="btn btn-primary" type="button" id="emptyAdd">${icon('plus', 'ico-sm')}Add task</button></div>`;
      const btn = $('#emptyAdd');
      if (btn) btn.addEventListener('click', () => TF.openTaskForm());
      return;
    }
    box.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr>
      <th>Task</th><th>Project</th><th>Assigned to</th><th>Time slot</th><th>Deadline</th><th>Priority</th><th>Status</th><th></th>
      </tr></thead><tbody>${tasks.map((t) => `<tr>
        <td><span class="task-name">${esc(t.name)}</span><div class="task-sub">${esc(t.description || '').slice(0, 60)}${(t.description || '').length > 60 ? '…' : ''}</div></td>
        <td><a href="/projects/${t.project_id}" class="small">${esc(t.project_name)}</a></td>
        <td>${TF.person(t.member_name, t.member_color)}</td>
        <td class="nowrap small">${esc(TF.fmtRange(t.start_time, t.finish_time))}<div class="task-sub">${esc(TF.fmtDuration(t.duration_minutes))}</div></td>
        <td class="nowrap small ${t.deadline_state === 'overdue' ? 'overdue-cell' : ''}">${esc(TF.fmtDateTime(t.deadline))}<div class="task-sub">${t.status === 'Completed' ? 'Completed' : esc(TF.relDays(t.deadline))}</div></td>
        <td>${TF.priorityBadge(t.priority)}</td>
        <td><select class="input" style="padding:5px 8px;font-size:.8rem;width:auto" data-status="${t.id}" aria-label="Status of ${esc(t.name)}">
          ${TF.options([['Pending', 'Pending'], ['In Progress', 'In Progress'], ['Completed', 'Completed']], t.status)}</select></td>
        <td><div class="row-actions">
          <button class="icon-btn" type="button" data-view="${t.id}" aria-label="View ${esc(t.name)}">${icon('eye', 'ico-sm')}</button>
          <button class="icon-btn" type="button" data-edit="${t.id}" aria-label="Edit ${esc(t.name)}">${icon('edit', 'ico-sm')}</button>
          <button class="icon-btn danger" type="button" data-delete="${t.id}" aria-label="Delete ${esc(t.name)}">${icon('trash', 'ico-sm')}</button>
        </div></td></tr>`).join('')}</tbody></table></div>`;
    const find = (id) => tasks.find((t) => String(t.id) === id);
    $$('[data-view]', box).forEach((b) => b.addEventListener('click', () => TF.openTaskDetail(find(b.dataset.view))));
    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => TF.openTaskForm(find(b.dataset.edit))));
    $$('[data-delete]', box).forEach((b) => b.addEventListener('click', () => TF.deleteTask(find(b.dataset.delete))));
    $$('[data-status]', box).forEach((s) => s.addEventListener('change', () => TF.setTaskStatus(find(s.dataset.status), s.value)));
  }

  async function load() {
    const q = query();
    history.replaceState(null, '', `/tasks?${q.toString()}`);
    try {
      tasks = await api('GET', `/api/tasks?${q.toString()}`);
      render();
    } catch (err) {
      $('#taskTable').innerHTML = empty('Could not load tasks', err.message, 'alert');
    }
  }

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(load, e.target.name === 'search' ? 250 : 0);
  });
  form.addEventListener('reset', () => setTimeout(() => { setOrder('asc'); load(); }, 0));
  $('#orderBtn').addEventListener('click', () => { setOrder(order === 'asc' ? 'desc' : 'asc'); load(); });
  document.addEventListener('tf:changed', load);

  loadFilters().then(load);
})();
