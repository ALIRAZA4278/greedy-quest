"""
TaskFlow tests:  python -m unittest discover tests -v

* The greedy algorithm is checked against an exhaustive brute-force search
  (used only here, as an independent checker).
* The schedule optimizer's deadline modes and per-member separation.
* The JSON API: CRUD, validation, filters and optimization.
"""

import itertools
import os
import random
import shutil
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from algorithm.activity_selection import activities_overlap, activity_selection  # noqa: E402
from algorithm.schedule_optimizer import optimize_member_schedule  # noqa: E402


def brute_force(acts):
    for size in range(len(acts), 0, -1):
        for combo in itertools.combinations(acts, size):
            if not any(activities_overlap(a, b) for a, b in itertools.combinations(combo, 2)):
                return size
    return 0


class GreedyAlgorithm(unittest.TestCase):
    def test_textbook_example(self):
        data = [(1, 4), (3, 5), (0, 6), (5, 7), (3, 9), (5, 9), (6, 10), (8, 11), (8, 12), (2, 14), (12, 16)]
        acts = [{"id": f"A{i}", "start": s, "finish": f} for i, (s, f) in enumerate(data, 1)]
        result = activity_selection(acts)
        self.assertEqual([a["id"] for a in result["selected"]], ["A1", "A4", "A8", "A11"])
        self.assertEqual(len(result["steps"]), 11)

    def test_sorted_by_finish_and_touching_allowed(self):
        acts = [{"id": "a", "start": 3, "finish": 5}, {"id": "b", "start": 1, "finish": 3}, {"id": "c", "start": 5, "finish": 7}]
        result = activity_selection(acts)
        self.assertEqual([a["id"] for a in result["sorted"]], ["b", "a", "c"])
        self.assertEqual(result["count"], 3)

    def test_matches_brute_force(self):
        rng = random.Random(42)
        for _ in range(300):
            acts = []
            for i in range(rng.randint(1, 10)):
                s = rng.randint(0, 20)
                acts.append({"id": i, "start": s, "finish": s + rng.randint(1, 7)})
            result = activity_selection(acts)
            self.assertEqual(result["count"], brute_force(acts))
            sel = result["selected"]
            self.assertFalse(any(activities_overlap(a, b) for a, b in itertools.combinations(sel, 2)))

    def test_works_with_datetimes(self):
        base = datetime(2026, 1, 1, 9)
        acts = [{"id": 1, "start": base, "finish": base + timedelta(hours=2)},
                {"id": 2, "start": base + timedelta(hours=1), "finish": base + timedelta(hours=3)},
                {"id": 3, "start": base + timedelta(hours=2), "finish": base + timedelta(hours=4)}]
        self.assertEqual([a["id"] for a in activity_selection(acts)["selected"]], [1, 3])

    def test_empty(self):
        self.assertEqual(activity_selection([])["count"], 0)


def task(tid, start, finish, deadline, name=None):
    return {"id": tid, "name": name or f"T{tid}", "start_time": start, "finish_time": finish, "deadline": deadline,
            "priority": "Medium", "status": "Pending"}


class Optimizer(unittest.TestCase):
    def setUp(self):
        self.tasks = [
            task(1, "2026-01-01T09:00", "2026-01-01T11:00", "2026-01-01T12:00"),
            task(2, "2026-01-01T10:00", "2026-01-01T12:00", "2026-01-02T12:00"),
            task(3, "2026-01-01T11:00", "2026-01-01T13:00", "2026-01-01T12:30"),  # misses deadline
            task(4, "2026-01-01T12:00", "2026-01-01T14:00", "2026-01-03T12:00"),
        ]

    def test_flexible_mode_warns_but_keeps(self):
        r = optimize_member_schedule(self.tasks, "flexible")
        self.assertEqual([t["id"] for t in r["selected"]], [1, 3])
        self.assertEqual(len(r["warnings"]), 1)
        self.assertEqual(r["submitted"], 4)
        self.assertEqual(r["efficiency"], 50.0)

    def test_hard_mode_excludes_infeasible_first(self):
        r = optimize_member_schedule(self.tasks, "hard")
        self.assertEqual([t["id"] for t in r["selected"]], [1, 4])
        kinds = {t["id"]: t["reason_type"] for t in r["rejected"]}
        self.assertEqual(kinds, {3: "deadline", 2: "overlap"})
        self.assertEqual(r["warnings"], [])

    def test_rejections_name_the_blocking_task(self):
        r = optimize_member_schedule(self.tasks, "flexible")
        rejected = {t["id"]: t for t in r["rejected"]}
        self.assertEqual(rejected[2]["conflicts_with"]["id"], 1)

    def test_bad_mode(self):
        with self.assertRaises(ValueError):
            optimize_member_schedule(self.tasks, "turbo")


