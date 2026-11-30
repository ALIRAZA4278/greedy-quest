"""api.py - TaskFlow JSON API (Flask Blueprint mounted at /api)."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from pathlib import Path

from flask import Blueprint, jsonify, request

from algorithm.activity_selection import activity_selection
from algorithm.schedule_optimizer import MODES, optimize_member_schedule

from . import seed as seed_module
from .db import get_db, log_activity, query, query_one
from .validation import STATUSES, validate_member, validate_project, validate_task

api = Blueprint("api", __name__, url_prefix="/api")

TASK_SELECT = """
    SELECT t.*, p.name AS project_name,
           a.member_id, m.name AS member_name, m.color AS member_color, m.role AS member_role
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    LEFT JOIN task_assignments a ON a.task_id = t.id
    LEFT JOIN team_members m ON m.id = a.member_id
"""

SORTS = {
    "start_time": "t.start_time", "finish_time": "t.finish_time", "deadline": "t.deadline",
    "name": "t.name COLLATE NOCASE", "status": "t.status", "created_at": "t.created_at",
    "priority": "CASE t.priority WHEN 'High' THEN 3 WHEN 'Medium' THEN 2 ELSE 1 END",
    "project": "p.name COLLATE NOCASE",
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def body() -> dict:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def error(message: str, status: int = 400, errors: dict | None = None):
    payload = {"error": message}
    if errors:
        payload["errors"] = errors
    return jsonify(payload), status


def now_str() -> str:
    return datetime.now().strftime("%Y-%m-%dT%H:%M")


def deadline_state(task: dict, now: datetime | None = None) -> str:
    """completed | overdue | today | upcoming (next 7 days) | later"""
    now = now or datetime.now()
    if task["status"] == "Completed":
        return "completed"
    deadline = datetime.fromisoformat(task["deadline"])
    if deadline < now:
        return "overdue"
    if deadline.date() == now.date():
        return "today"
    if deadline <= now + timedelta(days=7):
        return "upcoming"
    return "later"


def decorate(tasks: list[dict]) -> list[dict]:
    now = datetime.now()
    for t in tasks:
        t["deadline_state"] = deadline_state(t, now)
        start, finish = datetime.fromisoformat(t["start_time"]), datetime.fromisoformat(t["finish_time"])
        t["duration_minutes"] = int((finish - start).total_seconds() // 60)
        t["misses_deadline"] = finish > datetime.fromisoformat(t["deadline"])
    return tasks


def project_exists(pid: int) -> bool:
    return query_one("SELECT 1 FROM projects WHERE id = ?", (pid,)) is not None


def member_exists(mid: int) -> bool:
    return query_one("SELECT 1 FROM team_members WHERE id = ?", (mid,)) is not None


def get_task(task_id: int) -> dict | None:
    task = query_one(TASK_SELECT + " WHERE t.id = ?", (task_id,))
    return decorate([task])[0] if task else None


def project_stats_sql(where: str = "") -> str:
    return f"""
        SELECT p.*,
               COUNT(t.id) AS task_count,
               SUM(CASE WHEN t.status = 'Completed' THEN 1 ELSE 0 END) AS completed_count,
               SUM(CASE WHEN t.status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress_count,
               SUM(CASE WHEN t.status != 'Completed' AND t.deadline < :now THEN 1 ELSE 0 END) AS overdue_count,
               COUNT(DISTINCT a.member_id) AS member_count
        FROM projects p
        LEFT JOIN tasks t ON t.project_id = p.id
        LEFT JOIN task_assignments a ON a.task_id = t.id
        {where}
        GROUP BY p.id
    """


def with_progress(project: dict) -> dict:
    total = project.get("task_count") or 0
    done = project.get("completed_count") or 0
    project["completed_count"] = done
    project["in_progress_count"] = project.get("in_progress_count") or 0
    project["overdue_count"] = project.get("overdue_count") or 0
    project["progress"] = round(100 * done / total) if total else 0
    project["days_left"] = (date.fromisoformat(project["deadline"]) - date.today()).days
    return project


# ---------------------------------------------------------------------------
# Dashboard & notifications
# ---------------------------------------------------------------------------

@api.get("/dashboard")
def dashboard():
    now = now_str()
    week = (datetime.now() + timedelta(days=7)).strftime("%Y-%m-%dT%H:%M")
    counts = query_one("""
        SELECT
          (SELECT COUNT(*) FROM projects) AS projects,
          (SELECT COUNT(*) FROM tasks) AS tasks,
          (SELECT COUNT(*) FROM tasks WHERE status = 'Completed') AS completed,
          (SELECT COUNT(*) FROM tasks WHERE status = 'Pending') AS pending,
          (SELECT COUNT(*) FROM tasks WHERE status = 'In Progress') AS in_progress,
          (SELECT COUNT(*) FROM tasks WHERE status != 'Completed' AND deadline < :now) AS overdue,
          (SELECT COUNT(*) FROM tasks WHERE status != 'Completed' AND deadline >= :now AND deadline <= :week) AS upcoming,
          (SELECT COUNT(*) FROM team_members) AS members
    """, {"now": now, "week": week})

    opt = query_one("""
        SELECT COUNT(*) AS runs, ROUND(AVG(efficiency), 1) AS avg_efficiency,
               COALESCE(SUM(selected), 0) AS tasks_selected, COALESCE(SUM(rejected), 0) AS tasks_rejected,
               MAX(created_at) AS last_run
        FROM optimization_runs
    """)

    upcoming = decorate(query(TASK_SELECT + """
        WHERE t.status != 'Completed' AND t.deadline >= :now
        ORDER BY t.deadline LIMIT 6""", {"now": now}))
    overdue = decorate(query(TASK_SELECT + """
        WHERE t.status != 'Completed' AND t.deadline < :now
        ORDER BY t.deadline LIMIT 5""", {"now": now}))
    projects = [with_progress(p) for p in query(project_stats_sql() + " ORDER BY p.created_at DESC, p.id DESC LIMIT 4", {"now": now})]
    per_project = [with_progress(p) for p in query(project_stats_sql() + " ORDER BY p.name", {"now": now})]
    activity = query("SELECT * FROM activity_log ORDER BY id DESC LIMIT 8")

    return jsonify({
        "counts": counts,
        "optimization": opt,
        "upcoming": upcoming,
        "overdue": overdue,
        "recent_projects": projects,
        "chart_status": {"Pending": counts["pending"], "In Progress": counts["in_progress"],
                         "Completed": counts["completed"]},
        "chart_projects": [{"name": p["name"], "completed": p["completed_count"],
                            "open": p["task_count"] - p["completed_count"]} for p in per_project],
        "activity": activity,
    })


@api.get("/notifications")
def notifications():
    now = datetime.now()
    end_of_day = now.replace(hour=23, minute=59).strftime("%Y-%m-%dT%H:%M")
    overdue = decorate(query(TASK_SELECT + " WHERE t.status != 'Completed' AND t.deadline < ? ORDER BY t.deadline",
                             (now_str(),)))
    today = decorate(query(TASK_SELECT + """ WHERE t.status != 'Completed' AND t.deadline >= ? AND t.deadline <= ?
                                            ORDER BY t.deadline""", (now_str(), end_of_day)))
    return jsonify({"overdue": overdue, "due_today": today, "count": len(overdue) + len(today)})


# ---------------------------------------------------------------------------
# Team members
# ---------------------------------------------------------------------------

@api.get("/members")
def list_members():
    members = query("""
        SELECT m.*, COUNT(a.task_id) AS task_count,
               SUM(CASE WHEN t.status != 'Completed' THEN 1 ELSE 0 END) AS open_count
        FROM team_members m
        LEFT JOIN task_assignments a ON a.member_id = m.id
        LEFT JOIN tasks t ON t.id = a.task_id
        GROUP BY m.id ORDER BY m.name COLLATE NOCASE
    """)
    for m in members:
        m["open_count"] = m["open_count"] or 0
    return jsonify(members)


@api.post("/members")
def create_member():
    clean, errors = validate_member(body())
    if errors:
        return error("Please fix the highlighted fields.", 400, errors)
    db = get_db()
    cur = db.execute("INSERT INTO team_members (name, role, email, color) VALUES (:name, :role, :email, :color)", clean)
    log_activity("create", "member", f"Team member \"{clean['name']}\" was added.")
    db.commit()
    return jsonify(query_one("SELECT * FROM team_members WHERE id = ?", (cur.lastrowid,))), 201


@api.put("/members/<int:member_id>")
def update_member(member_id):
    if not member_exists(member_id):
        return error("Team member not found.", 404)
    clean, errors = validate_member(body())
    if errors:
        return error("Please fix the highlighted fields.", 400, errors)
    db = get_db()
    db.execute("UPDATE team_members SET name=:name, role=:role, email=:email, color=:color WHERE id=:id",
               {**clean, "id": member_id})
    log_activity("update", "member", f"Team member \"{clean['name']}\" was updated.")
    db.commit()
    return jsonify(query_one("SELECT * FROM team_members WHERE id = ?", (member_id,)))


@api.delete("/members/<int:member_id>")
def delete_member(member_id):
    member = query_one("SELECT * FROM team_members WHERE id = ?", (member_id,))
    if not member:
        return error("Team member not found.", 404)
    db = get_db()
    db.execute("DELETE FROM team_members WHERE id = ?", (member_id,))
    log_activity("delete", "member", f"Team member \"{member['name']}\" was removed; their tasks are now unassigned.")
    db.commit()
    return jsonify({"deleted": member_id})


# ---------------------------------------------------------------------------
# Projects
# ---------------------------------------------------------------------------

@api.get("/projects")
def list_projects():
    search = (request.args.get("search") or "").strip()
    where = "WHERE p.name LIKE :q OR p.description LIKE :q" if search else ""
    projects = query(project_stats_sql(where) + " ORDER BY p.deadline",
                     {"now": now_str(), "q": f"%{search}%"})
    return jsonify([with_progress(p) for p in projects])


@api.get("/projects/<int:project_id>")
def get_project(project_id):
    project = query_one(project_stats_sql("WHERE p.id = :id"), {"now": now_str(), "id": project_id})
    if not project:
        return error("Project not found.", 404)
    project = with_progress(project)
    project["tasks"] = decorate(query(TASK_SELECT + " WHERE t.project_id = ? ORDER BY t.start_time", (project_id,)))
    project["members"] = query("""
        SELECT m.id, m.name, m.color, m.role, COUNT(*) AS task_count
        FROM task_assignments a JOIN tasks t ON t.id = a.task_id JOIN team_members m ON m.id = a.member_id
        WHERE t.project_id = ? GROUP BY m.id ORDER BY m.name""", (project_id,))
    return jsonify(project)


@api.post("/projects")
def create_project():
    clean, errors = validate_project(body())
    if errors:
        return error("Please fix the highlighted fields.", 400, errors)
    db = get_db()
    cur = db.execute("INSERT INTO projects (name, description, start_date, deadline) "
                     "VALUES (:name, :description, :start_date, :deadline)", clean)
    log_activity("create", "project", f"Project \"{clean['name']}\" was created.")
    db.commit()
    return jsonify({"id": cur.lastrowid, **clean}), 201


@api.put("/projects/<int:project_id>")
def update_project(project_id):
    if not project_exists(project_id):
        return error("Project not found.", 404)
    clean, errors = validate_project(body())
    if errors:
        return error("Please fix the highlighted fields.", 400, errors)
    db = get_db()
    db.execute("UPDATE projects SET name=:name, description=:description, start_date=:start_date, "
               "deadline=:deadline WHERE id=:id", {**clean, "id": project_id})
    log_activity("update", "project", f"Project \"{clean['name']}\" was updated.")
    db.commit()
    return jsonify({"id": project_id, **clean})


@api.delete("/projects/<int:project_id>")
def delete_project(project_id):
    project = query_one("SELECT p.*, (SELECT COUNT(*) FROM tasks WHERE project_id = p.id) AS task_count "
                        "FROM projects p WHERE p.id = ?", (project_id,))
    if not project:
        return error("Project not found.", 404)
    db = get_db()
    db.execute("DELETE FROM projects WHERE id = ?", (project_id,))
    log_activity("delete", "project",
                 f"Project \"{project['name']}\" and its {project['task_count']} task(s) were deleted.")
    db.commit()
    return jsonify({"deleted": project_id})


# ---------------------------------------------------------------------------
# Tasks
# ---------------------------------------------------------------------------

@api.get("/tasks")
def list_tasks():
    args = request.args
    where, params = [], {}
    if args.get("search"):
        where.append("(t.name LIKE :q OR t.description LIKE :q OR p.name LIKE :q OR m.name LIKE :q)")
        params["q"] = f"%{args['search'].strip()}%"
    if args.get("project_id"):
        where.append("t.project_id = :project_id")
        params["project_id"] = args["project_id"]
    if args.get("member_id") == "unassigned":
        where.append("a.member_id IS NULL")
    elif args.get("member_id"):
        where.append("a.member_id = :member_id")
        params["member_id"] = args["member_id"]
    if args.get("priority"):
        where.append("t.priority = :priority")
        params["priority"] = args["priority"]
    if args.get("status") == "overdue":
        where.append("t.status != 'Completed' AND t.deadline < :now")
        params["now"] = now_str()
    elif args.get("status"):
        where.append("t.status = :status")
        params["status"] = args["status"]

    sort = SORTS.get(args.get("sort", "start_time"), SORTS["start_time"])
    order = "DESC" if args.get("order") == "desc" else "ASC"
    sql = TASK_SELECT + (" WHERE " + " AND ".join(where) if where else "") + f" ORDER BY {sort} {order}, t.id"
    return jsonify(decorate(query(sql, params)))


@api.get("/tasks/<int:task_id>")
def read_task(task_id):
    task = get_task(task_id)
    return jsonify(task) if task else error("Task not found.", 404)


def _save_assignment(db, task_id: int, member_id: int | None) -> None:
    db.execute("DELETE FROM task_assignments WHERE task_id = ?", (task_id,))
    if member_id is not None:
        db.execute("INSERT INTO task_assignments (task_id, member_id) VALUES (?, ?)", (task_id, member_id))


@api.post("/tasks")
def create_task():
    clean, errors = validate_task(body(), project_exists, member_exists)
    if errors:
        return error("Please fix the highlighted fields.", 400, errors)
    db = get_db()
    cur = db.execute("""INSERT INTO tasks (project_id, name, description, start_time, finish_time, deadline, priority, status)
                        VALUES (:project_id, :name, :description, :start_time, :finish_time, :deadline, :priority, :status)""",
                     clean)
    _save_assignment(db, cur.lastrowid, clean["member_id"])
    log_activity("create", "task", f"Task \"{clean['name']}\" was created.")
    db.commit()
    return jsonify(get_task(cur.lastrowid)), 201


@api.put("/tasks/<int:task_id>")
def update_task(task_id):
    if not get_task(task_id):
        return error("Task not found.", 404)
    clean, errors = validate_task(body(), project_exists, member_exists)
    if errors:
        return error("Please fix the highlighted fields.", 400, errors)
    db = get_db()
    db.execute("""UPDATE tasks SET project_id=:project_id, name=:name, description=:description,
                  start_time=:start_time, finish_time=:finish_time, deadline=:deadline, priority=:priority,
                  status=:status, updated_at=strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime') WHERE id=:id""",
               {**clean, "id": task_id})
    _save_assignment(db, task_id, clean["member_id"])
    log_activity("update", "task", f"Task \"{clean['name']}\" was updated.")
    db.commit()
    return jsonify(get_task(task_id))


