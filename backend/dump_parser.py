# Copied from Trylen's Pollock build on the Mike Box (/home/HUNT/maintenance-dashboard-pollock/backend, DEPLOYED_FROM e0fed6d), 2026-12-09.
"""
Parse a MySQL dump into SQLite. Mirrors parseMySQLDump() from the JS app.

Two entry points share one loader:

  parse_mysql_dump(text)              — a dump already in memory, into an
                                        in-memory database (tests, small files).
  parse_mysql_dump_file(src, dst)     — a dump on disk (or any binary stream),
                                        read line-at-a-time straight into a
                                        SQLite FILE. Memory is bounded by the
                                        longest single line (~23 MB in the
                                        Bienville 16NOV26 dump), not by the dump.

The streaming path exists because the in-memory one needs ~3x the dump in RAM
(raw bytes + decoded text + split lines + the :memory: database): fine for the
~600 MB LaSalle extract, impossible for the 2.67 GB Bienville dump on an 8 GB
host. `build_dump_mirror` / `ensure_dump_cache` wrap it for the LOAD_DUMP boot.
"""
from __future__ import annotations

import logging
import os
import re
import shutil
import sqlite3
from pathlib import Path
from typing import IO, Any, Iterable, Optional, Union
from urllib.parse import quote

log = logging.getLogger(__name__)

# f060116 is the employee master (training.py reads it); f4801..f98modat are the
# eight JDE work-order tables the dashboard mirrors; f0005 is the UDC (user
# defined code) table — status, WO-type and category labels as configured at
# the site.
TARGET_TABLES = {"f4801", "f3112", "f3111", "f1201", "f1207", "f1307", "f00165",
                 "f98modat", "f060116", "f0005"}

# Mirrored when present, never required. f0005 is in the Bienville 16NOV26 dump
# (5,674 rows, ~1 MB) but not in older extracts, and a production read-only
# grant may not cover it — its absence must not fail a load or a schema check.
OPTIONAL_TABLES = {"f0005"}

# MySQL's backslash escapes, shared by the quoted-text and _binary branches.
# The text branch previously took data_str[i+1] verbatim, which turned "\n"
# into a literal "n" and "\t" into "t" — silently mangling every multi-line WO
# description and attachment note on the dump path (the MySQL loader path was
# unaffected, so the two sources disagreed).
ESCAPES = {
    "0": "\0", "n": "\n", "r": "\r", "t": "\t", "b": "\b",
    "Z": "\x1a", "\\": "\\", "'": "'", '"': '"',
}

INDEX_DEFS = [
    ("f4801", "idx_f4801_doco", "WADOCO"),
    ("f4801", "idx_f4801_typs", "WATYPS"),
    ("f4801", "idx_f4801_trdj", "WATRDJ"),
    ("f4801", "idx_f4801_apid", "WAAPID"),
    ("f4801", "idx_f4801_srst", "WASRST"),
    ("f3112", "idx_f3112_doco", "WLDOCO"),
    ("f3112", "idx_f3112_trdj", "WLTRDJ"),
    ("f3111", "idx_f3111_doco", "WMDOCO"),
    ("f1201", "idx_f1201_numb", "FANUMB"),
    ("f1201", "idx_f1201_apid", "FAAPID"),
    ("f1307", "idx_f1307_doco", "F1DOCO"),
    ("f1307", "idx_f1307_ewst", "F1EWST"),
    ("f00165", "idx_f00165_txky", "GDTXKY"),
    ("f00165", "idx_f00165_obnm", "GDOBNM"),
    ("f98modat", "idx_f98modat_qunam", "ZUQUNAM"),
]

