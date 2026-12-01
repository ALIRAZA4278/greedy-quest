/* pybackend.js - used ONLY by the Netlify (static) build.

   Netlify cannot run a Python server, so the real TaskFlow backend
   (app.py + backend/ + algorithm/) is loaded into Pyodide (CPython compiled
   to WebAssembly) and runs inside the browser:

     * Flask is installed with micropip and the SAME Flask app is created;
     * SQLite works through Python's sqlite3 module;
     * the database file lives in IndexedDB (IDBFS), so data survives refreshes;
     * every TF.api() call is sent to Flask's test client instead of the network.

   When the app is run locally with `python app.py`, this file is not loaded. */
const PyBackend = (() => {
  const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.2/full/';
  let ready = null;
  let pyodide = null;
  let handle = null;
  let isReady = false;

  /* No blocking screen: the page renders at once and a small badge in the top
     bar shows the engine status until Python is ready. */
  function progress(text, state = 'loading') {
    const pill = document.getElementById('engineStatus');
    const label = document.getElementById('engineText');
    if (!pill || !label) return;
    label.textContent = text;
    pill.dataset.state = state;
    if (state === 'ready') setTimeout(() => { pill.hidden = true; }, 1200);
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not download the Python runtime. Check your internet connection.'));
      document.head.appendChild(s);
    });
  }

  const sync = (populate) => new Promise((resolve) => {
    pyodide.FS.syncfs(populate, (err) => { if (err) console.warn('IndexedDB sync failed', err); resolve(); });
  });

  async function boot() {
    progress('Starting…');
    await loadScript(`${PYODIDE_URL}pyodide.js`);
    pyodide = await window.loadPyodide({ indexURL: PYODIDE_URL });

    progress('Loading Flask…');
    const bundle = await (await fetch('/py-bundle.json', { cache: 'no-cache' })).json();
    await pyodide.loadPackage(['sqlite3', 'jinja2', 'markupsafe']);
    // Flask & friends are pure-Python wheels shipped with the site (see build_static.py).
    // A wheel is a zip archive, so it is unpacked straight into site-packages.
    const sitePackages = pyodide.runPython('import site; site.getsitepackages()[0]');
    await Promise.all(bundle.wheels.map(async (w) => {
      const res = await fetch(`/wheels/${w}`);
      if (!res.ok) throw new Error(`Could not download ${w}`);
      pyodide.unpackArchive(await res.arrayBuffer(), 'wheel', { extractDir: sitePackages });
    }));
    pyodide.runPython('import importlib; importlib.invalidate_caches()');

    progress('Loading backend…');
    Object.entries(bundle.files).forEach(([path, content]) => {
      const full = `/app/${path}`;
      pyodide.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
      pyodide.FS.writeFile(full, content);
    });

    progress('Opening database…');
    pyodide.FS.mkdirTree('/data');
    pyodide.FS.mount(pyodide.FS.filesystems.IDBFS, {}, '/data');
    await sync(true);

    pyodide.runPython(`
import os, sys, json
sys.path.insert(0, "/app")
os.environ["TASKFLOW_DB"] = "/data/taskflow.db"
from app import create_app
_taskflow = create_app("/data/taskflow.db", static_build=True)
_client = _taskflow.test_client()

def _handle(method, url, body):
    kwargs = {"json": json.loads(body)} if body is not None else {}
    response = _client.open(url, method=method, **kwargs)
    return json.dumps({"status": response.status_code, "body": response.get_json(silent=True)})
`);
    handle = pyodide.globals.get('_handle');
    await sync(false);
    isReady = true;
    progress('Ready', 'ready');
  }

  function init() {
    if (!ready) {
      ready = boot().catch((err) => {
        ready = null;
        progress('Engine failed, reload the page', 'error');
        throw err;
      });
    }
    return ready;
  }

  /** Same contract as a fetch to the Flask API: returns {status, body}. */
  async function request(method, url, data) {
    await init();
    const out = JSON.parse(handle(method, url, data === undefined ? null : JSON.stringify(data)));
    if (method !== 'GET') await sync(false);
    return out;
  }

  return { init, request, isReady: () => isReady };
})();

// Start booting immediately (before the page asks for data) to save time.
PyBackend.init().catch(() => { /* the top-bar badge shows the error */ });
