"""WSGI entry point for gunicorn (`gunicorn main:app`), the same entry the
Maintenance Dashboard images use. Does what `python app.py` does at start:
picks the dump (LOAD_DUMP, else the newest PLL*.sql in /data), parses it into
the SQLite cache in WORK_DIR when the cache is missing or older than the dump,
and builds the data once before the first real request.
"""
import logging
import os

import app as A

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(message)s")

try:
    _dump = A.find_dump()
except SystemExit as e:
    # A plain exception, so gunicorn stops ("Worker failed to boot") and Docker's
    # restart policy retries with backoff, instead of respawning the worker in a
    # tight loop.
    raise RuntimeError(str(e)) from None
_db = A.mirror_for(_dump)
A.log.info("Data: %s (read from %s)", _dump.name, _db.name)
app = A.create_app(_db, _dump.name)
app.test_client().get("/api/meta")
