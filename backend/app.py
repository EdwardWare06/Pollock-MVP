"""Pollock MVP backend: a small Flask app over one Pollock work-order dump.

Run:
    .venv/Scripts/python.exe app.py

Environment:
    LOAD_DUMP   path of a PLL dump (.sql) or a parsed SQLite file. When it is
                not set, the newest PLL*.sql in ../data is used, so a newer
                dump that is dropped into data/ is read at the next start.
    WORK_DIR    where the parsed SQLite cache goes (default ../work).
    HOST, PORT  default 127.0.0.1 and 8770.

The dump is parsed once into a SQLite cache. The cache is used again while it
is newer than the dump. Every response carries `as_of`: the newest order date
in the data. The frontend build goes in backend/static and is served at "/".
"""
from __future__ import annotations

import datetime as dt
import logging
import os
import sqlite3
import sys
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_from_directory
from flask.json.provider import DefaultJSONProvider

import dump_parser
import pollock as P
import views as V

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
log = logging.getLogger("pollock")
CACHE_VERSION = 1


def find_dump() -> Path:
    env = os.environ.get("LOAD_DUMP")
    if env:
        return Path(env).resolve()
    dumps = sorted((ROOT / "data").glob("PLL*.sql"), key=lambda p: p.stat().st_mtime)
    if not dumps:
        raise SystemExit("No Pollock dump found. Put a PLL*.sql file in data/ or set LOAD_DUMP.")
    return dumps[-1]


def mirror_for(dump: Path) -> Path:
    """The SQLite file to read for `dump`, built when missing or older than the dump."""
    if dump_parser.is_sqlite_file(dump):
        return dump
    work = Path(os.environ.get("WORK_DIR", ROOT / "work")).resolve()
    work.mkdir(parents=True, exist_ok=True)
    # The first parse of the Aug 26 dump was saved as work/pll.sqlite. Use it
    # while it is newer than the dump.
    legacy = work / "pll.sqlite"
    if legacy.exists() and legacy.stat().st_mtime >= dump.stat().st_mtime and dump.name == "PLL-latech-dump-082626a.sql":
        return legacy
    cache = work / f"{dump.name}.sqlite"
    if cache.exists() and cache.stat().st_mtime >= dump.stat().st_mtime:
        return cache
    tmp = cache.with_name(cache.name + ".tmp")
    if tmp.exists():
        tmp.unlink()
    log.info("Parsing %s (about half a minute)...", dump.name)
    dump_parser.parse_mysql_dump_file(dump, tmp, user_version=CACHE_VERSION)
    os.replace(tmp, cache)
    return cache


class JSON(DefaultJSONProvider):
    @staticmethod
    def default(o):
        if isinstance(o, (dt.date, dt.datetime)):
            return o.isoformat()
        if isinstance(o, set):
            return sorted(o)
        return DefaultJSONProvider.default(o)


def create_app(db_path, dump_name: str | None = None) -> Flask:
    app = Flask(__name__, static_folder=None)
    app.json = JSON(app)
    app.json.sort_keys = False
    conn = sqlite3.connect(dump_parser.ro_uri(db_path), uri=True, check_same_thread=False)
    if not P.is_pollock(conn):
        log.warning("%s does not look like Pollock data (PP asset codes)", db_path)
    token = str(db_path)
    static = HERE / "static"

    def D():
        return V.data(conn, token)

    def out(res):
        d = D()
        if isinstance(res, dict) and "as_of" not in res:
            res = {"as_of": d.as_of.isoformat(), **res}
        return jsonify(res)

    def pg(name):
        d = D()
        return out(V.page(d, conn, name))

    @app.get("/api/health-check")
    def health_check():
        return jsonify({"ok": True})

    @app.get("/api/meta")
    def meta():
        d = D()
        return out({"site": "Pollock", "site_code": "PLL", "as_of": d.as_of.isoformat(), "first": d.months[0],
                    "orders": len(d.orders), "repair": len(d.repair), "pm": len(d.pm),
                    "dump": dump_name or Path(db_path).name,
                    "areas": [{"key": k, "label": v} for k, v in sorted(d.area_label.items(), key=lambda kv: kv[1])],
                    "notes": ["The data is a file. It does not update on its own.",
                              "Dates are office dates (Monday to Friday).", "Hours are estimates."]})

    for name in ("overview", "scorecard", "backlog", "clusters", "patterns", "rootcause", "intervals", "health"):
        app.add_url_rule(f"/api/{name}", f"page_{name}", (lambda n: lambda: pg(n))(name))

    @app.get("/api/components")
    def components():
        kind = request.args.get("kind", "chain")
        if kind not in V.COMPONENT_KINDS:
            abort(400, "kind must be chain, belt or bearing")
        return pg(f"components:{kind}")

    @app.get("/api/machine/<path:code>")
    def machine(code):
        try:
            with V._lock:
                return out(V.machine(D(), conn, code))
        except KeyError:
            abort(404, "no such machine")

    @app.get("/api/orders")
    def orders():
        with V._lock:
            return out(P.find_orders(D(), request.args.to_dict()))

    @app.get("/api/order/<wo>")
    def order(wo):
        try:
            with V._lock:
                return out(P.order_detail(D(), conn, wo))
        except KeyError:
            abort(404, "no such work order")

    @app.get("/api/search")
    def search():
        with V._lock:
            return out(V.search(D(), conn, request.args.get("q", "")))

    @app.errorhandler(400)
    @app.errorhandler(404)
    def err(e):
        if request.path.startswith("/api/"):
            return jsonify({"error": getattr(e, "description", str(e))}), e.code
        return e

    @app.get("/", defaults={"path": ""})
    @app.get("/<path:path>")
    def spa(path):
        if path.startswith("api/"):
            abort(404)
        if path and (static / path).is_file():
            return send_from_directory(static, path)
        if (static / "index.html").is_file():
            return send_from_directory(static, "index.html")
        return "Pollock MVP API is running. The frontend build is not in backend/static yet.", 200

    return app


if __name__ == "__main__":
    logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format="%(asctime)s %(levelname)s %(message)s")
    dump = find_dump()
    db = mirror_for(dump)
    log.info("Data: %s (read from %s)", dump.name, db.name)
    application = create_app(db, dump.name)
    application.test_client().get("/api/meta")   # build the data once before the first real request
    application.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "8770")), threaded=True)