@api.patch("/tasks/<int:task_id>/status")
def update_task_status(task_id):
    task = get_task(task_id)
    if not task:
        return error("Task not found.", 404)
    status = body().get("status")
    if status not in STATUSES:
        return error("Status must be Pending, In Progress or Completed.")
    db = get_db()
    db.execute("UPDATE tasks SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%S', 'now', 'localtime') "
               "WHERE id = ?", (status, task_id))
    log_activity("status", "task", f"Task \"{task['name']}\" was marked {status}.")
    db.commit()
    return jsonify(get_task(task_id))


@api.delete("/tasks/<int:task_id>")
def delete_task(task_id):
    task = get_task(task_id)
    if not task:
        return error("Task not found.", 404)
    db = get_db()
    db.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
    log_activity("delete", "task", f"Task \"{task['name']}\" was deleted.")
    db.commit()
    return jsonify({"deleted": task_id})


# ---------------------------------------------------------------------------
# Calendar
# ---------------------------------------------------------------------------

@api.get("/calendar")
def calendar():
    """Tasks whose deadline falls in [start, end] plus the summary lists."""
    try:
        start = date.fromisoformat(request.args.get("start", ""))
        end = date.fromisoformat(request.args.get("end", ""))
    except ValueError:
        today = date.today()
        start, end = today.replace(day=1), today.replace(day=1) + timedelta(days=41)
    tasks = decorate(query(TASK_SELECT + " WHERE t.deadline >= ? AND t.deadline < ? ORDER BY t.deadline",
                           (start.isoformat(), (end + timedelta(days=1)).isoformat())))
    everything = decorate(query(TASK_SELECT + " ORDER BY t.deadline"))
    summary = {key: [t for t in everything if t["deadline_state"] == key]
               for key in ("today", "upcoming", "overdue", "completed")}
    summary["completed"] = summary["completed"][-8:][::-1]
    return jsonify({"tasks": tasks, "summary": summary})


