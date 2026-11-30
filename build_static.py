"""
build_static.py - Builds the Netlify version of TaskFlow into ./dist

    python build_static.py

What it produces:
  * every page rendered by the real Flask templates (static HTML);
  * static/ (CSS + JS);
  * py-bundle.json - the Python backend source (app.py, backend/, algorithm/,
    database/schema.sql). In the browser, pybackend.js loads it into Pyodide
    and runs the SAME Flask app with SQLite;
  * _redirects - so /projects/<id> serves the project page.

Local development does not need this: just run `python app.py`.
"""

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from app import create_app

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"

PAGES = {
    "/": "index.html",
    "/projects": "projects/index.html",
    "/tasks": "tasks/index.html",
    "/optimizer": "optimizer/index.html",
    "/calendar": "calendar/index.html",
    "/team": "team/index.html",
    "/algorithm": "algorithm/index.html",
}

PY_SOURCES = ["app.py", "algorithm/*.py", "backend/*.py", "database/schema.sql"]

# Pure-Python wheels served from the site itself (no runtime dependency on PyPI).
# Jinja2 and MarkupSafe are loaded from Pyodide's own package set.
WHEELS = ["flask", "werkzeug", "itsdangerous", "click", "blinker"]


def download_wheels(target: Path) -> list[str]:
    target.mkdir(parents=True, exist_ok=True)
    subprocess.run([sys.executable, "-m", "pip", "download", "--quiet", "--no-deps", "--only-binary=:all:",
                    "--dest", str(target), *WHEELS], check=True)
    names = sorted(p.name for p in target.glob("*.whl"))
    missing = [w for w in WHEELS if not any(n.lower().startswith(w + "-") for n in names)]
    if missing:
        raise SystemExit(f"Missing wheels: {missing}")
    return names


def main() -> None:
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir()

    with tempfile.TemporaryDirectory() as tmp:
        app = create_app(Path(tmp) / "build.db", static_build=True)
        client = app.test_client()
        for url, out in PAGES.items():
            res = client.get(url)
            assert res.status_code == 200, f"{url} -> {res.status_code}"
            target = DIST / out
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(res.data)

        with app.test_request_context():
            from flask import render_template
            from app import PAGES as NAV
            (DIST / "project_detail.html").write_text(
                render_template("project_detail.html", page="projects", title="Project", pages=NAV, project_id=""),
                encoding="utf-8")
            (DIST / "404.html").write_text(
                render_template("404.html", page="", title="Page not found", pages=NAV), encoding="utf-8")

    shutil.copytree(ROOT / "static", DIST / "static")

    files = {}
    for pattern in PY_SOURCES:
        for path in sorted(ROOT.glob(pattern)):
            files[path.relative_to(ROOT).as_posix()] = path.read_text(encoding="utf-8")
    wheels = download_wheels(DIST / "wheels")
    (DIST / "py-bundle.json").write_text(json.dumps({"files": files, "wheels": wheels}), encoding="utf-8")

    (DIST / "_redirects").write_text("/projects/*   /project_detail.html   200\n", encoding="utf-8")

    print(f"Built {len(PAGES) + 2} pages and bundled {len(files)} Python files into {DIST}")


if __name__ == "__main__":
    main()
