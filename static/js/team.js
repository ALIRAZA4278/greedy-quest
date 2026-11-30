/* team.js - team member cards with add / edit / remove. */
(() => {
  const { $, $$, icon, esc, api, empty } = TF;
  let members = [];

  function render() {
    const box = $('#teamList');
    if (!members.length) {
      box.innerHTML = `<div class="card">${empty('No team members yet', 'Add people so tasks can be assigned and schedules optimized.', 'users')}</div>`;
      return;
    }
    box.innerHTML = `<div class="team-grid">${members.map((m) => `
      <article class="card member-card">
        <div class="top">${TF.avatar(m.name, m.color, 'avatar-lg')}
          <div class="grow"><h3>${esc(m.name)}</h3><span class="small muted">${esc(m.role || 'Team member')}</span></div>
          <div class="row-actions">
            <button class="icon-btn" type="button" data-edit="${m.id}" aria-label="Edit ${esc(m.name)}">${icon('edit', 'ico-sm')}</button>
            <button class="icon-btn danger" type="button" data-delete="${m.id}" aria-label="Remove ${esc(m.name)}">${icon('trash', 'ico-sm')}</button>
          </div></div>
        ${m.email ? `<a class="small" href="mailto:${esc(m.email)}">${icon('mail', 'ico-sm')} ${esc(m.email)}</a>` : '<span class="small muted">No email</span>'}
        <div class="project-meta" style="grid-template-columns:1fr 1fr">
          <div><span>Assigned tasks</span><b>${m.task_count}</b></div>
          <div><span>Open tasks</span><b>${m.open_count}</b></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="btn btn-sm" href="/tasks?member_id=${m.id}">${icon('list', 'ico-sm')}View tasks</a>
          <a class="btn btn-sm btn-success" href="/optimizer?project_id=all&member_id=${m.id}">${icon('zap', 'ico-sm')}Optimize schedule</a>
        </div>
      </article>`).join('')}</div>`;
    const find = (id) => members.find((m) => String(m.id) === id);
    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => TF.openMemberForm(find(b.dataset.edit))));
    $$('[data-delete]', box).forEach((b) => b.addEventListener('click', () => TF.deleteMember(find(b.dataset.delete))));
  }

  async function load() {
    try {
      members = await api('GET', '/api/members');
      render();
    } catch (err) {
      $('#teamList').innerHTML = `<div class="card">${empty('Could not load the team', err.message, 'alert')}</div>`;
    }
  }

  $('#addMember').addEventListener('click', () => TF.openMemberForm());
  document.addEventListener('tf:changed', load);
  load();
})();