class Api(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from app import create_app
        cls.tmp = tempfile.mkdtemp()
        cls.app = create_app(os.path.join(cls.tmp, "test.db"))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.c = self.app.test_client()
        self.c.post("/api/reset-demo")

    def member(self, prefix):
        return next(m for m in self.c.get("/api/members").get_json() if m["name"].startswith(prefix))

    def test_pages_render(self):
        for path in ["/", "/projects", "/projects/1", "/tasks", "/optimizer", "/calendar", "/team", "/algorithm"]:
            self.assertEqual(self.c.get(path).status_code, 200, path)
        self.assertEqual(self.c.get("/projects/999").status_code, 404)

    def test_dashboard_counts_match_database(self):
        d = self.c.get("/api/dashboard").get_json()
        tasks = self.c.get("/api/tasks").get_json()
        self.assertEqual(d["counts"]["tasks"], len(tasks))
        self.assertEqual(d["counts"]["completed"], sum(t["status"] == "Completed" for t in tasks))

    def test_task_validation(self):
        r = self.c.post("/api/tasks", json={"name": "", "project_id": 999, "start_time": "2026-01-01T10:00",
                                            "finish_time": "2026-01-01T09:00", "deadline": "", "priority": "Urgent"})
        self.assertEqual(r.status_code, 400)
        errors = r.get_json()["errors"]
        for field in ("name", "project_id", "finish_time", "deadline", "priority"):
            self.assertIn(field, errors)

    def test_task_crud_and_assignment(self):
        bilal = self.member("Bilal")
        r = self.c.post("/api/tasks", json={"name": "Write tests", "project_id": 1, "member_id": bilal["id"],
                                            "start_time": "2026-05-01T09:00", "finish_time": "2026-05-01T10:00",
                                            "deadline": "2026-05-02T09:00", "priority": "High", "status": "Pending"})
        self.assertEqual(r.status_code, 201)
        tid = r.get_json()["id"]
        self.assertEqual(r.get_json()["member_name"], "Bilal Ahmed")
        r = self.c.put(f"/api/tasks/{tid}", json={**r.get_json(), "member_id": "", "status": "Completed"})
        self.assertIsNone(r.get_json()["member_id"])
        self.assertEqual(self.c.patch(f"/api/tasks/{tid}/status", json={"status": "In Progress"}).get_json()["status"], "In Progress")
        self.assertEqual(self.c.delete(f"/api/tasks/{tid}").status_code, 200)
        self.assertEqual(self.c.get(f"/api/tasks/{tid}").status_code, 404)

    def test_project_delete_cascades(self):
        before = len(self.c.get("/api/tasks?project_id=1").get_json())
        self.assertGreater(before, 0)
        self.assertEqual(self.c.delete("/api/projects/1").status_code, 200)
        self.assertEqual(len(self.c.get("/api/tasks?project_id=1").get_json()), 0)

    def test_project_validation(self):
        r = self.c.post("/api/projects", json={"name": "X", "start_date": "2026-05-10", "deadline": "2026-05-01"})
        self.assertEqual(r.status_code, 400)
        self.assertIn("deadline", r.get_json()["errors"])

    def test_filters_and_search(self):
        self.assertTrue(all(t["priority"] == "High" for t in self.c.get("/api/tasks?priority=High").get_json()))
        self.assertTrue(all(t["member_id"] is None for t in self.c.get("/api/tasks?member_id=unassigned").get_json()))
        names = [t["name"] for t in self.c.get("/api/tasks?search=payment").get_json()]
        self.assertIn("Payment gateway API", names)
        overdue = self.c.get("/api/tasks?status=overdue").get_json()
        self.assertTrue(all(t["deadline_state"] == "overdue" for t in overdue))

    def test_optimize_single_member(self):
        bilal = self.member("Bilal")
        r = self.c.post("/api/optimize", json={"project_id": 1, "member_id": bilal["id"], "mode": "flexible"}).get_json()
        res = r["results"][0]
        self.assertEqual(res["submitted"], 8)
        self.assertEqual(res["selected_count"], 5)
        hard = self.c.post("/api/optimize", json={"project_id": 1, "member_id": bilal["id"], "mode": "hard"}).get_json()
        self.assertIn("deadline", [t["reason_type"] for t in hard["results"][0]["rejected"]])

    def test_optimize_members_separately(self):
        r = self.c.post("/api/optimize", json={"project_id": "all", "member_id": "all"}).get_json()
        self.assertEqual(len(r["results"]), 4)
        for res in r["results"]:
            members = {t["id"] for t in res["selected"] + res["rejected"]}
            self.assertEqual(len(members), res["submitted"])
        self.assertEqual(r["totals"]["submitted"], sum(x["submitted"] for x in r["results"]))
        self.assertGreater(self.c.get("/api/dashboard").get_json()["optimization"]["runs"], 0)

    def test_optimize_rejects_bad_input(self):
        self.assertEqual(self.c.post("/api/optimize", json={"project_id": 999, "member_id": "all"}).status_code, 400)
        self.assertEqual(self.c.post("/api/optimize", json={"project_id": "all", "member_id": "all", "mode": "x"}).status_code, 400)

    def test_algorithm_trace(self):
        r = self.c.post("/api/algorithm/trace", json={"activities": [{"start": 1, "finish": 4}, {"start": 3, "finish": 5},
                                                                      {"start": 4, "finish": 7}]}).get_json()
        self.assertEqual(r["selected_ids"], ["A1", "A3"])
        bad = self.c.post("/api/algorithm/trace", json={"activities": [{"start": 5, "finish": 2}]})
        self.assertEqual(bad.status_code, 400)

    def test_member_delete_unassigns_tasks(self):
        usman = self.member("Usman")
        self.c.delete(f"/api/members/{usman['id']}")
        self.assertEqual(self.c.get(f"/api/tasks?member_id={usman['id']}").get_json(), [])


if __name__ == "__main__":
    unittest.main()
