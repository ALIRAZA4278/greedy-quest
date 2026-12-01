/* project_detail.js - one project: info, progress, members, tasks and timeline. */
(() => {
  const { $, $$, icon, esc, api, empty } = TF;
  const root = $('#projectDetail');
  // Server render sets data-project-id; the static (Netlify) page reads it from /projects/<id>
  const id = root.dataset.projectId || (location.pathname.match(/\/projects\/(\d+)/) || [])[1];
  let project = null;

  function render() {
    const p = project;
    const days = p.days_left < 0 ? `${-p.days_left} days past deadline` : p.days_left === 0 ? 'Due today' : `${p.days_left} days left`;
    root.innerHTML = `
      <div class="card">
        <div class="detail-hero">
          <div>
            <h1>${esc(p.name)}</h1>
            <p class="muted" style="margin:6px 0 0;max-width:760px">${esc(p.description || 'No description.')}</p>
          </div>
          <div class="actions" style="display:flex;gap:8px;flex-wrap:wrap">
            <a class="btn btn-success" href="/optimizer?project_id=${p.id}">${icon('zap', 'ico-sm')}Optimize schedule</a>
            <button class="btn" type="button" id="editProject">${icon('edit', 'ico-sm')}Edit</button>
            <button class="btn" type="button" id="deleteProject" style="color:var(--danger)">${icon('trash', 'ico-sm')}Delete</button>
          </div>
        </div>
        <div class="kv">
          <div><span>Start date</span><b>${esc(TF.fmtDate(p.start_date))}</b></div>
          <div><span>Final deadline</span><b>${esc(TF.fmtDate(p.deadline))}</b><div class="small muted">${days}</div></div>
          <div><span>Tasks</span><b>${p.completed_count} / ${p.task_count} done</b></div>
          <div><span>In progress</span><b>${p.in_progress_count}</b></div>
          <div><span>Overdue</span><b style="color:${p.overdue_count ? 'var(--danger)' : 'inherit'}">${p.overdue_count}</b></div>
        </div>
        <div style="margin-top:16px"><div class="progress-row"><span>Overall progress</span><b>${p.progress}%</b></div>
          <div class="progress ${p.progress === 100 ? 'done' : ''}" style="height:10px"><span style="width:${p.progress}%"></span></div></div>
        <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap;align-items:center"><span class="label">Team:</span>
          ${p.members.length ? p.members.map((m) => `<span class="badge plain" style="padding:4px 10px 4px 4px">${TF.avatar(m.name, m.color)} ${esc(m.name)} · ${m.task_count}</span>`).join('') : '<span class="muted small">No one assigned yet.</span>'}</div>
      </div>

      <div class="card mt">
        <div class="card-head"><h2>${icon('list')}Tasks in this project</h2>
          <button class="btn btn-primary btn-sm" type="button" id="addTask">${icon('plus', 'ico-sm')}Add task</button></div>
        <div id="taskTable"></div>
      </div>

      <div class="card mt">
        <div class="card-head"><h2>${icon('calendar')}Task timeline</h2><span class="small muted">All tasks of this project by time slot (before optimization)</span></div>
        <div class="timeline-scroll"><div class="timeline" id="projectTimeline"></div></div>
      </div>`;

    $('#editProject').addEventListener('click', () => TF.openProjectForm(p));
    $('#deleteProject').addEventListener('click', async () => { if (await TF.deleteProject(p)) location.href = '/projects'; });
    $('#addTask').addEventListener('click', () => TF.openTaskForm(null, { project_id: p.id }));

    const table = $('#taskTable');
    if (!p.tasks.length) {
      table.innerHTML = empty('No tasks yet', 'Add tasks to this project to plan and optimize schedules.', 'list');
    } else {
      table.innerHTML = `<div class="table-wrap"><table class="table"><thead><tr>
        <th>Task</th><th>Assigned to</th><th>Time slot</th><th>Deadline</th><th>Priority</th><th>Status</th><th></th></tr></thead><tbody>
        ${p.tasks.map((t) => `<tr>
          <td><span class="task-name">${esc(t.name)}</span><div class="task-sub">${esc(TF.fmtDuration(t.duration_minutes))}</div></td>
          <td>${TF.person(t.member_name, t.member_color)}</td>
          <td class="nowrap small">${esc(TF.fmtRange(t.start_time, t.finish_time))}</td>
          <td class="nowrap small ${t.deadline_state === 'overdue' ? 'overdue-cell' : ''}">${esc(TF.fmtDateTime(t.deadline))}</td>
          <td>${TF.priorityBadge(t.priority)}</td><td>${TF.statusBadge(t.status)}</td>
          <td><div class="row-actions">
            <button class="icon-btn" type="button" data-view="${t.id}" aria-label="View ${esc(t.name)}">${icon('eye', 'ico-sm')}</button>
            <button class="icon-btn" type="button" data-edit="${t.id}" aria-label="Edit ${esc(t.name)}">${icon('edit', 'ico-sm')}</button>
            <button class="icon-btn danger" type="button" data-delete="${t.id}" aria-label="Delete ${esc(t.name)}">${icon('trash', 'ico-sm')}</button>
          </div></td></tr>`).join('')}</tbody></table></div>`;
      const find = (tid) => p.tasks.find((t) => String(t.id) === tid);
      $$('[data-view]', table).forEach((b) => b.addEventListener('click', () => TF.openTaskDetail(find(b.dataset.view))));
      $$('[data-edit]', table).forEach((b) => b.addEventListener('click', () => TF.openTaskForm(find(b.dataset.edit))));
      $$('[data-delete]', table).forEach((b) => b.addEventListener('click', () => TF.deleteTask(find(b.dataset.delete))));
    }

    Timeline.render($('#projectTimeline'), p.tasks.map((t) => ({
      id: t.id, label: t.name, start: t.start_time, finish: t.finish_time,
      state: t.status === 'Completed' ? 'selected' : 'plain', text: t.member_name ? t.member_name.split(' ')[0] : '',
      title: `${t.name} · ${t.member_name || 'Unassigned'} · ${TF.fmtRange(t.start_time, t.finish_time)}`,
    })));
  }

  async function load() {
    if (!id) { root.innerHTML = `<div class="card">${empty('Project not found', 'Open a project from the Projects page.', 'alert')}</div>`; return; }
    try {
      project = await api('GET', `/api/projects/${id}`);
      render();
    } catch (err) {
      root.innerHTML = `<div class="card">${empty(err.status === 404 ? 'Project not found' : 'Could not load project', err.status === 404 ? 'It may have been deleted.' : err.message, 'alert')}</div>`;
    }
  }

  TF.onChanged(load);
  load();
})();