# ---------------------------------------------------------------------------
# Schedule optimizer
# ---------------------------------------------------------------------------

def _eligible_tasks(project_id, member_id, include_completed: bool) -> list[dict]:
    where, params = ["a.member_id IS NOT NULL"], []
    if project_id not in (None, "", "all"):
        where.append("t.project_id = ?")
        params.append(int(project_id))
    if member_id not in (None, "", "all"):
        where.append("a.member_id = ?")
        params.append(int(member_id))
    if not include_completed:
        where.append("t.status != 'Completed'")
    return decorate(query(TASK_SELECT + " WHERE " + " AND ".join(where) + " ORDER BY m.name, t.start_time", params))


def _parse_selector(value, exists, label):
    if value in (None, "", "all"):
        return "all", None
    try:
        value = int(value)
    except (TypeError, ValueError):
        return None, f"Invalid {label}."
    return (value, None) if exists(value) else (None, f"The selected {label} does not exist.")


@api.get("/optimizer/tasks")
def optimizer_tasks():
    project_id, err1 = _parse_selector(request.args.get("project_id"), project_exists, "project")
    member_id, err2 = _parse_selector(request.args.get("member_id"), member_exists, "team member")
    if err1 or err2:
        return error(err1 or err2)
    include_completed = request.args.get("include_completed") == "1"
    return jsonify(_eligible_tasks(project_id, member_id, include_completed))


