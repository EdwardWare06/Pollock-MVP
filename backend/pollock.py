# Copied from Trylen's Pollock build on the Mike Box (/home/HUNT/maintenance-dashboard-pollock/backend, DEPLOYED_FROM e0fed6d), 2026-12-09.
"""Pollock Plywood Plant pages (the "records" profile of the planner).

Pollock (asset prefix PP) records far less than LaSalle or Bienville: until
July 2026 no field marks a breakdown, all dates are office dates, hours are
estimates and no part is ever issued. The LaSalle pages (PM tighten/stretch,
repeat offenders, life models) therefore have nothing to stand on. This module
builds the pages the records *can* support, and states the limit of each one:

    home        the short list for the first screen
    workload    repair orders and estimated hours per month, by area or centre
    backlog     open repair orders: live against quiet, by age and area
    pms         PM orders generated against closed, per schedule
    repeats     the same job typed again on the same machine
    components  replacement history of chains, belts, bearings... from the text
    parts       parts requests (estimated prices; nothing is issued)
    health      what is recorded, what is not, and what each gap blocks

Everything is computed once per loaded dataset from the session's SQLite
mirror (f4801, f1201, f1207, f1307, f3111, f00165, f0005) and cached.

Ages and "last 12 months" are measured from the newest order date in the data
(`as_of`), not from today: the Pollock dump is a file, not a live feed.

Text shown to users is masked: "SEE <name>" contact references and two-letter
initials tags are removed (see `mask`).

Field facts behind the choices here are in the exploration notes
(analysis/pipelines/pollock_explore/NOTES.md in the research workspace).

Run alone against a parsed dump to check the numbers:
    python3 pollock.py /path/to/mirror.sqlite [page]
"""
from __future__ import annotations

import collections as C
import datetime as dt
import re
import sqlite3
import statistics
import threading

REPAIR_TYPES = {"1", "2", "7", "S"}
PM_TYPE = "6"
OPEN_EXCLUDE = {"99", "98"}
ROLLING_AREA = "RST"
TOOL_ASSET = "44610"          # f1201 "Maintenance": shop tool orders
LIVE_DAYS = 90                # an open order is "live" when its status changed this recently
REPEAT_DAYS = 90
FIRST_MONTH = "2022-04"       # full history starts here (95 older repair orders are dropped from trends)
# Months in which the way orders are written up changed (bracket tags, initials tags, the July 2026 process).
HABIT_MONTHS = {"2026-03": "Run-time and down-time tags start", "2026-06": "Initials tags start",
                "2026-07": "New process: breakdown type, craft and photos"}

TYPE_LABEL = {"1": "Maintenance order", "2": "Breakdown (RBI)", "7": "Corrective from PM", "S": "Safety work order", "6": "PM"}


