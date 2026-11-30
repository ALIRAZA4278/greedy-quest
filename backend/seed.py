"""
seed.py - Sample data so TaskFlow can be demonstrated immediately.

All dates are RELATIVE TO TODAY, so the demo always contains tasks that are
due today, upcoming, overdue and completed, plus overlapping schedules for
the optimizer to work on.
"""

from __future__ import annotations

import sqlite3
from datetime import date, datetime, timedelta

MEMBERS = [
    ("bilal", "Bilal Ahmed", "Backend Developer", "bilal@taskflow.dev", "#2563eb"),
    ("ayesha", "Ayesha Khan", "Frontend Developer", "ayesha@taskflow.dev", "#7c3aed"),
    ("sara", "Sara Malik", "UI/UX Designer", "sara@taskflow.dev", "#db2777"),
    ("usman", "Usman Tariq", "QA Engineer", "usman@taskflow.dev", "#0891b2"),
]

# key, name, description, start offset (days), deadline offset (days)
PROJECTS = [
    ("shop", "E-Commerce Website Revamp",
     "Rebuild the online store with a faster checkout, new product pages and a payment gateway.", -10, 20),
    ("bank", "Mobile Banking App",
     "Secure mobile banking app with transfers, account dashboard and transaction history.", -5, 30),
    ("uni", "University Portal Upgrade",
     "Modernise the student portal: dashboards, course pages and an accessible design system.", -20, 10),
]

# project, name, description, day, start, finish, deadline day, deadline time, member, priority, status
TASKS = [
    # Bilal - E-Commerce (tomorrow): a classic overlapping day for the optimizer
    ("shop", "Design database schema", "Tables for products, orders and customers.", 1, "09:00", "11:00", 1, "12:00", "bilal", "High", "In Progress"),
    ("shop", "Payment gateway API", "Integrate the payment provider sandbox.", 1, "10:00", "13:00", 2, "17:00", "bilal", "High", "Pending"),
    ("shop", "Product search endpoint", "Full-text search with filters.", 1, "11:00", "12:30", 1, "18:00", "bilal", "Medium", "Pending"),
    ("shop", "Order service unit tests", "Cover order creation and cancellation.", 1, "12:30", "14:00", 3, "17:00", "bilal", "Medium", "Pending"),
    ("shop", "Cart API integration", "Connect cart endpoints to the frontend.", 1, "13:00", "16:00", 2, "18:00", "bilal", "High", "Pending"),
    ("shop", "Code review session", "Review pull requests from the frontend team.", 1, "14:00", "15:00", 1, "15:30", "bilal", "Low", "Pending"),
    ("shop", "Inventory sync job", "Nightly stock synchronisation script.", 1, "15:00", "17:30", 1, "17:00", "bilal", "Medium", "Pending"),
    ("shop", "Deploy to staging", "Release build to the staging server.", 1, "16:00", "18:00", 4, "12:00", "bilal", "High", "Pending"),
    ("shop", "Requirements gathering", "Meet stakeholders and document backend needs.", -8, "10:00", "12:00", -7, "17:00", "bilal", "Medium", "Completed"),
    # Bilal - Banking (day after tomorrow)
    ("bank", "Auth microservice", "JWT login, refresh tokens and 2FA.", 2, "09:00", "12:00", 3, "17:00", "bilal", "High", "Pending"),
    ("bank", "Transaction ledger API", "Double-entry ledger endpoints.", 2, "11:00", "14:00", 4, "17:00", "bilal", "High", "Pending"),
    ("bank", "Rate limiting middleware", "Protect public endpoints.", 2, "12:00", "13:30", 3, "12:00", "bilal", "Medium", "Pending"),
    ("bank", "API documentation", "OpenAPI spec for mobile developers.", 2, "14:00", "16:00", 5, "17:00", "bilal", "Low", "Pending"),

    # Ayesha - E-Commerce (tomorrow)
    ("shop", "Homepage hero redesign", "New hero banner and featured products.", 1, "09:00", "10:30", 2, "12:00", "ayesha", "Medium", "In Progress"),
    ("shop", "Product listing page", "Grid, filters and pagination.", 1, "09:30", "12:00", 2, "17:00", "ayesha", "High", "Pending"),
    ("shop", "Checkout flow UI", "Address, shipping and payment steps.", 1, "10:30", "13:00", 3, "17:00", "ayesha", "High", "Pending"),
    ("shop", "Responsive navbar", "Mobile menu and sticky header.", 1, "12:00", "13:00", 1, "18:00", "ayesha", "Low", "Pending"),
    ("shop", "Accessibility audit fixes", "Contrast, labels and keyboard navigation.", 1, "13:00", "15:30", 4, "17:00", "ayesha", "Medium", "Pending"),
    ("shop", "Cart drawer component", "Slide-out mini cart.", 1, "14:00", "15:00", 2, "12:00", "ayesha", "Medium", "Pending"),
    ("shop", "Wishlist page", "Save products for later.", 1, "15:00", "17:00", 5, "17:00", "ayesha", "Low", "Pending"),
    ("shop", "Project kickoff meeting", "Align on scope and milestones.", -10, "11:00", "12:00", -10, "13:00", "ayesha", "Medium", "Completed"),
    # Ayesha - Banking
    ("bank", "Login screen", "Biometric and PIN login UI.", 2, "10:00", "12:00", 3, "17:00", "ayesha", "High", "Pending"),
    ("bank", "Account dashboard widgets", "Balance, recent transactions and charts.", 2, "11:00", "14:00", 4, "17:00", "ayesha", "Medium", "Pending"),
    ("bank", "Transfer money form", "Form with beneficiary picker and validation.", 2, "13:00", "15:00", 3, "12:00", "ayesha", "High", "Pending"),

    # Sara - University portal (today)
    ("uni", "Student dashboard wireframes", "Low-fidelity layouts for the dashboard.", 0, "09:00", "11:00", 0, "18:00", "sara", "High", "In Progress"),
    ("uni", "Course page mockups", "High-fidelity course page designs.", 0, "10:00", "12:30", 1, "17:00", "sara", "Medium", "Pending"),
    ("uni", "Design system tokens", "Colors, typography and spacing tokens.", 0, "11:00", "13:00", 0, "17:00", "sara", "Medium", "Pending"),
    ("uni", "Usability test preparation", "Recruit students and write scenarios.", 0, "13:00", "14:00", 2, "17:00", "sara", "Low", "Pending"),
    ("uni", "Icon set", "Custom icon set for portal modules.", 0, "13:30", "16:00", 3, "17:00", "sara", "Low", "Pending"),
    ("uni", "Stakeholder presentation", "Present the new design direction.", 0, "14:00", "15:00", 0, "15:00", "sara", "High", "Pending"),
    ("shop", "Brand style guide", "Logo usage and color palette.", -6, "09:00", "13:00", -5, "17:00", "sara", "Medium", "Completed"),

    # Usman - QA
    ("uni", "Regression test plan", "Plan covering all portal modules.", -3, "10:00", "12:00", -2, "17:00", "usman", "Medium", "Completed"),
    ("uni", "Login bug verification", "Verify fixes for the SSO login bug.", -2, "14:00", "16:00", -1, "17:00", "usman", "High", "Pending"),
    ("uni", "Grade export test", "Check CSV export of student grades.", -4, "09:00", "11:00", -3, "12:00", "usman", "Medium", "In Progress"),
    ("uni", "Performance test run", "Load test with 2,000 concurrent users.", 1, "09:00", "12:00", 2, "17:00", "usman", "High", "Pending"),
    ("uni", "Cross-browser testing", "Chrome, Firefox, Safari and Edge.", 1, "11:00", "13:00", 1, "17:00", "usman", "Medium", "Pending"),
    ("uni", "Security scan review", "Triage the automated scan results.", 1, "12:00", "14:00", 2, "12:00", "usman", "High", "Pending"),
    ("uni", "Release sign-off", "Final QA approval for the release.", 1, "14:00", "15:00", 1, "16:00", "usman", "High", "Pending"),
    ("bank", "Test case design", "Test cases for transfers and login.", 3, "09:00", "11:30", 4, "17:00", "usman", "Medium", "Pending"),

    # Unassigned
    ("shop", "Write release notes", "Summarise changes for the launch.", 3, "10:00", "11:00", 5, "17:00", None, "Low", "Pending"),
]


