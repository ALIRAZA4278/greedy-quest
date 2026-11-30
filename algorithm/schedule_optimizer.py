"""
schedule_optimizer.py - Applies the Activity Selection algorithm to TaskFlow tasks.

Responsibilities
  * convert tasks (from the database) into activities (start, finish)
  * deadline modes:
      - hard:     tasks that cannot finish by their deadline are removed
                  BEFORE the greedy algorithm runs (marked "infeasible")
      - flexible: every task goes to the algorithm; deadline problems only
                  produce warnings
  * optimise each team member separately (one person = one timeline)
  * explain every selection/rejection and compute summary metrics

Priority is informational only. Neither priority nor deadline changes the
order used by the greedy algorithm, which is always finish time.
"""

from __future__ import annotations

from datetime import datetime

from .activity_selection import activity_selection, default_format

MODES = ("flexible", "hard")


def parse_dt(value) -> datetime | None:
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        return value
    return datetime.fromisoformat(str(value))


def _task_view(task: dict) -> dict:
    """Public representation of a task inside an optimisation result."""
    return {
        "id": task["id"],
        "name": task["name"],
        "project_id": task.get("project_id"),
        "project_name": task.get("project_name"),
        "start_time": task["start_time"],
        "finish_time": task["finish_time"],
        "deadline": task.get("deadline"),
        "priority": task.get("priority"),
        "status": task.get("status"),
    }


def optimize_member_schedule(tasks: list[dict], mode: str = "flexible") -> dict:
    """
    Optimise ONE person's tasks.

    Returns submitted/selected/rejected counts, the selected tasks in order,
    the rejected tasks with reasons, deadline warnings, the algorithm steps
    and an efficiency score.
    """
    if mode not in MODES:
        raise ValueError(f"mode must be one of {MODES}")

    infeasible, candidates, warnings = [], [], []
    for task in tasks:
        start, finish, deadline = (parse_dt(task["start_time"]), parse_dt(task["finish_time"]),
                                   parse_dt(task.get("deadline")))
        misses_deadline = deadline is not None and finish > deadline
        if misses_deadline and mode == "hard":
            infeasible.append({
                **_task_view(task),
                "reason_type": "deadline",
                "reason": (f"Excluded in hard deadline mode: it finishes at {default_format(finish)}, "
                           f"after its deadline {default_format(deadline)}."),
            })
            continue
        if misses_deadline:
            warnings.append({
                "task_id": task["id"],
                "message": (f"{task['name']} finishes at {default_format(finish)}, after its deadline "
                            f"{default_format(deadline)}."),
            })
        candidates.append({"id": task["id"], "label": task["name"], "start": start,
                           "finish": finish, "task": task})

    result = activity_selection(candidates)
    reasons = {step["id"]: step for step in result["steps"]}

    selected = [{**_task_view(a["task"]), "order": i,
                 "reason": reasons[a["id"]]["reason"]}
                for i, a in enumerate(result["selected"], start=1)]
    by_id = {a["id"]: a for a in candidates}
    rejected_overlap = []
    for a in result["rejected"]:
        step = reasons[a["id"]]
        blocker = by_id.get(step["compared_with"])
        rejected_overlap.append({
            **_task_view(a["task"]),
            "reason_type": "overlap",
            "reason": step["reason"],
            "conflicts_with": None if blocker is None else {"id": blocker["id"], "name": blocker["label"]},
        })

    submitted = len(tasks)
    chosen = len(selected)
    busy_minutes = sum((a["finish"] - a["start"]).total_seconds() / 60 for a in result["selected"])
    if result["selected"]:
        window = (result["selected"][-1]["finish"] - result["selected"][0]["start"]).total_seconds() / 60
    else:
        window = 0

    trace = [{
        "step": s["step"],
        "task_id": s["id"],
        "task_name": by_id[s["id"]]["label"],
        "start_time": by_id[s["id"]]["task"]["start_time"],
        "finish_time": by_id[s["id"]]["task"]["finish_time"],
        "decision": s["decision"],
        "reason": s["reason"],
    } for s in result["steps"]]

    return {
        "mode": mode,
        "submitted": submitted,
        "considered": len(candidates),
        "selected_count": chosen,
        "rejected_count": submitted - chosen,
        "efficiency": round(100 * chosen / submitted, 1) if submitted else 0.0,
        "selected_hours": round(busy_minutes / 60, 2),
        "utilization": round(100 * busy_minutes / window, 1) if window else 0.0,
        "selected": selected,
        "rejected": infeasible + rejected_overlap,
        "warnings": warnings,
        "trace": trace,
    }
