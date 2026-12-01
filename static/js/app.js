/* app.js - shared helpers for every TaskFlow page:
   API calls, formatting, badges, modals, toasts, the task / project / member
   forms, notifications and sidebar. Pages listen for the "tf:changed" event
   to reload their data after any create / update / delete. */
const TF = (() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const icon = (name, cls = '') => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------- API ---------------- */
  /* Netlify build: responses are kept in localStorage so a returning visitor
     sees their data instantly while Python boots; once Python is ready the
     page refreshes itself with live data (stale-while-revalidate). */
  const CACHE_PREFIX = 'tf-cache:';
  let servedFromCache = false;
  const cacheGet = (url) => { try { const v = localStorage.getItem(CACHE_PREFIX + url); return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  const cacheSet = (url, body) => { try { localStorage.setItem(CACHE_PREFIX + url, JSON.stringify(body)); } catch (e) { /* storage full: ignore */ } };

  async function api(method, url, data) {
    if (window.TF_STATIC) {
      if (method === 'GET' && !PyBackend.isReady()) {
        const cached = cacheGet(url);
        if (cached !== null) {
          if (!servedFromCache) {
            servedFromCache = true;
            PyBackend.init().then(() => changed()).catch(() => {});   // refresh with live data once ready
          }
          return cached;
        }
      }
      // The Flask backend runs in the browser (see pybackend.js)
      const out = await PyBackend.request(method, url, data);
      if (out.status >= 400) {
        const err = new Error((out.body && out.body.error) || `Request failed (${out.status})`);
        err.errors = out.body && out.body.errors;
        err.status = out.status;
        throw err;
      }
      if (method === 'GET') cacheSet(url, out.body);
      return out.body;
    }
    const res = await fetch(url, {
      method,
      headers: data !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: data !== undefined ? JSON.stringify(data) : undefined,
    });
    let body = null;
    try { body = await res.json(); } catch (e) { body = null; }
    if (!res.ok) {
      const err = new Error((body && body.error) || `Request failed (${res.status})`);
      err.errors = body && body.errors;
      err.status = res.status;
      throw err;
    }
    return body;
  }
  /* Page-scoped hooks. Pages register here instead of on `document` so that the
     in-app navigation (static build) can drop the old page's listeners. */
  const changeHandlers = new Set();
  const leaveHandlers = new Set();
  const onChanged = (fn) => changeHandlers.add(fn);
  const onLeave = (fn) => leaveHandlers.add(fn);
  function changed() {
    document.dispatchEvent(new CustomEvent('tf:changed'));
    changeHandlers.forEach((fn) => fn());
  }

  /* ---------------- Formatting ---------------- */
  const toDate = (iso) => (iso instanceof Date ? iso : new Date(iso.length === 10 ? `${iso}T00:00` : iso));
  const fmtDate = (iso) => toDate(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtShortDate = (iso) => toDate(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtTime = (iso) => toDate(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const fmtDateTime = (iso) => `${fmtShortDate(iso)}, ${fmtTime(iso)}`;
  function fmtRange(start, finish) {
    const a = toDate(start); const b = toDate(finish);
    return a.toDateString() === b.toDateString() ? `${fmtShortDate(start)}, ${fmtTime(start)}–${fmtTime(finish)}` : `${fmtDateTime(start)} → ${fmtDateTime(finish)}`;
  }
  function fmtDuration(min) {
    const h = Math.floor(min / 60); const m = min % 60;
    return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
  }
  function relDays(iso) {
    const ms = toDate(iso) - new Date();
    const abs = Math.abs(ms);
    const hrs = Math.round(abs / 36e5);
    const days = Math.round(abs / 864e5);
    const text = hrs < 24 ? `${hrs || '<1'}h` : `${days}d`;
    return ms < 0 ? `${text} overdue` : `in ${text}`;
  }
  const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const isoLocalDT = (d) => `${isoLocal(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

  /* ---------------- Badges ---------------- */
  const STATUS_CLS = { Pending: 'b-pending', 'In Progress': 'b-progress', Completed: 'b-completed' };
  const PRIORITY_CLS = { High: 'b-high', Medium: 'b-medium', Low: 'b-low' };
  const DEADLINE_LABEL = { overdue: 'Overdue', today: 'Due today', upcoming: 'Upcoming', later: 'Scheduled', completed: 'Completed' };
  const statusBadge = (s) => `<span class="badge ${STATUS_CLS[s] || ''}">${esc(s)}</span>`;
  const priorityBadge = (p) => `<span class="badge plain ${PRIORITY_CLS[p] || ''}">${icon('flag', 'ico-sm')}${esc(p)}</span>`;
  const deadlineBadge = (state) => `<span class="badge b-${state}">${DEADLINE_LABEL[state] || state}</span>`;
  const initials = (name) => String(name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const avatar = (name, color, cls = '') => `<span class="avatar ${cls}" style="background:${esc(color || '#94a3b8')}" title="${esc(name)}">${esc(initials(name))}</span>`;
  const person = (name, color) => (name ? `<span class="person">${avatar(name, color)}<span>${esc(name)}</span></span>` : '<span class="muted">Unassigned</span>');
  const empty = (title, text, ico = 'layers') => `<div class="empty">${icon(ico)}<b>${esc(title)}</b>${esc(text)}</div>`;

  /* ---------------- Toasts ---------------- */
  function toast(title, text = '', type = 'info', ms = 3600) {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${icon(type === 'success' ? 'check-circle' : type === 'error' ? 'x-circle' : 'info')}<div><b>${esc(title)}</b>${text ? esc(text) : ''}</div>`;
    $('#toasts').appendChild(el);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
  }

  /* ---------------- Modal ---------------- */
  let lastFocus = null;
  let onClose = null;
  function openModal({ title, body, foot = '', size = '' }, closeCb) {
    lastFocus = document.activeElement;
    onClose = closeCb || null;
    const box = $('#modalBox');
    box.className = `modal-box ${size}`;
    box.innerHTML = `<div class="modal-head"><h2 id="modalTitle">${esc(title)}</h2>
      <button class="icon-btn" type="button" data-close aria-label="Close">${icon('x')}</button></div>
      <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}`;
    $('#modal').hidden = false;
    const first = $('input, select, textarea', box) || $('.modal-foot .btn-primary, .modal-foot .btn-danger', box);
    if (first) setTimeout(() => first.focus(), 30);
    return box;
  }
  function closeModal() {
    if ($('#modal').hidden) return;
    $('#modal').hidden = true;
    $('#modalBox').innerHTML = '';
    const cb = onClose; onClose = null;
    if (cb) cb();
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function confirmDialog({ title, text, confirmLabel = 'Delete', danger = true }) {
    return new Promise((resolve) => {
      let done = false;
      const box = openModal({
        title, size: 'sm',
        body: `<div class="confirm-ico">${icon('alert')}</div><p>${esc(text)}</p>`,
        foot: `<button class="btn" type="button" data-answer="no">Cancel</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-answer="yes">${esc(confirmLabel)}</button>`,
      }, () => { if (!done) resolve(false); });
      $$('[data-answer]', box).forEach((b) => b.addEventListener('click', () => { done = true; resolve(b.dataset.answer === 'yes'); closeModal(); }));
    });
  }

  /* ---------------- Form helpers ---------------- */
  function showErrors(form, err) {
    $$('.field-error', form).forEach((e) => { e.textContent = ''; });
    $$('.invalid', form).forEach((e) => e.classList.remove('invalid'));
    const alert = $('.form-alert', form);
    alert.hidden = false;
    alert.textContent = err.message;
    Object.entries(err.errors || {}).forEach(([field, msg]) => {
      const input = form.elements[field];
      if (input) input.classList.add('invalid');
      const slot = $(`[data-error="${field}"]`, form);
      if (slot) slot.textContent = msg;
    });
    const firstBad = $('.invalid', form);
    if (firstBad) firstBad.focus();
  }
  const formData = (form) => Object.fromEntries(new FormData(form).entries());
  const field = (label, name, input, { req = false, full = false } = {}) => `
    <div class="field ${full ? 'full' : ''}"><label for="f-${name}">${esc(label)}${req ? ' <span class="req">*</span>' : ''}</label>${input}<span class="field-error" data-error="${name}"></span></div>`;
  const options = (items, selected, placeholder) =>
    (placeholder !== undefined ? `<option value="">${esc(placeholder)}</option>` : '') +
    items.map(([v, t]) => `<option value="${esc(v)}" ${String(v) === String(selected ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join('');

  async function refs() {
    const [projects, members] = await Promise.all([api('GET', '/api/projects'), api('GET', '/api/members')]);
    return { projects, members };
  }

  function bindForm(box, submit) {
    const form = $('form', box);
    const btn = $('[data-submit]', box);
    btn.addEventListener('click', () => form.requestSubmit());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      btn.disabled = true;
      try { await submit(formData(form)); } catch (err) { showErrors(form, err); } finally { btn.disabled = false; }
    });
    form.addEventListener('input', (e) => {
      e.target.classList.remove('invalid');
      const slot = $(`[data-error="${e.target.name}"]`, form);
      if (slot) slot.textContent = '';
    });
  }

  /* ---------------- Task form ---------------- */
  async function openTaskForm(task = null, defaults = {}) {
    let data;
    try { data = await refs(); } catch (err) { toast('Could not load form', err.message, 'error'); return; }
    if (!data.projects.length) { toast('Create a project first', 'Every task belongs to a project.', 'error'); openProjectForm(); return; }
    const t = task || {};
    const now = new Date(); now.setMinutes(0, 0, 0); now.setHours(now.getHours() + 1);
    const later = new Date(now.getTime() + 60 * 60e3);
    const due = new Date(now.getTime() + 24 * 60 * 60e3);
    const v = {
      name: t.name || '', description: t.description || '',
      project_id: t.project_id ?? defaults.project_id ?? '', member_id: t.member_id ?? defaults.member_id ?? '',
      start_time: t.start_time || isoLocalDT(now), finish_time: t.finish_time || isoLocalDT(later), deadline: t.deadline || isoLocalDT(due),
      priority: t.priority || 'Medium', status: t.status || 'Pending',
    };
    const body = `<form novalidate><div class="form-alert" hidden></div><div class="form-grid">
      ${field('Task name', 'name', `<input class="input" id="f-name" name="name" maxlength="150" value="${esc(v.name)}" placeholder="e.g. Build login API">`, { req: true, full: true })}
      ${field('Description', 'description', `<textarea class="input" id="f-description" name="description" maxlength="2000" placeholder="What needs to be done?">${esc(v.description)}</textarea>`, { full: true })}
      ${field('Project', 'project_id', `<select class="input" id="f-project_id" name="project_id">${options(data.projects.map((p) => [p.id, p.name]), v.project_id, 'Select a project')}</select>`, { req: true })}
      ${field('Assigned team member', 'member_id', `<select class="input" id="f-member_id" name="member_id">${options(data.members.map((m) => [m.id, `${m.name}${m.role ? ` · ${m.role}` : ''}`]), v.member_id, 'Unassigned')}</select>`)}
      ${field('Start date & time', 'start_time', `<input class="input" type="datetime-local" id="f-start_time" name="start_time" value="${esc(v.start_time)}">`, { req: true })}
      ${field('Finish date & time', 'finish_time', `<input class="input" type="datetime-local" id="f-finish_time" name="finish_time" value="${esc(v.finish_time)}">`, { req: true })}
      ${field('Deadline', 'deadline', `<input class="input" type="datetime-local" id="f-deadline" name="deadline" value="${esc(v.deadline)}">`, { req: true })}
      ${field('Priority', 'priority', `<select class="input" id="f-priority" name="priority">${options([['Low', 'Low'], ['Medium', 'Medium'], ['High', 'High']], v.priority)}</select>`)}
      ${field('Status', 'status', `<select class="input" id="f-status" name="status">${options([['Pending', 'Pending'], ['In Progress', 'In Progress'], ['Completed', 'Completed']], v.status)}</select>`)}
      </div><p class="small muted" style="margin:12px 0 0">Start and finish are the fixed time slot used by the Schedule Optimizer. The finish time must be later than the start time.</p></form>`;
    const box = openModal({
      title: task ? 'Edit task' : 'Add new task', body,
      foot: `<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="button" data-submit>${icon('check')}${task ? 'Save changes' : 'Create task'}</button>`,
    });
    bindForm(box, async (payload) => {
      const saved = task ? await api('PUT', `/api/tasks/${task.id}`, payload) : await api('POST', '/api/tasks', payload);
      closeModal();
      toast(task ? 'Task updated' : 'Task created', saved.name, 'success');
      changed();
    });
  }

  async function deleteTask(task) {
    const ok = await confirmDialog({ title: 'Delete task?', text: `"${task.name}" will be permanently deleted. This cannot be undone.`, confirmLabel: 'Delete task' });
    if (!ok) return false;
    try {
      await api('DELETE', `/api/tasks/${task.id}`);
      toast('Task deleted', task.name, 'success');
      changed();
      return true;
    } catch (err) { toast('Delete failed', err.message, 'error'); return false; }
  }

  async function setTaskStatus(task, status) {
    try {
      await api('PATCH', `/api/tasks/${task.id}/status`, { status });
      toast('Status updated', `${task.name} → ${status}`, 'success');
      changed();
    } catch (err) { toast('Update failed', err.message, 'error'); }
  }

  function openTaskDetail(task) {
    const box = openModal({
      title: task.name,
      body: `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">${statusBadge(task.status)}${priorityBadge(task.priority)}${deadlineBadge(task.deadline_state)}</div>
        ${task.description ? `<p class="muted">${esc(task.description)}</p>` : ''}
        <dl class="detail-list">
          <dt>Project</dt><dd><a href="/projects/${task.project_id}">${esc(task.project_name)}</a></dd>
          <dt>Assigned to</dt><dd>${person(task.member_name, task.member_color)}</dd>
          <dt>Time slot</dt><dd>${esc(fmtRange(task.start_time, task.finish_time))} <span class="muted">(${fmtDuration(task.duration_minutes)})</span></dd>
          <dt>Deadline</dt><dd>${esc(fmtDateTime(task.deadline))} <span class="muted">· ${esc(task.status === 'Completed' ? 'done' : relDays(task.deadline))}</span></dd>
        </dl>
        ${task.misses_deadline ? `<div class="warn-box">${icon('alert', 'ico-sm')} This task's time slot finishes after its deadline.</div>` : ''}`,
      foot: `<button class="btn btn-ghost" type="button" data-act="delete" style="margin-right:auto;color:var(--danger)">${icon('trash', 'ico-sm')}Delete</button>
        ${task.status !== 'Completed' ? `<button class="btn" type="button" data-act="complete">${icon('check', 'ico-sm')}Mark completed</button>` : ''}
        <button class="btn btn-primary" type="button" data-act="edit">${icon('edit', 'ico-sm')}Edit</button>`,
    });
    $('[data-act="edit"]', box).addEventListener('click', () => openTaskForm(task));
    $('[data-act="delete"]', box).addEventListener('click', () => deleteTask(task));
    const complete = $('[data-act="complete"]', box);
    if (complete) complete.addEventListener('click', () => { closeModal(); setTaskStatus(task, 'Completed'); });
  }

  /* ---------------- Project form ---------------- */
  function openProjectForm(project = null) {
    const p = project || {};
    const today = isoLocal(new Date());
    const month = isoLocal(new Date(Date.now() + 30 * 864e5));
    const body = `<form novalidate><div class="form-alert" hidden></div><div class="form-grid">
      ${field('Project name', 'name', `<input class="input" id="f-name" name="name" maxlength="120" value="${esc(p.name || '')}" placeholder="e.g. Website Redesign">`, { req: true, full: true })}
      ${field('Description', 'description', `<textarea class="input" id="f-description" name="description" maxlength="2000" placeholder="Goals and scope of the project">${esc(p.description || '')}</textarea>`, { full: true })}
      ${field('Start date', 'start_date', `<input class="input" type="date" id="f-start_date" name="start_date" value="${esc(p.start_date || today)}">`, { req: true })}
      ${field('Final deadline', 'deadline', `<input class="input" type="date" id="f-deadline" name="deadline" value="${esc(p.deadline || month)}">`, { req: true })}
      </div></form>`;
    const box = openModal({
      title: project ? 'Edit project' : 'Create new project', body,
      foot: `<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="button" data-submit>${icon('check')}${project ? 'Save changes' : 'Create project'}</button>`,
    });
    bindForm(box, async (payload) => {
      const saved = project ? await api('PUT', `/api/projects/${project.id}`, payload) : await api('POST', '/api/projects', payload);
      closeModal();
      toast(project ? 'Project updated' : 'Project created', saved.name, 'success');
      changed();
    });
  }

  async function deleteProject(project) {
    const n = project.task_count || 0;
    const ok = await confirmDialog({
      title: 'Delete project?',
      text: `"${project.name}" and its ${n} task${n === 1 ? '' : 's'} will be permanently deleted. This cannot be undone.`,
      confirmLabel: 'Delete project',
    });
    if (!ok) return false;
    try {
      await api('DELETE', `/api/projects/${project.id}`);
      toast('Project deleted', project.name, 'success');
      changed();
      return true;
    } catch (err) { toast('Delete failed', err.message, 'error'); return false; }
  }

  /* ---------------- Member form ---------------- */
  function openMemberForm(member = null) {
    const m = member || {};
    const palette = ['#2563eb', '#7c3aed', '#db2777', '#0891b2', '#16a34a', '#ea580c'];
    const body = `<form novalidate><div class="form-alert" hidden></div><div class="form-grid">
      ${field('Full name', 'name', `<input class="input" id="f-name" name="name" maxlength="80" value="${esc(m.name || '')}" placeholder="e.g. Hina Raza">`, { req: true, full: true })}
      ${field('Role', 'role', `<input class="input" id="f-role" name="role" maxlength="80" value="${esc(m.role || '')}" placeholder="e.g. Backend Developer">`)}
      ${field('Email', 'email', `<input class="input" type="email" id="f-email" name="email" maxlength="120" value="${esc(m.email || '')}" placeholder="name@company.com">`)}
      ${field('Color', 'color', `<input class="input input-color" type="color" id="f-color" name="color" value="${esc(m.color || palette[Math.floor(Math.random() * palette.length)])}">`)}
      </div></form>`;
    const box = openModal({
      title: member ? 'Edit team member' : 'Add team member', body, size: 'sm',
      foot: `<button class="btn" type="button" data-close>Cancel</button><button class="btn btn-primary" type="button" data-submit>${icon('check')}${member ? 'Save' : 'Add member'}</button>`,
    });
    bindForm(box, async (payload) => {
      const saved = member ? await api('PUT', `/api/members/${member.id}`, payload) : await api('POST', '/api/members', payload);
      closeModal();
      toast(member ? 'Team member updated' : 'Team member added', saved.name, 'success');
      changed();
    });
  }

  async function deleteMember(member) {
    const ok = await confirmDialog({
      title: 'Remove team member?',
      text: `${member.name} will be removed. Their ${member.task_count || 0} task(s) stay in the projects but become unassigned.`,
      confirmLabel: 'Remove member',
    });
    if (!ok) return;
    try {
      await api('DELETE', `/api/members/${member.id}`);
      toast('Team member removed', member.name, 'success');
      changed();
    } catch (err) { toast('Delete failed', err.message, 'error'); }
  }

  /* ---------------- Notifications ---------------- */
  async function loadNotifications() {
    try {
      const n = await api('GET', '/api/notifications');
      const dot = $('#notifDot');
      dot.hidden = n.count === 0;
      dot.textContent = n.count > 99 ? '99+' : n.count;
      const item = (t, cls) => `<div class="list-item"><span class="feed-dot ${cls}">${icon(cls === 'delete' ? 'alert' : 'clock', 'ico-sm')}</span>
        <div class="grow"><a class="title" href="/tasks?search=${encodeURIComponent(t.name)}">${esc(t.name)}</a><span class="sub">${esc(t.project_name)} · ${esc(t.member_name || 'Unassigned')} · ${esc(relDays(t.deadline))}</span></div></div>`;
      $('#notifPanel').innerHTML = `<div class="dropdown-head"><b>Notifications</b><span class="badge b-overdue">${n.count}</span></div>
        <div class="dropdown-body">${n.count ? [...n.overdue.map((t) => item(t, 'delete')), ...n.due_today.map((t) => item(t, 'status'))].join('') : empty('All caught up', 'No overdue tasks or deadlines today.', 'check-circle')}</div>
        <div class="dropdown-foot"><a href="/calendar">Open deadlines &amp; calendar</a></div>`;
    } catch (e) { /* ignore */ }
  }

  /* ---------------- Global bindings ---------------- */
  function init() {
    $('#modal').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeModal(); $('#notifPanel').hidden = true; setSidebar(false); }
    });
    // Delegated, so quick-add buttons inside swapped-in page content keep working
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-quick]');
      if (b) (b.dataset.quick === 'task' ? openTaskForm() : openProjectForm());
    });

    const panel = $('#notifPanel');
    $('#notifBtn').addEventListener('click', (e) => {
      e.stopPropagation();
      panel.hidden = !panel.hidden;
      $('#notifBtn').setAttribute('aria-expanded', String(!panel.hidden));
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.notif-wrap')) panel.hidden = true; });

    $('#menuBtn').addEventListener('click', () => setSidebar(!$('#sidebar').classList.contains('open')));

    $('#resetDemoBtn').addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Reset sample data?',
        text: 'All projects, tasks, team members and optimization history will be deleted and replaced with fresh sample data dated around today.',
        confirmLabel: 'Reset data',
      });
      if (!ok) return;
      try {
        await api('POST', '/api/reset-demo');
        toast('Sample data restored', 'Reloading…', 'success');
        setTimeout(() => location.reload(), 600);
      } catch (err) { toast('Reset failed', err.message, 'error'); }
    });

    document.addEventListener('tf:changed', loadNotifications);
    loadNotifications();
    if (window.TF_STATIC) enableInAppNavigation();
  }

  /* ---------------- In-app navigation (Netlify build only) ----------------
     In the static build the Python backend lives inside the page (Pyodide).
     A normal link click would reload the page and boot Python again, so links
     are intercepted: the new page's HTML is fetched, only #content is swapped,
     and that page's script runs. Python keeps running across pages. */
  const BASE_SCRIPTS = ['app.js', 'timeline.js', 'pybackend.js'];
  const pageCache = new Map();       // pathname -> Promise<html>; static pages never change
  let navToken = 0;                  // the most recent navigation wins

  function fetchPage(href) {
    const key = new URL(href, location.href).pathname;
    if (!pageCache.has(key)) {
      const p = fetch(key, { headers: { Accept: 'text/html' } }).then((res) => {
        if (!res.ok || !(res.headers.get('content-type') || '').includes('text/html')) throw new Error('not a page');
        return res.text();
      });
      p.catch(() => pageCache.delete(key));
      pageCache.set(key, p);
    }
    return pageCache.get(key);
  }

  function prefetchNav() {
    const run = () => $$('.sidebar .nav a').forEach((a) => fetchPage(a.href).catch(() => {}));
    if ('requestIdleCallback' in window) requestIdleCallback(run); else setTimeout(run, 1500);
  }

  function isInternalLink(a, e) {
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    if (a.target && a.target !== '_self') return false;
    if (a.hasAttribute('download')) return false;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) return false;
    if (/^\/(static|wheels)\//.test(url.pathname) || /\.(json|whl|py)$/.test(url.pathname)) return false;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return false;
    return true;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = false;
      s.dataset.page = '1';
      s.onload = resolve;
      s.onerror = () => reject(new Error(`Could not load ${src}`));
      document.body.appendChild(s);
    });
  }

  async function navigate(href, push = true) {
    const token = ++navToken;
    const content = $('#content');
    content.style.opacity = '.55';
    try {
      const html = await fetchPage(href);
      if (token !== navToken) return;          // a newer click took over
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const next = doc.getElementById('content');
      if (!next) throw new Error('no content');

      // Leave the old page
      leaveHandlers.forEach((fn) => { try { fn(); } catch (e) { /* ignore */ } });
      leaveHandlers.clear();
      changeHandlers.clear();
      closeModal();
      $('#notifPanel').hidden = true;
      setSidebar(false);
      $$('script[data-page]').forEach((s) => s.remove());

      // Swap in the new page
      content.innerHTML = next.innerHTML;
      document.title = doc.title;
      document.body.dataset.page = doc.body.dataset.page || '';
      $('.topbar-title').textContent = (doc.querySelector('.topbar-title') || {}).textContent || '';
      const activeHref = (doc.querySelector('.sidebar .nav a.active') || {}).getAttribute?.('href');
      $$('.sidebar .nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === activeHref));
      if (push) history.pushState({ tf: true }, '', href);
      window.scrollTo(0, 0);

      // Run the new page's scripts (libraries like Chart.js only load once)
      const scripts = [...doc.querySelectorAll('script[src]')]
        .map((s) => s.getAttribute('src'))
        .filter((src) => !BASE_SCRIPTS.some((b) => src.endsWith(`/js/${b}`)));
      for (const src of scripts) {
        if (token !== navToken) return;
        if (/chart\.umd/.test(src) && window.Chart) continue;
        await loadScript(src);
      }
    } catch (err) {
      if (token === navToken) location.href = href;   // fall back to a normal page load
    } finally {
      if (token === navToken) content.style.opacity = '';
    }
  }

  function enableInAppNavigation() {
    history.replaceState({ tf: true }, '', location.href);
    prefetchNav();
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!isInternalLink(a, e)) return;
      e.preventDefault();
      navigate(a.href);
    });
    window.addEventListener('popstate', () => navigate(location.href, false));
  }

  function setSidebar(open) {
    const sb = $('#sidebar');
    sb.classList.toggle('open', open);
    $('#menuBtn').setAttribute('aria-expanded', String(open));
    let scrim = $('.scrim');
    if (open && !scrim) {
      scrim = document.createElement('div');
      scrim.className = 'scrim';
      scrim.addEventListener('click', () => setSidebar(false));
      document.body.appendChild(scrim);
    } else if (!open && scrim) scrim.remove();
  }

  document.addEventListener('DOMContentLoaded', init);

  return {
    $, $$, icon, esc, api, changed, onChanged, onLeave, toast, openModal, closeModal, confirmDialog,
    fmtDate, fmtShortDate, fmtTime, fmtDateTime, fmtRange, fmtDuration, relDays, isoLocal, isoLocalDT, toDate,
    statusBadge, priorityBadge, deadlineBadge, avatar, person, empty, options,
    openTaskForm, deleteTask, setTaskStatus, openTaskDetail, openProjectForm, deleteProject, openMemberForm, deleteMember,
  };
})();