def _dt(base: date, day: int, hhmm: str) -> str:
    h, m = map(int, hhmm.split(":"))
    return (datetime.combine(base, datetime.min.time()) + timedelta(days=day, hours=h, minutes=m)).strftime("%Y-%m-%dT%H:%M")


def seed(conn: sqlite3.Connection, today: date | None = None) -> None:
    today = today or date.today()
    member_ids, project_ids = {}, {}

    for key, name, role, email, color in MEMBERS:
        cur = conn.execute("INSERT INTO team_members (name, role, email, color) VALUES (?, ?, ?, ?)",
                           (name, role, email, color))
        member_ids[key] = cur.lastrowid

    for key, name, desc, start, deadline in PROJECTS:
        cur = conn.execute(
            "INSERT INTO projects (name, description, start_date, deadline) VALUES (?, ?, ?, ?)",
            (name, desc, (today + timedelta(days=start)).isoformat(), (today + timedelta(days=deadline)).isoformat()))
        project_ids[key] = cur.lastrowid

    for (project, name, desc, day, start, finish, dl_day, dl_time, member, priority, status) in TASKS:
        cur = conn.execute(
            """INSERT INTO tasks (project_id, name, description, start_time, finish_time, deadline, priority, status)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (project_ids[project], name, desc, _dt(today, day, start), _dt(today, day, finish),
             _dt(today, dl_day, dl_time), priority, status))
        if member:
            conn.execute("INSERT INTO task_assignments (task_id, member_id) VALUES (?, ?)",
                         (cur.lastrowid, member_ids[member]))

    conn.execute("INSERT INTO activity_log (action, entity, message) VALUES ('seed', 'system', ?)",
                 ("Sample data loaded: 3 projects, 4 team members and %d tasks." % len(TASKS),))
    conn.commit()


def seed_if_empty(conn: sqlite3.Connection) -> None:
    if conn.execute("SELECT COUNT(*) FROM projects").fetchone()[0] == 0 and \
       conn.execute("SELECT COUNT(*) FROM team_members").fetchone()[0] == 0:
        seed(conn)


def reset(conn: sqlite3.Connection) -> None:
    """Delete everything and reload the sample data."""
    for table in ("optimization_runs", "task_assignments", "tasks", "projects", "team_members", "activity_log"):
        conn.execute(f"DELETE FROM {table}")
    conn.execute("DELETE FROM sqlite_sequence")
    conn.commit()
    seed(conn)