# The attachment routes filter on TRIM()-wrapped columns (main.py: TRIM(GDOBNM),
# TRIM(GDTXKY), TRIM(ZUQUNAM), TRIM(ZUGTFILENM)), which plain-column indexes
# can't serve — those queries full-scan the two largest tables. Expression
# indexes on the trimmed values turn them into index seeks.
EXPR_INDEX_DEFS = [
    ("f00165", "idx_f00165_trim",
     'ON "f00165" (TRIM("GDOBNM"), TRIM("GDTXKY"))'),
    ("f98modat", "idx_f98modat_trim",
     'ON "f98modat" (TRIM("ZUQUNAM"), TRIM("ZUGTFILENM"))'),
    # Ask the Data joins work orders to the asset master on trimmed asset ids
    # (… JOIN f1201 a ON TRIM(a.FAAPID) = TRIM(f.WAAPID)). Without these the
    # join is a nested loop over 62k × 5.7k rows: 25 s and a timeout on the
    # LaSalle mirror. With them it is an index seek (about 0.1 s).
    ("f1201", "idx_f1201_apid_trim", 'ON "f1201" (TRIM("FAAPID"))'),
    ("f4801", "idx_f4801_apid_trim", 'ON "f4801" (TRIM("WAAPID"))'),
    ("f4801", "idx_f4801_wr01_trim", 'ON "f4801" (TRIM("WAWR01"))'),
]


def _parse_create_table(ddl_text: str) -> list[dict]:
    columns = []
    for line in ddl_text.splitlines():
        trimmed = line.strip()
        m = re.match(r'^`(\w+)`\s+([\w(),. ]+)', trimmed)
        if m and not trimmed.startswith(("UNIQUE", "KEY", ")")):
            col_name = m.group(1)
            raw_type = m.group(2).upper()
            if "DECIMAL" in raw_type or "INT" in raw_type:
                sql_type = "REAL"
            elif "BLOB" in raw_type:
                sql_type = "BLOB"
            else:
                sql_type = "TEXT"
            columns.append({"name": col_name, "type": sql_type})
    return columns


def _parse_insert_tuples(line: str, num_cols: int,
                         stats: dict | None = None) -> list[list[Any]]:
    """Tuples from one INSERT statement. Rows whose arity doesn't match the
    CREATE TABLE column count are dropped; pass `stats` to count them instead
    of losing them silently."""
    m = re.search(r'VALUES\s*', line, re.IGNORECASE)
    if not m:
        return []
    data_str = line[m.end():].rstrip().rstrip(";")
    tuples: list[list[Any]] = []
    i = 0
    n = len(data_str)

    while i < n:
        if data_str[i] == "(":
            i += 1
            values: list[Any] = []
            while i < n and data_str[i] != ")":
                if data_str[i] == "'":
                    i += 1
                    chars = []
                    while i < n:
                        if data_str[i] == "'" and i + 1 < n and data_str[i + 1] == "'":
                            chars.append("'")
                            i += 2
                        elif data_str[i] == "\\" and i + 1 < n:
                            chars.append(ESCAPES.get(data_str[i + 1], data_str[i + 1]))
                            i += 2
                        elif data_str[i] == "'":
                            i += 1
                            break
                        else:
                            chars.append(data_str[i])
                            i += 1
                    values.append("".join(chars))
                elif data_str[i] in (",", " ", "\t", "\n", "\r"):
                    i += 1
                else:
                    if data_str[i:i+8] == "_binary ":
                        i += 8
                        if i < n and data_str[i] == "'":
                            i += 1
                            raw_bytes = bytearray()
                            while i < n:
                                if data_str[i] == "'" and i + 1 < n and data_str[i + 1] == "'":
                                    raw_bytes.append(ord("'"))
                                    i += 2
                                elif data_str[i] == "\\" and i + 1 < n:
                                    esc = data_str[i + 1]
                                    raw_bytes.append(ord(ESCAPES.get(esc, esc)))
                                    i += 2
                                elif data_str[i] == "'":
                                    i += 1
                                    break
                                else:
                                    raw_bytes.append(ord(data_str[i]))
                                    i += 1
                            values.append(bytes(raw_bytes))
                        else:
                            values.append(None)
                    else:
                        start = i
                        while i < n and data_str[i] not in (",", ")"):
                            i += 1
                        val = data_str[start:i].strip()
                        if val.upper() == "NULL":
                            values.append(None)
                        elif "." in val:
                            try:
                                values.append(float(val))
                            except ValueError:
                                values.append(val)
                        else:
                            try:
                                values.append(int(val))
                            except ValueError:
                                values.append(val)
            if len(values) == num_cols:
                tuples.append(values)
            elif stats is not None:
                stats["arity"] = stats.get("arity", 0) + 1
            if i < n and data_str[i] == ")":
                i += 1
            while i < n and data_str[i] in (",", " ", "\t", "\n", "\r"):
                i += 1
        else:
            i += 1
    return tuples