@api.post("/optimize")
def optimize():
    data = body()
    project_id, err1 = _parse_selector(data.get("project_id"), project_exists, "project")
    member_id, err2 = _parse_selector(data.get("member_id"), member_exists, "team member")
    if err1 or err2:
        return error(err1 or err2)
    mode = data.get("mode", "flexible")
    if mode not in MODES:
        return error("Mode must be 'flexible' or 'hard'.")
    include_completed = bool(data.get("include_completed"))

    tasks = _eligible_tasks(project_id, member_id, include_completed)

    # Each person has ONE timeline, so tasks are grouped and optimised per member.
    groups: dict[int, list[dict]] = {}
    for t in tasks:
        groups.setdefault(t["member_id"], []).append(t)
    if member_id != "all":
        groups.setdefault(member_id, [])

    db = get_db()
    results = []
    for mid, member_tasks in groups.items():
        member = query_one("SELECT id, name, role, color FROM team_members WHERE id = ?", (mid,))
        outcome = optimize_member_schedule(member_tasks, mode)
        results.append({"member": member, **outcome})
        if outcome["submitted"]:
            db.execute("""INSERT INTO optimization_runs (project_id, member_id, mode, submitted, selected, rejected, efficiency)
                          VALUES (?, ?, ?, ?, ?, ?, ?)""",
                       (None if project_id == "all" else project_id, mid, mode, outcome["submitted"],
                        outcome["selected_count"], outcome["rejected_count"], outcome["efficiency"]))
    results.sort(key=lambda r: r["member"]["name"])

    total_submitted = sum(r["submitted"] for r in results)
    total_selected = sum(r["selected_count"] for r in results)
    if total_submitted:
        scope = "all projects" if project_id == "all" else query_one(
            "SELECT name FROM projects WHERE id = ?", (project_id,))["name"]
        who = "every team member" if member_id == "all" else results[0]["member"]["name"]
        log_activity("optimize", "schedule",
                     f"Schedule optimized for {who} ({scope}, {mode} mode): "
                     f"{total_selected} of {total_submitted} tasks selected.")
    db.commit()

    unassigned = query_one("SELECT COUNT(*) AS n FROM tasks t LEFT JOIN task_assignments a ON a.task_id = t.id "
                           "WHERE a.member_id IS NULL" + ("" if project_id == "all" else " AND t.project_id = ?")
                           + ("" if include_completed else " AND t.status != 'Completed'"),
                           () if project_id == "all" else (project_id,))["n"]

    return jsonify({
        "mode": mode,
        "project_id": project_id,
        "member_id": member_id,
        "results": results,
        "totals": {
            "submitted": total_submitted,
            "selected": total_selected,
            "rejected": total_submitted - total_selected,
            "efficiency": round(100 * total_selected / total_submitted, 1) if total_submitted else 0.0,
        },
        "unassigned_excluded": unassigned,
    })