def jdate(v) -> dt.date | None:
    """JDE Julian date (CYYDDD) to a date. 0 and bad values give None."""
    try:
        d = int(v or 0)
    except (TypeError, ValueError):
        return None
    if d <= 0:
        return None
    try:
        return dt.date(1900 + d // 1000, 1, 1) + dt.timedelta(d % 1000 - 1)
    except (ValueError, OverflowError):
        return None


# ── Text ──────────────────────────────────────────────────────────────────────

_SEE_KEEP = {"THE", "IF", "WHAT", "WHY", "ABOUT", "NOTE", "NOTES", "ATTACHED", "PICTURE", "PICTURES", "PHOTO",
             "PHOTOS", "WO", "WORK", "BELOW", "ABOVE", "HOW", "WHERE", "IT", "THAT", "WHEN", "DRAWING", "PRINT",
             "HOT", "FOR", "ON", "AT", "IN", "AND", "OR", "TO", "BEFORE", "AFTER", "ABOUT"}
_SEE_RE = re.compile(r"\bSEE\s+([A-Z][A-Z.'-]*)(\s+[A-Z][A-Z.'-]*)?")
_INIT_RE = re.compile(r"^\(([A-Z]{2})\)\s*")
_TAG_KEEP = {"PM", "WO", "RT", "DT", "ST"}


def _see_sub(m: re.Match) -> str:
    first = m.group(1)
    if first in _SEE_KEEP:
        return m.group(0)
    second = (m.group(2) or "").strip()
    tail = f" {second}" if second and second in _SEE_KEEP else ""
    return f"SEE [name]{tail}"


def mask(text: str) -> str:
    """Remove person references: "SEE <name>" becomes "SEE [name]"; a leading
    two-letter initials tag such as "(JS)" is dropped."""
    m = _INIT_RE.match(text)
    if m and m.group(1) not in _TAG_KEEP:
        text = text[m.end():]
    return _SEE_RE.sub(_see_sub, text)


def full_text(dl01: str, issue: str) -> str:
    """One description from WADL01 (30 characters) and WAISSUE (its continuation).
    Since July 2026 some orders carry a short title in WADL01 and the whole
    sentence in WAISSUE; then the sentence alone is the description."""
    a = (dl01 or "").strip()
    b = (issue or "").replace("\r", " ").replace("\n", " ").strip()
    if b in ("", "."):
        return a
    if not a:
        return b
    words = [w for w in re.findall(r"[A-Z0-9#]+", a.upper()) if len(w) > 2]
    bu = b.upper()
    if words and len(a) < 28 and all(w in bu for w in words):
        return b
    return f"{a} {b}"


_ACRONYM = {"HYD", "CYL", "PM", "UHMW", "RTO", "XY", "X-Y", "WO", "W/O", "PVC", "HP", "RPM", "VFD", "PLC", "LH",
            "RH", "ID", "OD", "DBL", "SPK", "SPKS", "JSA", "MCC", "DTPM", "RTPM", "DTWO", "RTWO", "STWO", "SS", "AC"}


def nice(text: str) -> str:
    """Sentence case for the all-capitals write-ups; codes and acronyms keep their capitals."""
    text = re.sub(r"\s+", " ", text).strip()
    if not text or text.replace("[name]", "") != text.replace("[name]", "").upper():
        return text
    out = []
    for i, w in enumerate(text.split(" ")):
        core = w.strip("(),.;:")
        if core == "[name]" or core in _ACRONYM or any(ch.isdigit() for ch in core) or core.startswith("#"):
            out.append(w)
        else:
            out.append(w.lower())
    s = " ".join(out)
    for i, ch in enumerate(s):
        if ch.isalpha():
            return s[:i] + ch.upper() + s[i + 1:]
    return s


COMPONENTS = C.OrderedDict([
    ("chain", r"\bCHAINS?\b"), ("belt", r"\bBELTS?\b"), ("bearing", r"\bBEARINGS?\b|\bBRGS?\b"),
    ("cylinder", r"\bCYLINDERS?\b|\bCYLS?\b"), ("sprocket", r"\bSPROCKETS?\b|\bSPKS?\b"), ("hose", r"\bHOSES?\b"),
    ("motor", r"\bMOTORS?\b"), ("pump", r"\bPUMPS?\b"), ("gearbox", r"\bGEAR ?BOX(?:ES)?\b|\bREDUCERS?\b"),
    ("valve", r"\bVALVES?\b"), ("roller", r"\bROLLERS?\b|\bROLLS?\b"), ("saw", r"\bSAWS?\b|\bBLADES?\b"),
    ("shaft", r"\bSHAFTS?\b"), ("knife", r"\bKNIFE\b|\bKNIVES\b"), ("fan", r"\bFANS?\b"),
    ("wear plate", r"\bWEAR ?PLATES?\b|\bUHMW\b"),
])
_COMP_RE = {k: re.compile(v) for k, v in COMPONENTS.items()}
# Kinds shown on the Components page: parts that are replaced as a unit.
HISTORY_KINDS = ["chain", "belt", "bearing", "cylinder", "sprocket", "hose", "motor", "pump", "gearbox", "valve"]
_REPLACE_RE = re.compile(r"\b(REPLAC\w*|CHANG\w*|INSTALL\w*)\b")
_SAFETY_RE = re.compile(r"\bSAFETY\b")
_HOT_RE = re.compile(r"\bHOT ?WORK\b")
_TAG_RE = re.compile(r"^\((?:[A-Z/ ]{2,12}|PM[^)]*)\)\s*")
_ROUTINE_VERBS = {"GO", "INSPECT", "CHECK", "GREASE", "CLEAN", "LUBE", "LUBRICATE", "OIL", "SERVICE", "WALK", "TAKE"}
_ROUTINE_COMPS = {"saw", "knife"}


def first_component(text_upper: str) -> str:
    best, pos = "", 10 ** 6
    for k, rx in _COMP_RE.items():
        m = rx.search(text_upper)
        if m and m.start() < pos:
            best, pos = k, m.start()
    return best


def first_verb(text_upper: str) -> str:
    t = text_upper
    while True:
        m = _TAG_RE.match(t)
        if not m:
            break
        t = t[m.end():]
    m = re.match(r"[A-Z']+", t)
    w = m.group(0) if m else ""
    if w == "THE":
        return "FAULT"          # "THE ... BEARING IS LOOSE": a fault statement, not an instruction
    return {"REPLACED": "REPLACE", "CHANGED": "CHANGE", "INSTALLED": "INSTALL", "REPAIRED": "REPAIR",
            "WELDED": "WELD", "TIGHTENED": "TIGHTEN"}.get(w, w)


_NAME_RE = {k: re.compile(r"((?:#\s?\d+\s+)?(?:[A-Z0-9/'&-]+\s+){0,2})(?:" + v.replace(r"\b", "") + r")")
            for k, v in COMPONENTS.items()}
_NAME_DROP = {"THE", "A", "AN", "ON", "OF", "FOR", "AND", "ALL", "BOTH", "NEW", "OLD", "BAD", "WORN", "BROKEN",
              "REPLACE", "REPLACED", "CHANGE", "CHANGED", "INSTALL", "INSTALLED", "REPAIR", "TO", "IN", "AT", "WITH",
              "TWO", "THREE", "FOUR", "ONE", "SOME", "MISSING", "LOOSE", "THAT", "IS", "ARE", "ITS", "BY"}


def part_name(kind: str, text_upper: str) -> str:
    """The words that name the part in front of the component word: "#2 BARK CHAIN"."""
    m = _NAME_RE[kind].search(text_upper)
    if not m:
        return ""
    words = [w for w in m.group(1).split() if w not in _NAME_DROP]
    return " ".join(words)


# ── Loading ───────────────────────────────────────────────────────────────────

def _cols(conn: sqlite3.Connection, table: str) -> set[str]:
    try:
        return {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
    except sqlite3.Error:
        return set()


def _udc(conn: sqlite3.Connection, sy: str, rt: str) -> dict[str, str]:
    try:
        rows = conn.execute("SELECT TRIM(DRKY), TRIM(DRDL01) FROM f0005 WHERE TRIM(DRSY)=? AND TRIM(DRRT)=?",
                            (sy, rt)).fetchall()
    except sqlite3.Error:
        return {}
    return {k: v for k, v in rows if k and v and v != "."}


def _month_list(first: str, last: dt.date) -> list[str]:
    y, m = int(first[:4]), int(first[5:7])
    out = []
    while (y, m) <= (last.year, last.month):
        out.append(f"{y:04d}-{m:02d}")
        m += 1
        if m > 12:
            y, m = y + 1, 1
    return out


class Data:
    """All non-model Pollock orders in memory, with the lookups the pages share."""

    def __init__(self, conn: sqlite3.Connection):
        have = _cols(conn, "f4801")
        opt = lambda c: f"TRIM(COALESCE({c}, ''))" if c in have else "''"
        num = lambda c: c if c in have else "0"
        rows = conn.execute(
            "SELECT CAST(WADOCO AS INTEGER), TRIM(WATYPS), WATRDJ, WASTRX, TRIM(WASRST), "
            f"{opt('WAWR03')}, {opt('WAWR01')}, TRIM(WAAPID), TRIM(COALESCE(WADL01,'')), {opt('WAISSUE')}, "
            f"{num('WAHRSO')}, {opt('WAPRTS')}, {opt('WAWR10')}, {opt('WAWR07')}, {opt('WAWR02')}, {num('WAHRSA')} "
            "FROM f4801 WHERE TRIM(WATYPS) IN ('1','2','7','S','6')").fetchall()
        self.area_label = _udc(conn, "00", "W3")
        self.centre_label = _udc(conn, "00", "W1")
        self.status_label = {k: v.rstrip(".") for k, v in _udc(conn, "00", "SS").items()}
        self.srv_label = _udc(conn, "12", "ST")

        # Asset register: code -> name, parent, children.
        self.asset_name: dict[str, str] = {}
        self.asset_status: dict[str, str] = {}
        numb, parent_no = {}, {}
        for code, name, par, no, st in conn.execute(
                "SELECT TRIM(FAAPID), TRIM(COALESCE(FADL01,'')), FAAAID, FANUMB, TRIM(COALESCE(FAEQST,'')) FROM f1201"):
            # Some names carry a stray "Â" and a no-break space from a double-encoded source ("Â #2 Press").
            self.asset_name[code] = re.sub(r"\s+", " ", name.replace("\u00c2", " ").replace("\u00a0", " ")).strip()
            self.asset_status[code] = st
            numb[int(no or 0)] = code
            parent_no[code] = int(par or 0)
        self.parent = {c: numb.get(p, "") for c, p in parent_no.items() if numb.get(p, "") != c}
        kids = C.Counter(p for p in self.parent.values() if p)
        self.is_leaf = {c: kids.get(c, 0) == 0 for c in self.asset_name}

        self.orders: list[dict] = []
        for wo, typ, trdj, strx, st, a3, a1, apid, dl, iss, hrs, pri, w10, w07, w02, hrsa in rows:
            d = jdate(trdj)
            if d is None:
                continue
            raw = full_text(dl, iss)
            text = mask(raw)
            up = text.upper()
            area = "TOOLS" if apid == TOOL_ASSET else (a3 or "")
            self.orders.append({
                "wo": int(wo), "type": typ, "d": d, "ym": d.strftime("%Y-%m"), "done": jdate(strx), "st": st,
                "area": area, "centre": a1 or "", "asset": apid, "text": nice(text), "up": up,
                "h": float(hrs or 0) / 100.0, "pri": pri, "w10": w10, "w07": w07, "w02": w02,
                "ha": float(hrsa or 0) / 100.0, "repair": typ in REPAIR_TYPES,
            })
        self.area_label["TOOLS"] = "Shop tools"
        today = dt.date.today()
        self.as_of = max((o["d"] for o in self.orders if o["d"] <= today), default=today)
        self.months = _month_list(FIRST_MONTH, self.as_of)
        self.mi = {m: i for i, m in enumerate(self.months)}
        self.repair = [o for o in self.orders if o["repair"] and o["st"] != "98"]
        self.pm = [o for o in self.orders if o["type"] == PM_TYPE]
        self.by_wo = {o["wo"]: o for o in self.orders}
        self.y1 = self.as_of - dt.timedelta(days=365)       # start of "last 12 months"
        self.y2 = self.as_of - dt.timedelta(days=730)

    def area(self, code: str) -> str:
        return self.area_label.get(code, code or "No area")

    def centre(self, code: str) -> str:
        return self.centre_label.get(code, code or "No centre")

    def aname(self, code: str) -> str:
        return self.asset_name.get(code, "")

    def ref(self, o: dict) -> dict:
        """The fields a list row needs for one order."""
        return {"wo": o["wo"], "d": o["d"].isoformat(), "t": o["text"], "a": o["asset"], "an": self.aname(o["asset"]),
                "ar": self.area(o["area"]), "st": self.status_label.get(o["st"], o["st"]), "open": o["st"] not in OPEN_EXCLUDE,
                "ty": TYPE_LABEL.get(o["type"], o["type"]), "h": o["h"]}


# ── Pages ─────────────────────────────────────────────────────────────────────

def _series(n: int) -> list[float]:
    return [0] * n


def workload(D: Data, conn=None) -> dict:
    nm = len(D.months)

    def group(key_fn, label_fn):
        g: dict[str, dict] = {}
        for o in D.orders:
            i = D.mi.get(o["ym"])
            if i is None or o["st"] == "98":
                continue
            k = key_fn(o)
            e = g.setdefault(k, {"key": k, "label": label_fn(k), "n": _series(nm), "h": _series(nm), "pm": _series(nm),
                                 "pmh": _series(nm)})
            if o["repair"]:
                e["n"][i] += 1
                e["h"][i] += o["h"]
            elif o["type"] == PM_TYPE:
                e["pm"][i] += 1
                e["pmh"][i] += o["h"]
        out = []
        for e in g.values():
            e["h"] = [round(x, 1) for x in e["h"]]
            e["pmh"] = [round(x, 1) for x in e["pmh"]]
            e["last12"] = sum(e["n"][-12:])
            e["prev12"] = sum(e["n"][-24:-12])
            e["h12"] = round(sum(e["h"][-12:]), 1)
            e["pm12"] = sum(e["pm"][-12:])
            out.append(e)
        out.sort(key=lambda e: -e["last12"])
        return out

    areas = group(lambda o: o["area"], D.area)
    centres = group(lambda o: o["centre"], D.centre)

    # Per area and per centre, last 12 months: the machines and the components that carry the work.
    def detail(key):
        mach, comp = C.defaultdict(C.Counter), C.defaultdict(C.Counter)
        for o in D.repair:
            if o["d"] <= D.y1:
                continue
            mach[o[key]][o["asset"]] += 1
            c = first_component(o["up"])
            if c:
                comp[o[key]][c] += 1
        return {k: {"machines": [{"a": a, "an": D.aname(a), "n": n} for a, n in mach[k].most_common(8)],
                    "components": [{"c": c, "n": n} for c, n in comp[k].most_common(6)]} for k in mach}

    da, dc = detail("area"), detail("centre")
    for e in areas:
        e.update(da.get(e["key"], {"machines": [], "components": []}))
    for e in centres:
        e.update(dc.get(e["key"], {"machines": [], "components": []}))
    tot = [sum(e["n"][i] for e in areas) for i in range(nm)]
    return {"as_of": D.as_of.isoformat(), "months": D.months, "areas": areas, "centres": centres, "total": tot,
            "habit_months": HABIT_MONTHS,
            "summary": {"last12": sum(tot[-12:]), "prev12": sum(tot[-24:-12]),
                        "h12": round(sum(sum(e["h"][-12:]) for e in areas), 0),
                        "pm12": sum(e["pm12"] for e in areas)}}


def _last_change(conn: sqlite3.Connection) -> dict[int, dt.date]:
    """Newest status row per order (f1307): effective date, else the update date."""
    out: dict[int, dt.date] = {}
    try:
        rows = conn.execute("SELECT CAST(F1DOCO AS INTEGER), MAX(CASE WHEN F1EFTB > 0 THEN F1EFTB ELSE F1UPMJ END), "
                            "MAX(F1UPMJ) FROM f1307 GROUP BY 1")
    except sqlite3.Error:
        return out
    for wo, a, b in rows:
        d = jdate(max(a or 0, b or 0))
        if d:
            out[int(wo)] = d
    return out


def _parts_by_wo(conn: sqlite3.Connection) -> dict[int, float]:
    try:
        return {int(w): float(v or 0) / 100.0 for w, v in
                conn.execute("SELECT CAST(WMDOCO AS INTEGER), SUM(WMEA) FROM f3111 GROUP BY 1")}
    except sqlite3.Error:
        return {}


AGE_BANDS = [(0, 30, "0–30 days"), (31, 90, "1–3 months"), (91, 180, "3–6 months"), (181, 365, "6–12 months"),
             (366, 730, "1–2 years"), (731, 10 ** 6, "over 2 years")]


def backlog(D: Data, conn: sqlite3.Connection) -> dict:
    last, parts = _last_change(conn), _parts_by_wo(conn)
    rows = []
    for o in D.orders:
        if not o["repair"] or o["st"] in OPEN_EXCLUDE:
            continue
        age = (D.as_of - o["d"]).days
        lc = last.get(o["wo"], o["d"])
        quiet = (D.as_of - lc).days
        r = D.ref(o)
        r.update({"age": age, "changed": lc.isoformat(), "quiet": quiet, "live": quiet <= LIVE_DAYS,
                  "parts": round(parts.get(o["wo"], 0.0)), "stc": o["st"], "area": o["area"],
                  "band": next(i for i, (a, b, _) in enumerate(AGE_BANDS) if a <= age <= b),
                  "safety": bool(_SAFETY_RE.search(o["up"]))})
        rows.append(r)
    rows.sort(key=lambda r: (not r["live"], -r["age"]))
    bands = [{"label": lab, "live": sum(1 for r in rows if r["band"] == i and r["live"]),
              "quiet": sum(1 for r in rows if r["band"] == i and not r["live"])} for i, (_, _, lab) in enumerate(AGE_BANDS)]
    by_area = C.defaultdict(lambda: {"live": 0, "quiet": 0})
    by_status = C.defaultdict(lambda: {"live": 0, "quiet": 0})
    for r in rows:
        k = "live" if r["live"] else "quiet"
        by_area[r["area"]][k] += 1
        by_status[r["stc"]][k] += 1
    # Open PMs are kept apart: most are rolling-stock PMs that nobody closes.
    open_pm = [o for o in D.pm if o["st"] not in OPEN_EXCLUDE]
    pm_tasks = C.Counter((o["area"], o["text"]) for o in open_pm)
    ages = sorted((D.as_of - o["d"]).days for o in open_pm)
    return {
        "as_of": D.as_of.isoformat(), "live_days": LIVE_DAYS, "rows": rows, "bands": bands,
        "areas": sorted(({"key": k, "label": D.area(k), **v} for k, v in by_area.items()), key=lambda e: -(e["live"] + e["quiet"])),
        "statuses": sorted(({"key": k, "label": D.status_label.get(k, k), **v} for k, v in by_status.items()), key=lambda e: e["key"]),
        "summary": {"open": len(rows), "live": sum(1 for r in rows if r["live"]), "quiet": sum(1 for r in rows if not r["live"]),
                    "over_year": sum(1 for r in rows if r["age"] > 365), "awaiting_parts": sum(1 for r in rows if r["stc"] == "35"),
                    "parts": sum(r["parts"] for r in rows), "oldest": max((r["age"] for r in rows), default=0)},
        "open_pms": {"total": len(open_pm), "rolling": sum(1 for o in open_pm if o["area"] == ROLLING_AREA),
                     "median_age": ages[len(ages) // 2] if ages else 0,
                     "tasks": [{"t": t, "ar": D.area(a), "n": n} for (a, t), n in pm_tasks.most_common(8)]},
    }


def _freq(label: str) -> str:
    """Plain frequency from a service-type code. "WEEKLY02" is weekly task list 2, not "every 2 weeks"."""
    u = label.upper()
    m = re.match(r"(WEEKLY|2 WEEK|3 WEEK|4 WEEK|6 WEEK|MONTHLY|2 MONTH|3 MONTH|4 MONTH|6 MONTH|QTRLY|YEARLY|ANNUAL|DAILY|SHIFT)", u)
    if not m:
        return label.title()
    base = {"WEEKLY": "Weekly", "2 WEEK": "Every 2 weeks", "3 WEEK": "Every 3 weeks", "4 WEEK": "Every 4 weeks",
            "6 WEEK": "Every 6 weeks", "MONTHLY": "Monthly", "2 MONTH": "Every 2 months", "3 MONTH": "Every 3 months",
            "4 MONTH": "Every 4 months", "6 MONTH": "Every 6 months", "QTRLY": "Quarterly", "YEARLY": "Yearly",
            "ANNUAL": "Yearly", "DAILY": "Daily", "SHIFT": "Each shift"}[m.group(1)]
    rest = u[m.end():].strip()
    return f"{base} · list {int(rest)}" if rest.isdigit() else base


def pms(D: Data, conn: sqlite3.Connection) -> dict:
    sched: dict[int, tuple[str, str]] = {}
    interval_set = 0
    keys = set()
    try:
        for wo, apid, srvt, days in conn.execute(
                "SELECT CAST(FWWONA AS INTEGER), TRIM(FWAPID), TRIM(FWSRVT), FWSRVD FROM f1207"):
            sched[int(wo or 0)] = (apid, srvt)
        for apid, srvt, days in conn.execute(
                "SELECT TRIM(FWAPID), TRIM(FWSRVT), MAX(FWSRVD) FROM f1207 GROUP BY 1, 2, FWDOCO"):
            keys.add((apid, srvt, len(keys)))      # one key per (asset, service type, model order)
            interval_set += 1 if (days or 0) > 0 else 0
    except sqlite3.Error:
        pass
    # Batch closes: status-99 rows of PMs that share an update date and minute with 19 others or more.
    batch = closes = 0
    try:
        pm_wos = {o["wo"] for o in D.pm}
        stamp = C.Counter()
        rows99 = conn.execute("SELECT CAST(F1DOCO AS INTEGER), F1UPMJ, CAST(F1UPMT / 100 AS INTEGER) FROM f1307 "
                              "WHERE TRIM(F1EWST) = '99'").fetchall()
        rows99 = [r for r in rows99 if int(r[0]) in pm_wos]
        for _, d, m in rows99:
            stamp[(d, m)] += 1
        closes = len(rows99)
        batch = sum(n for n in stamp.values() if n >= 20)
    except sqlite3.Error:
        pass

    nm = len(D.months)
    mon = {k: {"gen": _series(nm), "closed": _series(nm), "open": _series(nm), "cancelled": _series(nm)}
           for k in ("plant", "rolling")}
    S: dict[tuple, dict] = {}
    for o in D.pm:
        grp = "rolling" if o["area"] == ROLLING_AREA else "plant"
        state = "closed" if o["st"] == "99" else "cancelled" if o["st"] == "98" else "open"
        i = D.mi.get(o["ym"])
        if i is not None:
            mon[grp]["gen"][i] += 1
            mon[grp][state][i] += 1
        key = sched.get(o["wo"]) or ("manual", o["asset"], o["text"])
        e = S.setdefault(key, {"titles": C.Counter(), "areas": C.Counter(), "gen": 0, "closed": 0, "open": 0,
                               "cancelled": 0, "gen12": 0, "closed12": 0, "open12": 0, "last_closed": None,
                               "last_gen": None, "lag": [], "manual": key[0] == "manual", "asset": o["asset"],
                               "srvt": key[1] if key[0] != "manual" else ""})
        e["titles"][o["text"]] += 1
        e["areas"][o["area"]] += 1
        e["gen"] += 1
        e[state] += 1
        if o["d"] > D.y1:
            e["gen12"] += 1
            if state != "cancelled":
                e[f"{state}12"] += 1
        if state == "closed" and o["done"]:
            e["last_closed"] = max(e["last_closed"] or o["done"], o["done"])
            e["lag"].append((o["done"] - o["d"]).days)
        e["last_gen"] = max(e["last_gen"] or o["d"], o["d"])
    rows = []
    for key, e in S.items():
        if e["manual"] and e["gen"] < 3:
            continue
        area = e["areas"].most_common(1)[0][0]
        srv = e["srvt"]
        rows.append({
            "id": "|".join(str(k) for k in key)[:120], "name": e["titles"].most_common(1)[0][0], "asset": e["asset"],
            "an": D.aname(e["asset"]), "area": area, "ar": D.area(area), "rolling": area == ROLLING_AREA,
            "srvt": srv, "freq": "By hand" if e["manual"] else _freq(srv), "gen": e["gen"], "closed": e["closed"],
            "open": e["open"], "cancelled": e["cancelled"], "gen12": e["gen12"], "closed12": e["closed12"],
            "open12": e["open12"], "last_closed": e["last_closed"].isoformat() if e["last_closed"] else None,
            "last_gen": e["last_gen"].isoformat() if e["last_gen"] else None,
            "lag": int(statistics.median(e["lag"])) if e["lag"] else None,
            "since_close": (D.as_of - e["last_closed"]).days if e["last_closed"] else None,
        })
    rows.sort(key=lambda r: (-r["open"], r["name"]))

    def share(grp):
        g, c = sum(mon[grp]["gen"][-12:]), sum(mon[grp]["closed"][-12:])
        return {"gen": g, "closed": c, "open": sum(mon[grp]["open"][-12:]), "cancelled": sum(mon[grp]["cancelled"][-12:]),
                "share": (c / g) if g else None}

    return {"as_of": D.as_of.isoformat(), "months": D.months, "monthly": mon, "rows": rows,
            "summary": {"plant": share("plant"), "rolling": share("rolling"), "schedules": len(keys),
                        "interval_set": interval_set, "closes": closes, "batch_closes": batch,
                        "batch_share": (batch / closes) if closes else None,
                        "open_total": sum(1 for o in D.pm if o["st"] not in OPEN_EXCLUDE),
                        "open_rolling": sum(1 for o in D.pm if o["st"] not in OPEN_EXCLUDE and o["area"] == ROLLING_AREA)}}


def repeats(D: Data, conn=None) -> dict:
    G: dict[tuple, list] = C.defaultdict(list)
    for o in D.repair:
        comp = first_component(o["up"])
        if not comp:
            continue
        G[(o["asset"], first_verb(o["up"]), comp)].append(o)
    rows, with_repeat = [], 0
    for (asset, verb, comp), L in G.items():
        if len(L) < 2:
            continue
        L.sort(key=lambda o: o["d"])
        gaps = [(b["d"] - a["d"]).days for a, b in zip(L, L[1:])]
        close = sum(1 for g in gaps if g <= REPEAT_DAYS)
        if close:
            with_repeat += 1
        n12 = sum(1 for o in L if o["d"] > D.y1)
        if not (n12 >= 3 and close >= 1):
            continue
        gaps12 = [g for g, o in zip(gaps, L[1:]) if o["d"] > D.y1]
        routine = verb in _ROUTINE_VERBS or comp in _ROUTINE_COMPS
        names = C.Counter(n for n in (part_name(comp, o["up"]) for o in L if o["d"] > D.y1) if n)
        rows.append({
            "id": f"{asset}|{verb}|{comp}", "asset": asset, "an": D.aname(asset), "area": L[-1]["area"], "ar": D.area(L[-1]["area"]),
            "verb": verb.capitalize() if verb != "FAULT" else "Fault reported", "comp": comp, "n": len(L), "n12": n12,
            "n_prev": sum(1 for o in L if D.y2 < o["d"] <= D.y1), "close": close,
            "gap": int(statistics.median(gaps12)) if gaps12 else None, "last": L[-1]["d"].isoformat(), "routine": routine,
            "named": [n.title() for n, _ in names.most_common(3)],
            "dates": [o["d"].isoformat() for o in L if o["d"] > D.y2],
            "orders": [D.ref(o) for o in reversed(L[-12:])],
        })
    rows.sort(key=lambda r: (r["routine"], -r["n12"], -r["n"]))
    return {"as_of": D.as_of.isoformat(), "repeat_days": REPEAT_DAYS, "rows": rows,
            "summary": {"groups": len(rows), "routine": sum(1 for r in rows if r["routine"]),
                        "with_repeat_all_time": with_repeat, "keys": len(G),
                        "orders12": sum(r["n12"] for r in rows if not r["routine"])}}


def components(D: Data, conn=None) -> dict:
    first_year = int(FIRST_MONTH[:4])
    years = list(range(first_year, D.as_of.year + 1))
    out = {}
    for kind in HISTORY_KINDS:
        rx = _COMP_RE[kind]
        per: dict[str, list] = C.defaultdict(list)
        by_year = C.Counter()
        mentions = 0
        for o in D.repair:
            if not rx.search(o["up"]):
                continue
            mentions += 1
            if not _REPLACE_RE.search(o["up"]):
                continue
            per[o["asset"]].append(o)
            by_year[o["d"].year] += 1
        rows = []
        for asset, L in per.items():
            if len(L) < 3:
                continue
            L.sort(key=lambda o: o["d"])
            gaps = [(b["d"] - a["d"]).days for a, b in zip(L, L[1:])]
            names = C.Counter(n for n in (part_name(kind, o["up"]) for o in L) if n)
            rows.append({"asset": asset, "an": D.aname(asset), "ar": D.area(L[-1]["area"]), "n": len(L),
                         "n12": sum(1 for o in L if o["d"] > D.y1), "gap": int(statistics.median(gaps)),
                         "last": L[-1]["d"].isoformat(), "since": (D.as_of - L[-1]["d"]).days,
                         "dates": [o["d"].isoformat() for o in L],
                         "named": [{"n": n.title(), "c": c} for n, c in names.most_common(4)],
                         "orders": [D.ref(o) for o in reversed(L[-10:])]})
        rows.sort(key=lambda r: (-r["n12"], -r["n"]))
        out[kind] = {"events": sum(len(L) for L in per.values()), "mentions": mentions, "assets": len(per),
                     "by_year": [by_year.get(y, 0) for y in years], "rows": rows}
    return {"as_of": D.as_of.isoformat(), "first": f"{FIRST_MONTH}-01", "years": years, "kinds": HISTORY_KINDS, "by_kind": out}


def parts(D: Data, conn: sqlite3.Connection) -> dict:
    try:
        lines = conn.execute("SELECT CAST(WMDOCO AS INTEGER), TRIM(COALESCE(WMDSC1,'')), TRIM(COALESCE(WMLNTY,'')), "
                             "WMEA, WMUORG, WMTRQT, WMTRDJ, TRIM(COALESCE(WMCPIL,'')) FROM f3111").fetchall()
    except sqlite3.Error:
        lines = []
    first_year = int(FIRST_MONTH[:4])
    years = list(range(first_year, D.as_of.year + 1))
    Y = {y: {"year": y, "lines": 0, "direct": 0.0, "stock": 0.0, "orders": set()} for y in years}
    items: dict[str, dict] = {}
    area_amt, big = C.Counter(), []
    issued = 0
    for wo, desc, lnty, ea, qty, trqt, trdj, item in lines:
        o = D.by_wo.get(int(wo))
        d = jdate(trdj) or (o["d"] if o else None)
        amt = float(ea or 0) / 100.0
        issued += 1 if (trqt or 0) > 0 else 0
        if d and d.year in Y:
            y = Y[d.year]
            y["lines"] += 1
            y["direct" if lnty == "J" else "stock"] += amt
            y["orders"].add(int(wo))
        key = re.sub(r"\s+", " ", desc.upper()).strip()
        if key:
            e = items.setdefault(key, {"desc": nice(key), "lines": 0, "amount": 0.0, "last": None, "stock": lnty != "J", "orders": set()})
            e["lines"] += 1
            e["amount"] += amt
            e["orders"].add(int(wo))
            if d:
                e["last"] = max(e["last"] or d, d)
        if o:
            if d and d > D.y1:
                area_amt[o["area"]] += amt
            big.append((amt, desc, lnty, d, o))
    repair_by_year = C.Counter(o["d"].year for o in D.repair)
    yrs = [{"year": y["year"], "lines": y["lines"], "direct": round(y["direct"]), "stock": round(y["stock"]),
            "orders": len(y["orders"]), "share": (len(y["orders"]) / repair_by_year[y["year"]]) if repair_by_year[y["year"]] else None}
           for y in Y.values()]
    top = sorted(items.values(), key=lambda e: -e["lines"])[:40]
    big.sort(key=lambda b: -b[0])
    return {
        "as_of": D.as_of.isoformat(), "years": yrs,
        "items": [{"desc": e["desc"], "lines": e["lines"], "amount": round(e["amount"]), "orders": len(e["orders"]),
                   "last": e["last"].isoformat() if e["last"] else None, "stock": e["stock"]} for e in top],
        "largest": [{"amount": round(a), "desc": nice(desc.upper()), "direct": ln == "J", "d": d.isoformat() if d else None,
                     **{k: v for k, v in D.ref(o).items() if k in ("wo", "t", "a", "an", "ar")}} for a, desc, ln, d, o in big[:25]],
        "areas": [{"key": k, "label": D.area(k), "amount": round(v)} for k, v in area_amt.most_common(12)],
        "summary": {"lines": len(lines), "amount": round(sum(float(l[3] or 0) for l in lines) / 100.0), "issued": issued,
                    "direct_share": (sum(1 for l in lines if l[2] == "J") / len(lines)) if lines else None,
                    "orders": len({int(l[0]) for l in lines}),
                    "amount12": round(sum(area_amt.values())),
                    "awaiting": sum(1 for o in D.orders if o["repair"] and o["st"] == "35")},
    }


def health(D: Data, conn: sqlite3.Connection) -> dict:
    recent = [o for o in D.repair if o["d"] > D.y1]
    n = len(recent) or 1
    months = D.months[-14:]
    files = C.Counter()
    try:
        for key, upmj in conn.execute("SELECT TRIM(GDTXKY), GDUPMJ FROM f00165 WHERE GDGTMOTYPE = 1"):
            k = str(key).split("|")[0].strip()
            if k.isdigit() and int(k) in D.by_wo:
                files[D.by_wo[int(k)]["ym"]] += 1
    except sqlite3.Error:
        pass
    try:
        keys = conn.execute("SELECT COUNT(*), SUM(CASE WHEN d > 0 THEN 1 ELSE 0 END) FROM "
                            "(SELECT MAX(FWSRVD) AS d FROM f1207 GROUP BY TRIM(FWAPID), TRIM(FWSRVT), FWDOCO)").fetchone()
    except sqlite3.Error:
        keys = (0, 0)
    try:
        pl = conn.execute("SELECT COUNT(*), SUM(CASE WHEN WMTRQT > 0 THEN 1 ELSE 0 END) FROM f3111").fetchone()
    except sqlite3.Error:
        pl = (0, 0)
    try:
        lab = conn.execute("SELECT COUNT(*), SUM(CASE WHEN WLLABA > 0 THEN 1 ELSE 0 END) FROM f3112").fetchone()
    except sqlite3.Error:
        lab = (0, 0)
    closed = [o for o in recent if o["st"] == "99" and o["done"]]
    monthly = []
    for m in months:
        L = [o for o in D.repair if o["ym"] == m]
        k = len(L) or 1
        monthly.append({"month": m, "orders": len(L), "breakdown": sum(1 for o in L if o["type"] == "2" or o["w10"] == "BD"),
                        "from_pm": sum(1 for o in L if o["type"] == "7"),
                        "state": sum(1 for o in L if o["w10"]) / k, "craft": sum(1 for o in L if o["w07"]) / k,
                        "priority": sum(1 for o in L if o["pri"] in ("1", "2", "3")) / k, "files": files.get(m, 0)})
    share = lambda f: sum(1 for o in recent if f(o)) / n
    new = [o for o in D.repair if o["ym"] >= "2026-07"]
    nn = len(new) or 1
    fields = [
        {"key": "text", "what": "What was done", "how": "The description on the order", "share": share(lambda o: len(o["text"]) > 8), "state": "ok",
         "note": "One sentence on almost every order. This is the best record the plant has."},
        {"key": "area", "what": "Which area", "how": "Area code", "share": share(lambda o: bool(o["area"])), "state": "ok", "note": ""},
        {"key": "centre", "what": "Which machine centre", "how": "Machine centre code", "share": share(lambda o: bool(o["centre"])), "state": "ok", "note": ""},
        {"key": "asset", "what": "Which machine", "how": "Asset code on the order", "share": share(lambda o: bool(o["asset"])), "state": "part",
         "note": "Filled on every order, but most codes name a machine or an area. The codes in the history were rewritten in 2026."},
        {"key": "leaf", "what": "Which part of the machine", "how": "Order placed on the lowest asset code", "share": share(lambda o: D.is_leaf.get(o["asset"], False)), "state": "part",
         "note": "The new register has sub-assembly codes. Few orders use them yet."},
        {"key": "est", "what": "Estimated hours", "how": "Hours estimate", "share": share(lambda o: o["h"] > 0), "state": "part",
         "note": "Round default values (1.0, 0.75, 0.5 h). Use them to compare areas, not to count labour."},
        {"key": "breakdown", "what": "Was it a breakdown", "how": "Type RBI, or state BD", "share": sum(1 for o in new if o["type"] == "2" or o["w10"] == "BD") / nn,
         "count": sum(1 for o in new if o["type"] == "2" or o["w10"] == "BD"), "since": "2026-07", "state": "no",
         "note": "No field marked a breakdown before July 2026. Since then only a few orders carry the mark."},
        {"key": "state", "what": "Was the machine running", "how": "State code (break down, running, scheduled)", "share": sum(1 for o in new if o["w10"]) / nn, "since": "2026-07", "state": "part",
         "note": "Started in July 2026. Almost every filled value is 'scheduled'."},
        {"key": "craft", "what": "Which craft", "how": "Craft code", "share": sum(1 for o in new if o["w07"]) / nn, "since": "2026-07", "state": "part", "note": "Started in July 2026."},
        {"key": "workdate", "what": "When the work was done", "how": "Completion date", "share": 0.0, "state": "no",
         "note": "The completion date is the day the office closed the order. Orders are entered and closed Monday to Friday only."},
        {"key": "actual", "what": "Hours worked", "how": "Actual hours on the order or its labour line", "share": share(lambda o: o["ha"] > 0), "count": int(lab[1] or 0), "state": "no",
         "note": f"{int(lab[1] or 0)} of {int(lab[0] or 0):,} labour lines hold actual hours."},
        {"key": "issued", "what": "Parts used", "how": "Parts issued to the order", "share": (float(pl[1] or 0) / pl[0]) if pl[0] else 0.0, "state": "no",
         "note": "Parts lines are requests with an estimated price. No line is issued."},
        {"key": "interval", "what": "How often each PM is due", "how": "Interval in days on the PM schedule", "share": (float(keys[1] or 0) / keys[0]) if keys[0] else 0.0, "state": "no",
         "note": f"{int(keys[1] or 0)} of {int(keys[0] or 0)} schedules hold an interval. The frequency is only in the schedule name."},
    ]
    if closed:
        same = sum(1 for o in closed if (o["done"] - o["d"]).days <= 0) / len(closed)
    else:
        same = 0.0
    return {"as_of": D.as_of.isoformat(), "fields": fields, "monthly": monthly,
            "summary": {"orders12": len(recent), "ok": sum(1 for f in fields if f["state"] == "ok"),
                        "part": sum(1 for f in fields if f["state"] == "part"), "no": sum(1 for f in fields if f["state"] == "no"),
                        "new_orders": len(new), "same_day_close": same}}


def home(D: Data, conn: sqlite3.Connection) -> dict:
    w, b, p, r, h = (page(D, conn, k) for k in ("workload", "backlog", "pms", "repeats", "health"))
    rising = sorted((a for a in w["areas"] if a["prev12"] >= 40), key=lambda a: -(a["last12"] - a["prev12"]))[:1]
    quiet_parts = sorted((x for x in b["rows"] if not x["live"] and x["parts"] > 0), key=lambda x: -x["parts"])[:2]
    top_rep = [x for x in r["rows"] if not x["routine"]][:3]
    bd = next((f for f in h["fields"] if f["key"] == "breakdown"), {})
    return {
        "as_of": D.as_of.isoformat(), "first": D.months[0], "orders": len(D.orders),
        "tiles": {"repair12": w["summary"]["last12"], "repair_prev12": w["summary"]["prev12"],
                  "open": b["summary"]["open"], "live": b["summary"]["live"], "quiet": b["summary"]["quiet"],
                  "pm_share": p["summary"]["plant"]["share"], "pm_gen": p["summary"]["plant"]["gen"],
                  "repeat_groups": r["summary"]["groups"] - r["summary"]["routine"],
                  "breakdowns": bd.get("count", 0), "gaps": h["summary"]["no"]},
        "spark": w["total"][-24:], "spark_months": w["months"][-24:],
        "repeats": [{k: x[k] for k in ("id", "asset", "an", "ar", "verb", "comp", "n12", "gap", "named")} for x in top_rep],
        "quiet_parts": [{k: x[k] for k in ("wo", "t", "a", "an", "ar", "age", "parts", "st")} for x in quiet_parts],
        "rising": [{"key": a["key"], "label": a["label"], "last12": a["last12"], "prev12": a["prev12"]} for a in rising],
    }


def find_orders(D: Data, args: dict) -> dict:
    """Drill-down list behind a chart mark or a table row: newest first, at most `limit`."""
    area, centre, asset = args.get("area"), args.get("centre"), args.get("asset")
    comp, month, q = args.get("comp"), args.get("month"), (args.get("q") or "").strip().upper()
    kind = args.get("kind") or "repair"
    rx = _COMP_RE.get(comp) if comp else None
    try:
        limit = max(1, min(500, int(args.get("limit") or 200)))
    except ValueError:
        limit = 200
    out = []
    for o in D.orders:
        if o["st"] == "98":
            continue
        if kind == "repair" and not o["repair"]:
            continue
        if kind == "pm" and o["type"] != PM_TYPE:
            continue
        if area is not None and o["area"] != area:
            continue
        if centre is not None and o["centre"] != centre:
            continue
        if asset and o["asset"] != asset:
            continue
        if month and o["ym"] != month:
            continue
        if rx and not rx.search(o["up"]):
            continue
        if args.get("replaced") and not _REPLACE_RE.search(o["up"]):
            continue
        if args.get("safety") and not _SAFETY_RE.search(o["up"]):
            continue
        if q and q not in o["up"] and q not in o["asset"] and q != str(o["wo"]):
            continue
        out.append(o)
    out.sort(key=lambda o: o["d"], reverse=True)
    return {"total": len(out), "rows": [D.ref(o) for o in out[:limit]]}


def order_detail(D: Data, conn: sqlite3.Connection, wo) -> dict:
    """One order for the drawer: masked text, the status path and the parts requests. No user ids."""
    try:
        o = D.by_wo.get(int(str(wo).split(".")[0]))
    except ValueError:
        o = None
    if o is None:
        raise KeyError(wo)
    path = []
    try:
        for st, eff, upd in conn.execute("SELECT TRIM(F1EWST), F1EFTB, F1UPMJ FROM f1307 WHERE CAST(F1DOCO AS INTEGER) = ? "
                                         "ORDER BY CASE WHEN F1EFTB > 0 THEN F1EFTB ELSE F1UPMJ END, F1UPMJ, F1UPMT", (o["wo"],)):
            d = jdate(eff) or jdate(upd)
            path.append({"code": st, "label": D.status_label.get(st, st), "d": d.isoformat() if d else None})
    except sqlite3.Error:
        pass
    lines = []
    try:
        for desc, lnty, ea, qty, um in conn.execute("SELECT TRIM(COALESCE(WMDSC1,'')), TRIM(COALESCE(WMLNTY,'')), WMEA, WMUORG, "
                                                    "TRIM(COALESCE(WMUM,'')) FROM f3111 WHERE CAST(WMDOCO AS INTEGER) = ?", (o["wo"],)):
            lines.append({"desc": nice(desc.upper()), "direct": lnty == "J", "amount": round(float(ea or 0) / 100.0, 2),
                          "qty": float(qty or 0), "um": um})
    except sqlite3.Error:
        pass
    files = 0
    try:
        files = conn.execute("SELECT COUNT(*) FROM f00165 WHERE GDGTMOTYPE = 1 AND TRIM(GDTXKY) = ?", (str(o["wo"]),)).fetchone()[0]
    except sqlite3.Error:
        pass
    chain, code, seen = [], o["asset"], set()
    while code and code not in seen and len(chain) < 8:
        seen.add(code)
        chain.append({"a": code, "an": D.aname(code)})
        code = D.parent.get(code, "")
    r = D.ref(o)
    r.update({"closed": o["done"].isoformat() if o["done"] else None, "type": o["type"], "centre": D.centre(o["centre"]) if o["centre"] else "",
              "priority": {"1": "1 Emergency", "2": "2 Urgent", "3": "3 Normal", "4": "4 Low priority"}.get(o["pri"], ""),
              "state": {"BD": "Break down", "RUN": "Running", "SCH": "Scheduled"}.get(o["w10"], o["w10"]),
              "plan": {"SD": "Shut down", "RUN": "Machine running"}.get(o["w02"], o["w02"]), "craft": o["w07"],
              "path": path, "parts": lines, "files": files, "where": list(reversed(chain)),
              "safety": bool(_SAFETY_RE.search(o["up"])), "hot": bool(_HOT_RE.search(o["up"]))})
    return r


PAGES = {"home": home, "workload": workload, "backlog": backlog, "pms": pms, "repeats": repeats,
         "components": components, "parts": parts, "health": health}

# One Data and one result per page for each loaded dataset. Keyed by the mirror
# file (or the connection), so a refreshed dataset is computed again.
_lock = threading.Lock()
_cache: dict = {}


def _data(conn: sqlite3.Connection, token) -> tuple[Data, dict]:
    with _lock:
        hit = _cache.get("entry")
        if hit and hit[0] == token:
            return hit[1], hit[2]
        D = Data(conn)
        _cache["entry"] = (token, D, {})
        return D, _cache["entry"][2]


def page(D: Data, conn: sqlite3.Connection, name: str, store: dict | None = None) -> dict:
    store = store if store is not None else getattr(D, "_pages", None)
    if store is None:
        store = D._pages = {}
    if name not in store:
        store[name] = PAGES[name](D, conn)
    return store[name]


def get(conn: sqlite3.Connection, token, name: str, args: dict | None = None) -> dict:
    """Entry point for the API: one page, or the order drill-down (`orders`)."""
    D, store = _data(conn, token)
    D._pages = store
    if name == "orders":
        return find_orders(D, args or {})
    if name == "order":
        return order_detail(D, conn, (args or {}).get("wo", ""))
    if name == "meta":
        return {"as_of": D.as_of.isoformat(), "orders": len(D.orders), "repair": len(D.repair), "pm": len(D.pm),
                "first": D.months[0], "areas": [{"key": k, "label": v} for k, v in sorted(D.area_label.items(), key=lambda kv: kv[1])]}
    if name not in PAGES:
        raise KeyError(name)
    with _lock:
        return page(D, conn, name, store)


def is_pollock(conn: sqlite3.Connection) -> bool:
    """True when the mirror is the Pollock plant: PP asset codes dominate."""
    try:
        rows = conn.execute("SELECT SUBSTR(TRIM(WAAPID), 1, 2), COUNT(*) FROM f4801 GROUP BY 1 ORDER BY 2 DESC LIMIT 1").fetchone()
    except sqlite3.Error:
        return False
    return bool(rows) and rows[0] == "PP"


if __name__ == "__main__":
    import json
    import sys
    c = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
    want = sys.argv[2:] or list(PAGES)
    for nm in want:
        res = get(c, "cli", nm)
        blob = json.dumps(res)
        print(f"\n== {nm}: {len(blob):,} bytes")
        short = {k: (v if not isinstance(v, (list, dict)) or k == "summary" or k == "tiles" else f"<{type(v).__name__} {len(v)}>")
                 for k, v in res.items()}
        print(json.dumps(short, indent=1)[:2500])
