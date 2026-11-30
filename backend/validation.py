"""validation.py - Server-side validation for projects, tasks and team members.

Every function returns (clean_data, errors). `errors` maps field -> message
and is empty when the input is valid.
"""

from __future__ import annotations

import re
from datetime import date, datetime

PRIORITIES = ("Low", "Medium", "High")
STATUSES = ("Pending", "In Progress", "Completed")
HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _text(data: dict, field: str, errors: dict, label: str, required=True, max_len=200) -> str:
    value = data.get(field)
    value = "" if value is None else str(value).strip()
    if required and not value:
        errors[field] = f"{label} is required."
    elif len(value) > max_len:
        errors[field] = f"{label} must be at most {max_len} characters."
    return value


def _datetime(data: dict, field: str, errors: dict, label: str) -> datetime | None:
    raw = str(data.get(field) or "").strip()
    if not raw:
        errors[field] = f"{label} is required."
        return None
    try:
        return datetime.fromisoformat(raw).replace(second=0, microsecond=0, tzinfo=None)
    except ValueError:
        errors[field] = f"{label} must be a valid date and time."
        return None


def _date(data: dict, field: str, errors: dict, label: str) -> date | None:
    raw = str(data.get(field) or "").strip()
    if not raw:
        errors[field] = f"{label} is required."
        return None
    try:
        return date.fromisoformat(raw[:10])
    except ValueError:
        errors[field] = f"{label} must be a valid date."
        return None


def _int_or_none(value):
    if value in (None, "", "null"):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return "invalid"


def fmt_dt(value: datetime) -> str:
    return value.strftime("%Y-%m-%dT%H:%M")


def validate_project(data: dict) -> tuple[dict, dict]:
    errors: dict = {}
    name = _text(data, "name", errors, "Project name", max_len=120)
    description = _text(data, "description", errors, "Description", required=False, max_len=2000)
    start = _date(data, "start_date", errors, "Start date")
    deadline = _date(data, "deadline", errors, "Final deadline")
    if start and deadline and deadline < start:
        errors["deadline"] = "Final deadline cannot be before the start date."
    clean = {"name": name, "description": description,
             "start_date": start.isoformat() if start else None,
             "deadline": deadline.isoformat() if deadline else None}
    return clean, errors


def validate_task(data: dict, project_exists, member_exists) -> tuple[dict, dict]:
    errors: dict = {}
    name = _text(data, "name", errors, "Task name", max_len=150)
    description = _text(data, "description", errors, "Description", required=False, max_len=2000)

    project_id = _int_or_none(data.get("project_id"))
    if project_id is None:
        errors["project_id"] = "Please choose a project."
    elif project_id == "invalid" or not project_exists(project_id):
        errors["project_id"] = "The selected project does not exist."

    member_id = _int_or_none(data.get("member_id"))
    if member_id == "invalid" or (member_id is not None and not member_exists(member_id)):
        errors["member_id"] = "The selected team member does not exist."

    start = _datetime(data, "start_time", errors, "Start date and time")
    finish = _datetime(data, "finish_time", errors, "Finish date and time")
    deadline = _datetime(data, "deadline", errors, "Deadline")
    if start and finish and finish <= start:
        errors["finish_time"] = "Finish time must be later than the start time."

    priority = str(data.get("priority") or "Medium")
    if priority not in PRIORITIES:
        errors["priority"] = "Priority must be Low, Medium or High."
    status = str(data.get("status") or "Pending")
    if status not in STATUSES:
        errors["status"] = "Status must be Pending, In Progress or Completed."

    clean = {
        "name": name, "description": description,
        "project_id": project_id if isinstance(project_id, int) else None,
        "member_id": member_id if isinstance(member_id, int) else None,
        "start_time": fmt_dt(start) if start else None,
        "finish_time": fmt_dt(finish) if finish else None,
        "deadline": fmt_dt(deadline) if deadline else None,
        "priority": priority, "status": status,
    }
    return clean, errors


def validate_member(data: dict) -> tuple[dict, dict]:
    errors: dict = {}
    name = _text(data, "name", errors, "Name", max_len=80)
    role = _text(data, "role", errors, "Role", required=False, max_len=80)
    email = _text(data, "email", errors, "Email", required=False, max_len=120)
    if email and not EMAIL.match(email):
        errors["email"] = "Please enter a valid email address."
    color = str(data.get("color") or "#2563eb")
    if not HEX_COLOR.match(color):
        errors["color"] = "Color must look like #2563eb."
    return {"name": name, "role": role, "email": email, "color": color}, errors