class _Loader:
    """CREATE / INSERT / index logic shared by both parse entry points, so the
    in-memory and streaming paths cannot drift apart."""

    def __init__(self, conn: sqlite3.Connection,
                 wanted: Optional[Iterable[str]] = None):
        self.conn = conn
        self.cur = conn.cursor()
        self.wanted = set(wanted) if wanted is not None else set(TARGET_TABLES)
        self.tables: dict[str, list[dict]] = {}
        self.sql: dict[str, str] = {}
        # Rows can be lost two ways — a tuple whose arity doesn't match the
        # DDL, or an INSERT sqlite rejects. Both were silent; count them per
        # table and report, so a parser regression shows up in the log instead
        # of as quietly missing work orders.
        self.dropped: dict[str, dict[str, int]] = {}
        self.inserted: dict[str, int] = {}

    def create(self, table_name: str, ddl_text: str) -> None:
        columns = _parse_create_table(ddl_text)
        self.tables[table_name] = columns
        col_defs = ", ".join(f'"{c["name"]}" {c["type"]}' for c in columns)
        self.cur.execute(f'CREATE TABLE IF NOT EXISTS "{table_name}" ({col_defs})')
        self.sql[table_name] = (f'INSERT INTO "{table_name}" VALUES '
                                f'({", ".join("?" * len(columns))})')

    def insert(self, table_name: str, stripped: str) -> None:
        columns = self.tables[table_name]
        stats = self.dropped.setdefault(table_name, {})
        tuples = _parse_insert_tuples(stripped, len(columns), stats)
        sql = self.sql[table_name]
        for t in tuples:
            try:
                self.cur.execute(sql, t)
            except sqlite3.Error as e:
                stats["insert"] = stats.get("insert", 0) + 1
                stats.setdefault("first_error", str(e))
            else:
                self.inserted[table_name] = self.inserted.get(table_name, 0) + 1

    def check_found(self) -> None:
        if not (set(self.tables) - OPTIONAL_TABLES):
            raise ValueError(
                "No target tables (%s) found in the dump file."
                % ", ".join(sorted(TARGET_TABLES - OPTIONAL_TABLES))
            )

    def finish(self) -> None:
        for table_name, stats in sorted(self.dropped.items()):
            n_arity = stats.get("arity", 0)
            n_insert = stats.get("insert", 0)
            if n_arity or n_insert:
                log.warning(
                    "dump_parser: %s — dropped %d row(s) on column-count mismatch, "
                    "%d on insert error (kept %d). First insert error: %s",
                    table_name, n_arity, n_insert, self.inserted.get(table_name, 0),
                    stats.get("first_error", "—"),
                )
        self.conn.commit()

        for table, idx_name, col in INDEX_DEFS:
            if table in self.tables:
                try:
                    self.cur.execute(
                        f'CREATE INDEX IF NOT EXISTS "{idx_name}" ON "{table}" ("{col}")')
                except sqlite3.Error:
                    pass
        for table, idx_name, idx_sql in EXPR_INDEX_DEFS:
            if table in self.tables:
                try:
                    self.cur.execute(f'CREATE INDEX IF NOT EXISTS "{idx_name}" {idx_sql}')
                except sqlite3.Error:
                    pass
        self.conn.commit()


_CREATE_NAME_RE = re.compile(r'`(\w+)`')
_INSERT_NAME_RE = re.compile(r'INSERT INTO `(\w+)`')
_INSERT_NAME_RE_B = re.compile(rb'INSERT INTO `(\w+)`')


