# TaskFlow: Project Scheduling & Optimization System

> **Plan Smarter. Manage Deadlines. Optimize Your Schedule.**

TaskFlow is a web-based project management and scheduling system. Project managers can create projects, organize tasks, monitor deadlines and optimize schedules. Its main feature uses the **Activity Selection Greedy Algorithm** to find the maximum number of non-overlapping tasks for a team member, which helps managers make better use of available time and resources.

Design and Analysis of Algorithms (DAA) university project.

---

## Features

| Page | What it does |
|---|---|
| **Dashboard** | Live counts (projects, tasks, completed, pending, upcoming, overdue), optimization statistics, task-completion and status charts (Chart.js), recent projects, recent activity, upcoming deadlines, quick add buttons |
| **Projects** | Create / edit / delete projects (with confirmation), search, card and table views, progress tracking, project detail page with its tasks and timeline |
| **Tasks** | Create / edit / delete tasks with name, description, project, start and finish time, deadline, assigned member, priority and status. Server-side search, filters (project, member, priority, status, overdue) and sorting. Validation with clear error messages |
| **Schedule Optimizer** ★ | Select a project and a team member, review the eligible tasks, run the greedy algorithm in the Python backend, and see submitted / selected / rejected counts, efficiency, selected tasks, rejected tasks **with reasons**, deadline warnings, a step trace and a visual timeline. Has flexible and hard deadline modes and can optimize every team member separately |
| **Deadlines & Calendar** | Month and week views with color-coded deadlines (overdue, due today, upcoming, completed) and lists for each group |
| **Team** | Add / edit / remove team members. Removing a member unassigns their tasks |
| **Algorithm Analysis** | Steps, pseudocode, complexity analysis, correctness argument, limitations, an interactive step-by-step trace (textbook example, custom numbers or a team member's real tasks) and the Python source |

Other features: a notifications bell for overdue tasks and tasks due today, toasts, empty states, a responsive layout with a collapsible sidebar, and a **Reset sample data** button.

## Technology stack

- **Frontend:** HTML, CSS, vanilla JavaScript, Chart.js
- **Backend:** Python, Flask
- **Database:** SQLite (`database/taskflow.db`, created automatically)
- **Algorithm:** Activity Selection Greedy Algorithm (`algorithm/activity_selection.py`)

## Folder structure

```
taskflow/
├── app.py                        # Flask app: page routes + registers the API
├── requirements.txt
├── algorithm/
│   ├── activity_selection.py     # ★ The greedy algorithm ONLY (runs standalone)
│   └── schedule_optimizer.py     # Tasks → activities, deadline modes, per-member results
├── backend/
│   ├── api.py                    # JSON REST API (/api/...)
│   ├── db.py                     # SQLite connection and helpers
│   ├── seed.py                   # Sample data (dates relative to today)
│   └── validation.py             # Server-side validation
├── database/
│   ├── schema.sql                # Tables and relationships
│   └── taskflow.db               # Created on first run (not committed)
├── templates/                    # Jinja pages (base layout + one per page)
├── static/
│   ├── css/style.css
│   └── js/                       # app.js (shared), timeline.js, one file per page
└── tests/
    └── test_taskflow.py          # Algorithm vs brute force, optimizer and API tests
```

## Database design

| Table | Purpose |
|---|---|
| `projects` | name, description, start_date, deadline |
| `tasks` | project_id → projects (cascade delete), name, description, start_time, finish_time, deadline, priority, status |
| `team_members` | name, role, email, color |
| `task_assignments` | task_id → tasks, member_id → team_members (one member per task) |
| `optimization_runs` | history of optimizer runs (feeds the dashboard) |
| `activity_log` | recent-activity feed |

Constraints such as `CHECK (finish_time > start_time)`, the allowed priority and status values, and foreign keys with `ON DELETE CASCADE` are enforced by SQLite itself.

## Run it in VS Code

1. Install **Python 3.10+** (tick *Add Python to PATH*).
2. Open this folder in VS Code and open a terminal (**Ctrl + `**).
3. Install the dependency:
   ```bash
   pip install -r requirements.txt
   ```
4. Start the app:
   ```bash
   python app.py
   ```
5. The browser opens at **http://127.0.0.1:5000**. On first run the database and sample data are created automatically.

## Live demo (Netlify)

**https://taskflow-daa.netlify.app**

Netlify only hosts static files and cannot run a Flask server, so the online version works differently from `python app.py`:

- `build_static.py` renders every page with the real Flask templates into `dist/` and bundles the Python backend (`app.py`, `backend/`, `algorithm/`, `database/schema.sql`) together with the Flask wheels.
- In the browser, `static/js/pybackend.js` loads **Pyodide** (CPython compiled to WebAssembly), creates the **same Flask app** and uses **SQLite** through Python's `sqlite3`. Every API call goes to Flask's test client instead of over the network.
- The SQLite file is stored in the browser's IndexedDB, so data survives refreshes. Each visitor has their own copy of the data.
- The first visit downloads about 15 MB (Python runtime); later visits are faster.

Deploy again after changes:

```bash
python build_static.py
netlify deploy --prod --dir dist
```

If the GitHub repo is connected to Netlify, `netlify.toml` runs the same build automatically on every push.

## The algorithm

```python
def activity_selection(activities):
    ordered = sorted(activities, key=lambda a: a["finish"])      # O(n log n)
    selected, last = [], None
    for a in ordered:                                           # O(n)
        if last is None or a["start"] >= last["finish"]:
            selected.append(a)          # compatible → select
            last = a
        # else: overlaps the last selected task → reject
    return selected
```

- **Rule:** select a task only if `start ≥ finish of the last selected task`. Tasks that touch end-to-start are allowed.
- **Time:** `O(n log n)` for the sort plus `O(n)` for the scan, so `O(n log n)` overall. **Space:** `O(n)`.
- **One person, one timeline:** each team member's tasks are optimized separately.
- **Deadline modes:** *hard* removes tasks that finish after their deadline before the algorithm runs. *Flexible* keeps them and shows warnings.
- **Priority is informational.** Neither priority nor deadline changes the finish-time order.
- **What it does not do:** it maximizes the *number* of fixed-time, non-overlapping tasks. It does not weigh priority or value (that would be Weighted Interval Scheduling) and it does not move tasks to new times.

Demonstrate it without the website:

```bash
python algorithm/activity_selection.py
```

## Tests

```bash
python -m unittest discover tests -v
```

21 tests. The greedy result is compared with an exhaustive brute-force search on 300 random inputs. The tests also cover both deadline modes, per-member optimization, CRUD, validation, filters, cascading deletes and every page route.

## API overview

| Method | Endpoint |
|---|---|
| GET | `/api/dashboard`, `/api/notifications`, `/api/calendar?start=&end=` |
| GET / POST | `/api/projects` · GET / PUT / DELETE `/api/projects/<id>` |
| GET / POST | `/api/tasks?search=&project_id=&member_id=&priority=&status=&sort=&order=` · GET / PUT / DELETE `/api/tasks/<id>` · PATCH `/api/tasks/<id>/status` |
| GET / POST | `/api/members` · PUT / DELETE `/api/members/<id>` |
| GET | `/api/optimizer/tasks?project_id=&member_id=` (eligible tasks) |
| POST | `/api/optimize` `{project_id, member_id, mode: "flexible" \| "hard", include_completed}` |
| GET | `/api/optimizer/history` |
| POST | `/api/algorithm/trace` `{activities: [{id, start, finish}]}` · GET `/api/algorithm/source` |
| POST | `/api/reset-demo` |
