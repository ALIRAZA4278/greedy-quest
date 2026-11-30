"""
activity_selection.py - Activity Selection Problem (Greedy Algorithm)
=====================================================================

TaskFlow - Design and Analysis of Algorithms project.

This file contains ONLY the Greedy Algorithm. It knows nothing about
projects, deadlines, priorities or the database. TaskFlow's schedule
optimizer (schedule_optimizer.py) converts tasks into activities and
calls `activity_selection()` from here.

Run it on its own to see a demonstration:

    python algorithm/activity_selection.py

Problem
-------
Given n activities, each with a fixed start time and finish time, choose
the LARGEST possible set of activities such that no two overlap
(one person can only work on one task at a time).

Greedy choice
-------------
Always pick the compatible activity that FINISHES EARLIEST. Finishing early
leaves the most remaining time for everything after it.

Compatibility rule:   next.start >= last_selected.finish
(a task may start exactly when the previous one finishes)

Complexity
----------
  Sorting by finish time ...... O(n log n)
  One scan of the activities .. O(n)
  Overall time ................ O(n log n)
  Space ....................... O(n)  (sorted list + selected/rejected lists)

What it does NOT do
-------------------
It maximises the NUMBER of non-overlapping fixed-time activities. It does
not weigh priorities, durations or deadlines; those are outside the
classic Activity Selection Problem.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Callable


def default_format(value: Any) -> str:
    """Readable time for decision messages (datetimes or plain numbers)."""
    if isinstance(value, datetime):
        return value.strftime("%a %d %b %H:%M")
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def activities_overlap(a: dict, b: dict) -> bool:
    """True when two activities share time. Touching end-to-start is allowed."""
    return a["start"] < b["finish"] and b["start"] < a["finish"]


def sort_by_finish_time(activities: list[dict]) -> list[dict]:
    """Step 2: sort by finish time, ascending. Timsort: O(n log n), stable."""
    return sorted(activities, key=lambda activity: activity["finish"])


def activity_selection(activities: list[dict], fmt: Callable[[Any], str] = default_format) -> dict:
    """
    Greedy Activity Selection.

    Each activity is a dict with at least:  id, start, finish
    (an optional "label" is used in the explanation messages).
    start/finish may be numbers or datetime objects - anything comparable.

    Steps
      1. Take the list of activities.
      2. Sort the activities by finish time.
      3. Select the first activity (earliest finish).
      4. Check the remaining activities one by one.
      5. Select an activity if start >= finish of the last selected activity,
         otherwise reject it because it overlaps.
      6. Return the selected activities.

    Returns
      sorted   - activities in finish-time order
      selected - chosen activities (maximum compatible set)
      rejected - skipped activities
      count    - len(selected)
      steps    - one record per examined activity with the decision and reason
    """
    if not activities:                                   # Step 1
        return {"sorted": [], "selected": [], "rejected": [], "count": 0, "steps": []}

    ordered = sort_by_finish_time(activities)            # Step 2 - O(n log n)

    selected: list[dict] = []
    rejected: list[dict] = []
    steps: list[dict] = []
    last: dict | None = None                             # last selected activity

    for position, activity in enumerate(ordered, start=1):   # Steps 3-5 - O(n)
        name = activity.get("label") or str(activity["id"])
        if last is None:
            decision = "selected"
            reason = (f"{name} is selected first because it has the earliest finish time "
                      f"({fmt(activity['finish'])}).")
        elif activity["start"] >= last["finish"]:
            decision = "selected"
            last_name = last.get("label") or str(last["id"])
            reason = (f"{name} is selected: it starts at {fmt(activity['start'])}, at or after "
                      f"{last_name} finishes ({fmt(last['finish'])}).")
        else:
            decision = "rejected"
            last_name = last.get("label") or str(last["id"])
            reason = (f"{name} is rejected: it starts at {fmt(activity['start'])}, before "
                      f"{last_name} finishes at {fmt(last['finish'])}, so they overlap.")

        steps.append({
            "step": position,
            "id": activity["id"],
            "decision": decision,
            "reason": reason,
            "compared_with": None if last is None else last["id"],
            "last_finish_before": None if last is None else last["finish"],
        })

        if decision == "selected":
            selected.append(activity)
            last = activity
        else:
            rejected.append(activity)

        steps[-1]["last_finish_after"] = last["finish"]

    return {                                             # Step 6
        "sorted": ordered,
        "selected": selected,
        "rejected": rejected,
        "count": len(selected),
        "steps": steps,
    }


def _demo() -> None:
    # Classic textbook example (Cormen et al., Introduction to Algorithms)
    data = [(1, 4), (3, 5), (0, 6), (5, 7), (3, 9), (5, 9),
            (6, 10), (8, 11), (8, 12), (2, 14), (12, 16)]
    activities = [{"id": f"A{i}", "start": s, "finish": f} for i, (s, f) in enumerate(data, 1)]

    result = activity_selection(activities)
    print("Activity Selection - Greedy Algorithm\n")
    print("Sorted by finish time:",
          ", ".join(f"{a['id']}({a['start']}-{a['finish']})" for a in result["sorted"]))
    print()
    for step in result["steps"]:
        tag = "SELECT" if step["decision"] == "selected" else "reject"
        print(f"{step['step']:>3}. [{tag}] {step['reason']}")
    print(f"\nMaximum non-overlapping activities: {result['count']} -> "
          f"{', '.join(a['id'] for a in result['selected'])}")
    print("Time complexity O(n log n), space O(n)")


if __name__ == "__main__":
    _demo()