def parse_mysql_dump(text: str) -> sqlite3.Connection:
    """
    Parse a MySQL dump string into an in-memory SQLite database.
    Raises ValueError if no (required) target tables are found.
    """
    # split("\n"), NOT splitlines(): the dump is decoded latin-1 so every byte
    # survives 1:1, and splitlines() also breaks on \x0b \x0c \x1c-\x1e and
    # \x85 (U+0085 NEL). Those bytes occur inside the f00165 / f98modat blobs
    # (PDFs, images), where a spurious break splits an INSERT mid-row and
    # corrupts the record.
    lines = text.split("\n")
    ddls: dict[str, str] = {}

    # Phase 1: find CREATE TABLE blocks
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if line.startswith("CREATE TABLE"):
            m = _CREATE_NAME_RE.search(line)
            if m:
                table_name = m.group(1).lower()
                if table_name in TARGET_TABLES:
                    ddl_lines = [lines[i]]
                    i += 1
                    while i < len(lines) and not lines[i].strip().startswith(")"):
                        ddl_lines.append(lines[i])
                        i += 1
                    if i < len(lines):
                        ddl_lines.append(lines[i])
                    ddls[table_name] = "\n".join(ddl_lines)
        i += 1

    if not (set(ddls) - OPTIONAL_TABLES):
        raise ValueError(
            "No target tables (%s) found in the dump file."
            % ", ".join(sorted(TARGET_TABLES - OPTIONAL_TABLES))
        )

    # Phase 2: create in-memory SQLite DB
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    loader = _Loader(conn)
    for table_name, ddl_text in ddls.items():
        loader.create(table_name, ddl_text)
    conn.commit()

    # Phase 3: load INSERT data
    for line in lines:
        stripped = line.strip()
        if not stripped.startswith("INSERT INTO"):
            continue
        m = _INSERT_NAME_RE.search(stripped)
        if not m:
            continue
        table_name = m.group(1).lower()
        if table_name in loader.tables:
            loader.insert(table_name, stripped)

    # Phase 4: drop report + indexes
    loader.finish()
    return conn


Source = Union[str, "os.PathLike[str]", IO[bytes]]


def parse_mysql_dump_file(src: Source, dst: Union[str, "os.PathLike[str]"],
                          tables: Optional[Iterable[str]] = None,
                          user_version: Optional[int] = None) -> dict[str, int]:
    """Stream a MySQL dump (a path, or a binary file object such as an upload's
    spooled stream) into a new SQLite FILE at `dst`. Returns rows kept per table.

    Same tables, column affinities, row-drop accounting and indexes as
    parse_mysql_dump; the difference is memory. Lines come from binary
    iteration, which splits on b"\\n" only — the same guarantee as the
    split("\\n") above, so blob bytes that splitlines() would treat as line
    breaks stay inside their INSERT. INSERTs for tables that are not wanted
    (and every line outside a DDL block or INSERT) are skipped without being
    decoded.

    Single pass: mysqldump writes each table's CREATE TABLE before its
    INSERTs, so an INSERT seen before its table's DDL is skipped. `dst` must
    not already hold these tables; on ValueError (no required target table
    found) or any other exception the partial file is left for the caller to
    delete. `tables` restricts the load to a subset of TARGET_TABLES.
    """
    wanted = set(TARGET_TABLES if tables is None else tables) & TARGET_TABLES
    conn = sqlite3.connect(str(dst))
    try:
        # A build either finishes or the file is thrown away, so there is
        # nothing for a journal to protect.
        conn.execute("PRAGMA journal_mode=OFF")
        conn.execute("PRAGMA synchronous=OFF")
        loader = _Loader(conn, wanted)

        fh = open(src, "rb") if isinstance(src, (str, os.PathLike)) else src
        try:
            ddl: Optional[list[str]] = None
            ddl_name = ""
            for raw in fh:
                if ddl is not None:
                    line = raw.decode("latin-1")
                    ddl.append(line)
                    if line.strip().startswith(")"):
                        loader.create(ddl_name, "".join(ddl))
                        ddl = None
                    continue
                head = raw[:256].lstrip()
                if head.startswith(b"INSERT INTO"):
                    m = _INSERT_NAME_RE_B.match(head)
                    if not m:
                        continue
                    name = m.group(1).decode("latin-1").lower()
                    if name in loader.tables:
                        loader.insert(name, raw.decode("latin-1").strip())
                elif head.startswith(b"CREATE TABLE"):
                    m = _CREATE_NAME_RE.search(raw.decode("latin-1"))
                    if m and m.group(1).lower() in wanted:
                        ddl_name = m.group(1).lower()
                        ddl = [raw.decode("latin-1")]
            if ddl is not None:                 # truncated dump: DDL never closed
                loader.create(ddl_name, "".join(ddl))
        finally:
            if fh is not src:
                fh.close()

        loader.check_found()
        loader.finish()
        if user_version is not None:
            conn.execute(f"PRAGMA user_version = {int(user_version)}")
            conn.commit()
        return dict(loader.inserted)
    finally:
        conn.close()


