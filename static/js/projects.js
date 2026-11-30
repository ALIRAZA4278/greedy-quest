/* projects.js - project cards / table with search, edit and delete. */
(() => {
  const { $, $$, icon, esc, api, empty } = TF;
  let projects = [];
  let view = 'cards';
  let timer = null;

  const daysLabel = (p) => (p.days_left < 0 ? `<span style="color:var(--danger)">${-p.days_left}d past deadline</span>`
    : p.days_left === 0 ? '<span style="color:var(--warning)">Due today</span>' : `${p.days_left} days left`);

  function cards() {
    return `<div class="project-grid">${projects.map((p) => `
      <article class="card project-card">
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
          <h3><a href="/projects/${p.id}">${esc(p.name)}</a></h3>
          ${p.overdue_count ? `<span class="badge b-overdue">${p.overdue_count} overdue</span>` : p.progress === 100 && p.task_count ? '<span class="badge b-completed">Done</span>' : ''}
        </div>
        <p>${esc(p.description || 'No description.')}</p>
        <div><div class="progress-row"><span>Progress</span><b>${p.progress}%</b></div>
          <div class="progress ${p.progress === 100 ? 'done' : ''}"><span style="width:${p.progress}%"></span></div></div>
        <div class="project-meta">
          <div><span>Tasks</span><b>${p.task_count}</b></div>
          <div><span>Done</span><b>${p.completed_count}</b></div>
          <div><span>People</span><b>${p.member_count}</b></div>
        </div>
        <div class="small muted">${icon('calendar', 'ico-sm')} ${esc(TF.fmtDate(p.start_date))} → ${esc(TF.fmtDate(p.deadline))} · ${daysLabel(p)}</div>
        <div class="project-foot">
          <a class="btn btn-sm" href="/projects/${p.id}">${icon('eye', 'ico-sm')}View details</a>
          <div class="row-actions">
            <a class="icon-btn" href="/optimizer?project_id=${p.id}" title="Optimize schedule" aria-label="Optimize ${esc(p.name)}">${icon('zap', 'ico-sm')}</a>
            <button class="icon-btn" type="button" data-edit="${p.id}" aria-label="Edit ${esc(p.name)}">${icon('edit', 'ico-sm')}</button>
            <button class="icon-btn danger" type="button" data-delete="${p.id}" aria-label="Delete ${esc(p.name)}">${icon('trash', 'ico-sm')}</button>
          </div>
        </div>
      </article>`).join('')}</div>`;
  }

  function table() {
    return `<div class="card" style="padding:0"><div class="table-wrap"><table class="table">
      <thead><tr><th>Project</th><th>Start</th><th>Deadline</th><th>Tasks</th><th>Progress</th><th>Overdue</th><th></th></tr></thead>
      <tbody>${projects.map((p) => `<tr>
        <td><a class="task-name" href="/projects/${p.id}">${esc(p.name)}</a><div class="task-sub">${p.member_count} team member(s)</div></td>
        <td class="nowrap">${esc(TF.fmtDate(p.start_date))}</td>
        <td class="nowrap">${esc(TF.fmtDate(p.deadline))}<div class="task-sub">${daysLabel(p)}</div></td>
        <td>${p.completed_count}/${p.task_count}</td>
        <td style="min-width:140px"><div class="progress ${p.progress === 100 ? 'done' : ''}"><span style="width:${p.progress}%"></span></div><span class="task-sub">${p.progress}%</span></td>
        <td>${p.overdue_count ? `<span class="badge b-overdue">${p.overdue_count}</span>` : '<span class="muted">0</span>'}</td>
        <td><div class="row-actions">
          <a class="icon-btn" href="/projects/${p.id}" aria-label="View">${icon('eye', 'ico-sm')}</a>
          <button class="icon-btn" type="button" data-edit="${p.id}" aria-label="Edit">${icon('edit', 'ico-sm')}</button>
          <button class="icon-btn danger" type="button" data-delete="${p.id}" aria-label="Delete">${icon('trash', 'ico-sm')}</button>
        </div></td></tr>`).join('')}</tbody></table></div></div>`;
  }

  function render() {
    const box = $('#projectList');
    if (!projects.length) {
      const searching = $('#projectSearch').value.trim();
      box.innerHTML = `<div class="card">${searching ? empty('No matching projects', 'Try a different search term.', 'search')
        : `${empty('No projects yet', 'Create your first project to start adding tasks.', 'folder')}<div style="text-align:center"><button class="btn btn-primary" type="button" id="emptyCreate">${icon('folder-plus', 'ico-sm')}Create project</button></div>`}</div>`;
      const btn = $('#emptyCreate');
      if (btn) btn.addEventListener('click', () => TF.openProjectForm());
      return;
    }
    box.innerHTML = view === 'cards' ? cards() : table();
    const find = (id) => projects.find((p) => String(p.id) === id);
    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => TF.openProjectForm(find(b.dataset.edit))));
    $$('[data-delete]', box).forEach((b) => b.addEventListener('click', () => TF.deleteProject(find(b.dataset.delete))));
  }

  async function load() {
    try {
      projects = await api('GET', `/api/projects?search=${encodeURIComponent($('#projectSearch').value.trim())}`);
      render();
    } catch (err) {
      $('#projectList').innerHTML = `<div class="card">${empty('Could not load projects', err.message, 'alert')}</div>`;
    }
  }

  $('#projectSearch').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 220); });
  $$('.seg [data-view]').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.view;
    $$('.seg [data-view]').forEach((x) => x.classList.toggle('active', x === b));
    render();
  }));
  document.addEventListener('tf:changed', load);
  load();
})();
