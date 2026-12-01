"""
app.py - TaskFlow: Project Scheduling & Optimization System

    pip install -r requirements.txt
    python app.py

Then open http://127.0.0.1:5000 (it opens automatically).
The SQLite database (database/taskflow.db) and sample data are created on first run.
"""

import os
from pathlib import Path

from flask import Flask, abort, render_template

from backend import db
from backend.api import api

BASE_DIR = Path(__file__).resolve().parent

PAGES = {
    "dashboard": ("Dashboard", "/"),
    "projects": ("Projects", "/projects"),
    "tasks": ("Tasks", "/tasks"),
    "optimizer": ("Schedule Optimizer", "/optimizer"),
    "calendar": ("Deadlines & Calendar", "/calendar"),
    "team": ("Team", "/team"),
    "algorithm": ("Algorithm Analysis", "/algorithm"),
}


def create_app(database_path=None, static_build=False) -> Flask:
    """static_build=True renders pages for the Netlify version (see build_static.py),
    where this same Flask app runs in the browser through Pyodide."""
    app = Flask(__name__)
    app.config["DATABASE"] = str(database_path or os.environ.get("TASKFLOW_DB") or db.DEFAULT_DB_PATH)
    app.config["STATIC_BUILD"] = static_build
    app.json.sort_keys = False
    db.init_app(app)
    app.register_blueprint(api)

    @app.context_processor
    def build_flags():
        return {"static_build": app.config["STATIC_BUILD"]}

    def page(name, **extra):
        title = PAGES[name][0]
        return render_template(f"{name}.html", page=name, title=title, pages=PAGES, **extra)

    @app.get("/")
    def dashboard():
        return page("dashboard")

    @app.get("/projects")
    def projects():
        return page("projects")

    @app.get("/projects/<int:project_id>")
    def project_detail(project_id):
        from backend.db import query_one
        project = query_one("SELECT id, name FROM projects WHERE id = ?", (project_id,))
        if not project:
            abort(404)
        return render_template("project_detail.html", page="projects", title=project["name"],
                               pages=PAGES, project_id=project_id)

    @app.get("/tasks")
    def tasks():
        return page("tasks")

    @app.get("/optimizer")
    def optimizer():
        return page("optimizer")

    @app.get("/calendar")
    def calendar():
        return page("calendar")

    @app.get("/team")
    def team():
        return page("team")

    @app.get("/algorithm")
    def algorithm():
        return page("algorithm")

    @app.errorhandler(404)
    def not_found(_e):
        from flask import jsonify, request
        if request.path.startswith("/api/"):
            return jsonify({"error": "Endpoint not found."}), 404
        return render_template("404.html", page="", title="Page not found", pages=PAGES), 404

    return app


app = create_app()

if __name__ == "__main__":
    import threading
    import webbrowser

    port = int(os.environ.get("PORT", 5000))
    url = f"http://127.0.0.1:{port}"
    print(f"\n  TaskFlow is running at {url}\n  Press CTRL+C to stop.\n")
    if os.environ.get("NO_BROWSER") != "1":
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    app.run(host="127.0.0.1", port=port, debug=False)
