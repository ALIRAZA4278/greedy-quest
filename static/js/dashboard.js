/* dashboard.js - overview statistics, charts and lists (all from the database). */
(() => {
  const { $, icon, esc, api, empty } = TF;
  let projectChart = null;
  let statusChart = null;

  function stats(c, opt) {
    const cards = [
      ['folder', '', 'Total projects', c.projects, `${c.members} team members`, '/projects'],
      ['list', 'sky', 'Total tasks', c.tasks, `${c.in_progress} in progress`, '/tasks'],
      ['check-circle', 'green', 'Completed tasks', c.completed, c.tasks ? `${Math.round((100 * c.completed) / c.tasks)}% of all tasks` : '—', '/tasks?status=Completed'],
      ['hourglass', 'amber', 'Pending tasks', c.pending, 'Not started yet', '/tasks?status=Pending'],
      ['clock', 'violet', 'Upcoming deadlines', c.upcoming, 'Due in the next 7 days', '/calendar'],
      ['alert', 'red', 'Overdue tasks', c.overdue, 'Past deadline, not completed', '/tasks?status=overdue'],
      ['zap', 'green', 'Optimizations run', opt.runs, opt.runs ? `Avg efficiency ${opt.avg_efficiency}%` : 'Run the optimizer', '/optimizer'],
    ];
    $('#statGrid').innerHTML = cards.map(([ico, color, label, value, sub, href]) => `
      <a class="stat" href="${href}"><span class="stat-ico ${color}">${icon(ico)}</span>
        <div><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(sub)}</small></div></a>`).join('');
  }

  function charts(d) {
    if (!window.Chart) {
      $('#projectChart').parentElement.innerHTML = empty('Charts unavailable', 'Chart.js could not be loaded (check your internet connection).', 'chart');
      $('#statusChart').parentElement.innerHTML = '';
      return;
    }
    Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
    Chart.defaults.color = '#64748b';
    const projects = d.chart_projects;
    const pData = {
      labels: projects.map((p) => (p.name.length > 22 ? `${p.name.slice(0, 21)}…` : p.name)),
      datasets: [
        { label: 'Completed', data: projects.map((p) => p.completed), backgroundColor: '#16a34a', borderRadius: 6, maxBarThickness: 46 },
        { label: 'Open', data: projects.map((p) => p.open), backgroundColor: '#93c5fd', borderRadius: 6, maxBarThickness: 46 },
      ],
    };
    if (projectChart) { projectChart.data = pData; projectChart.update(); } else {
      projectChart = new Chart($('#projectChart'), {
        type: 'bar', data: pData,
        options: {
          maintainAspectRatio: false, responsive: true,
          scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#eef2f7' } } },
          plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } },
        },
      });
    }
    const s = d.chart_status;
    const sData = {
      labels: Object.keys(s),
      datasets: [{ data: Object.values(s), backgroundColor: ['#94a3b8', '#0284c7', '#16a34a'], borderWidth: 0, hoverOffset: 6 }],
    };
    if (statusChart) { statusChart.data = sData; statusChart.update(); } else {
      statusChart = new Chart($('#statusChart'), {
        type: 'doughnut', data: sData,
        options: { maintainAspectRatio: false, cutout: '68%', plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } } },
      });
    }
  }

  const taskRow = (t) => `<div class="list-item">
      ${TF.avatar(t.member_name || '?', t.member_color)}
      <div class="grow"><a class="title" href="/projects/${t.project_id}">${esc(t.name)}</a>
        <span class="sub">${esc(t.project_name)} · ${esc(TF.fmtDateTime(t.deadline))}</span></div>
      ${TF.deadlineBadge(t.deadline_state)}</div>`;

  const FEED_ICON = { create: 'plus', update: 'edit', delete: 'trash', optimize: 'zap', status: 'check', seed: 'layers' };

  function lists(d) {
    $('#upcomingList').innerHTML = d.upcoming.length ? d.upcoming.map(taskRow).join('') : empty('No upcoming deadlines', 'Everything due soon is done.', 'check-circle');
    $('#overdueList').innerHTML = d.overdue.length ? d.overdue.map(taskRow).join('') : empty('Nothing overdue', 'Great job keeping up with deadlines!', 'check-circle');
    $('#recentProjects').innerHTML = d.recent_projects.length ? d.recent_projects.map((p) => `
      <div class="list-item"><div class="grow"><a class="title" href="/projects/${p.id}">${esc(p.name)}</a>
        <span class="sub">${p.task_count} tasks · due ${esc(TF.fmtDate(p.deadline))}</span>
        <div class="progress ${p.progress === 100 ? 'done' : ''}" style="margin-top:6px"><span style="width:${p.progress}%"></span></div></div>
        <b class="small">${p.progress}%</b></div>`).join('') : empty('No projects yet', 'Create your first project to get started.', 'folder');
    $('#activityFeed').innerHTML = d.activity.length ? d.activity.map((a) => `
      <div class="list-item"><span class="feed-dot ${esc(a.action)}">${icon(FEED_ICON[a.action] || 'activity', 'ico-sm')}</span>
        <div class="grow"><span class="title" style="white-space:normal;font-weight:500">${esc(a.message)}</span>
        <span class="sub">${esc(TF.fmtDateTime(a.created_at))}</span></div></div>`).join('') : empty('No activity yet', 'Changes you make will appear here.', 'activity');

    const o = d.optimization;
    $('#optStats').innerHTML = o.runs ? `
      <div class="kv" style="margin-top:0">
        <div><span>Optimization runs</span><b>${o.runs}</b></div>
        <div><span>Average efficiency</span><b>${o.avg_efficiency}%</b></div>
        <div><span>Tasks selected</span><b style="color:var(--success)">${o.tasks_selected}</b></div>
        <div><span>Tasks rejected</span><b style="color:var(--danger)">${o.tasks_rejected}</b></div>
      </div>
      <p class="small muted" style="margin:12px 0 0">Last run: ${esc(TF.fmtDateTime(o.last_run))}. Efficiency = selected tasks ÷ submitted tasks, per team member.</p>`
      : `${empty('No optimizations yet', 'Run the Schedule Optimizer to find the maximum set of non-overlapping tasks for a team member.', 'zap')}
         <div style="text-align:center"><a class="btn btn-primary" href="/optimizer">${icon('zap', 'ico-sm')}Run first optimization</a></div>`;
  }

  async function load() {
    try {
      const d = await api('GET', '/api/dashboard');
      stats(d.counts, d.optimization);
      charts(d);
      lists(d);
    } catch (err) {
      $('#statGrid').innerHTML = empty('Could not load the dashboard', err.message, 'alert');
    }
  }

  document.addEventListener('tf:changed', load);
  load();
})();