@api.get("/optimizer/history")
def optimizer_history():
    return jsonify(query("""
        SELECT r.*, p.name AS project_name, m.name AS member_name
        FROM optimization_runs r
        LEFT JOIN projects p ON p.id = r.project_id
        LEFT JOIN team_members m ON m.id = r.member_id
        ORDER BY r.id DESC LIMIT 10"""))


# ---------------------------------------------------------------------------
# Algorithm analysis
# ---------------------------------------------------------------------------

def _parse_time(value):
    if isinstance(value, bool):
        raise ValueError
    if isinstance(value, (int, float)):
        return value
    text = str(value).strip()
    try:
        return float(text) if "." in text else int(text)
    except ValueError:
        return datetime.fromisoformat(text)


@api.post("/algorithm/trace")
def algorithm_trace():
    raw = body().get("activities")
    if not isinstance(raw, list) or not raw:
        return error("Provide a non-empty list of activities.")
    if len(raw) > 60:
        return error("At most 60 activities are allowed.")
    activities, seen = [], set()
    for i, item in enumerate(raw, start=1):
        if not isinstance(item, dict):
            return error(f"Activity #{i} must be an object.")
        aid = str(item.get("id") or f"A{i}")
        if aid in seen:
            return error(f"Duplicate activity id '{aid}'.")
        seen.add(aid)
        try:
            start, finish = _parse_time(item.get("start")), _parse_time(item.get("finish"))
            if type(start) is not type(finish) and not (isinstance(start, (int, float)) and isinstance(finish, (int, float))):
                raise TypeError
            valid = finish > start
        except (ValueError, TypeError):
            return error(f"Activity {aid}: start and finish must both be numbers or both be date-times.")
        if not valid:
            return error(f"Activity {aid}: finish must be later than start.")
        activities.append({"id": aid, "label": item.get("label") or aid, "start": start, "finish": finish,
                           "raw_start": item.get("start"), "raw_finish": item.get("finish")})

    result = activity_selection(activities)

    def view(a):
        return {"id": a["id"], "label": a["label"], "start": a["raw_start"], "finish": a["raw_finish"]}

    def plain(v):
        return v.strftime("%Y-%m-%dT%H:%M") if isinstance(v, datetime) else v

    return jsonify({
        "sorted": [view(a) for a in result["sorted"]],
        "selected_ids": [a["id"] for a in result["selected"]],
        "rejected_ids": [a["id"] for a in result["rejected"]],
        "count": result["count"],
        "steps": [{**s, "last_finish_before": plain(s["last_finish_before"]),
                   "last_finish_after": plain(s["last_finish_after"])} for s in result["steps"]],
        "complexity": {"time": "O(n log n)", "space": "O(n)", "n": len(activities)},
    })


@api.get("/algorithm/source")
def algorithm_source():
    path = Path(__file__).resolve().parent.parent / "algorithm" / "activity_selection.py"
    return jsonify({"file": "algorithm/activity_selection.py", "source": path.read_text(encoding="utf-8")})


# ---------------------------------------------------------------------------
# Demo data
# ---------------------------------------------------------------------------

@api.post("/reset-demo")
def reset_demo():
    seed_module.reset(get_db())
    return jsonify({"ok": True})


@api.errorhandler(404)
def api_not_found(_e):
    return error("Endpoint not found.", 404)