# ── Dump file -> session mirror ───────────────────────────────────────────────

def is_sqlite_file(path: Union[str, "os.PathLike[str]"]) -> bool:
    with open(path, "rb") as fh:
        return fh.read(16) == b"SQLite format 3\x00"


def ro_uri(path: Union[str, "os.PathLike[str]"]) -> str:
    """Read-only SQLite URI for a path. Percent-encoded: the Bienville dump's
    file name has spaces, and '?' or '#' in a path would end the URI early."""
    return "file:" + quote(Path(path).resolve().as_posix()) + "?mode=ro"


def _user_version(path: Union[str, "os.PathLike[str]"]) -> Optional[int]:
    try:
        conn = sqlite3.connect(ro_uri(path), uri=True)
        try:
            return conn.execute("PRAGMA user_version").fetchone()[0]
        finally:
            conn.close()
    except sqlite3.Error:
        return None


def cache_path_for(dump: Path) -> Path:
    return dump.with_name(dump.name + ".cache.db")


def ensure_dump_cache(dump: Path, version: int) -> Path:
    """Path of `<dump>.cache.db`, (re)building it by streaming the dump when it
    is missing, older than the dump, or was written by a different loader
    version. The build goes to a temp name and is renamed into place, so a
    crash or a concurrent boot never leaves a half-written cache behind and
    session mirrors hard-linked to an older cache keep their own copy.

    Raises OSError when the dump's directory is not writable (callers fall
    back to parsing straight into the session mirror) and ValueError when the
    dump holds no target tables.
    """
    cache = cache_path_for(dump)
    if cache.exists() and cache.stat().st_mtime >= dump.stat().st_mtime:
        got = _user_version(cache)
        if got == version:
            log.info("Using parsed-dump cache %s", cache.name)
            return cache
        log.info("Dump cache %s has version %s, want %s — re-parsing", cache.name, got, version)

    # sqlite3 reports an unwritable directory as OperationalError, which the
    # caller can't tell from a corrupt dump; make it the OSError it really is.
    if not os.access(cache.parent, os.W_OK):
        raise PermissionError(f"{cache.parent} is not writable")
    tmp = cache.with_name(f"{cache.name}.{os.getpid()}.tmp")
    try:
        log.info("Parsing %s into %s (streaming; minutes for a multi-GB dump)...",
                 dump.name, cache.name)
        counts = parse_mysql_dump_file(dump, tmp, user_version=version)
        os.replace(tmp, cache)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    log.info("Wrote parsed-dump cache %s (%s)", cache.name,
             ", ".join(f"{t} {n}" for t, n in sorted(counts.items())))
    return cache


def copy_sqlite(src: Union[str, "os.PathLike[str]"], dst: str) -> None:
    """Page-by-page copy of a SQLite file into a new file via the backup API:
    bounded memory, picks up a WAL source's uncommitted-to-main pages, and
    leaves `dst` in rollback-journal mode so read-only opens never need to
    create a -shm file."""
    s = sqlite3.connect(ro_uri(src), uri=True)
    d = sqlite3.connect(dst)
    try:
        s.backup(d, pages=4096)
    finally:
        d.close()
        s.close()


def build_dump_mirror(dump: Path, mirror: str, version: int) -> None:
    """Make `mirror` a private SQLite file holding a LOAD_DUMP file's tables.

    - SQLite input: copied with the backup API (the user's file is never
      opened writable and never shared with the session).
    - MySQL dump: the cache is (re)built if needed, then hard-linked to
      `mirror` — instant and no extra disk when both are on one filesystem —
      or copied when they are not. The session's release of `mirror` only
      drops that one name; the cache survives.
    - Cache directory not writable: the dump is streamed straight into
      `mirror`, which costs the full parse on every boot.
    """
    if is_sqlite_file(dump):
        copy_sqlite(dump, mirror)
        return
    try:
        cache = ensure_dump_cache(dump, version)
    except OSError as e:
        log.warning("Could not write dump cache next to %s (%s) — parsing into the "
                    "session mirror directly; every boot will re-parse", dump, e)
        parse_mysql_dump_file(dump, mirror, user_version=version)
        return
    try:
        os.link(cache, mirror)
    except OSError:
        shutil.copyfile(cache, mirror)
