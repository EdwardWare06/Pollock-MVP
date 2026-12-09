"""Pollock MVP pages: the views the user approved on 2026-12-09.

The base facts come from pollock.py (Trylen's module). This file adds the
parts that the new pages need:

    overview    Trylen's home tiles and a short "Act now" list
    scorecard   PM follow-through per schedule, with bulk closes per schedule
    backlog     Trylen's backlog and a weekly count of open repair orders
    clusters    Trylen's repeat groups with days to the next expected repeat
    components  chain, belt and bearing changes found in the text, per named part
    patterns    chain and belt work that comes back fast or in bursts
    rootcause   causes named in or near the flagged chain and belt work
    intervals   time between changes of each named chain and belt
    health      Trylen's data health, plus the views that are left out
    machine     one machine: counts, timeline, parts, repeats, PMs
    search      machines, work orders, PMs and named parts

All ages are measured from `as_of`, the newest order date in the data. The
Pollock data is a file, so "today" would make every age grow without new data.

Dates at Pollock are office dates: orders are entered and closed Monday to
Friday. A gap between two changes is the gap between two office dates.
"""
from __future__ import annotations

import collections as C
import datetime as dt
import re
import sqlite3
import statistics
import threading

import pollock as P

# A group needs this many distinct change dates before it gets a life curve.
# Fewer runs give a curve that a single odd run can move a lot.
CURVE_MIN_EVENTS = 6
# Component groups with fewer orders than this are not listed. One or two
# mentions give no interval to show.
LIST_MIN_EVENTS = 3
# Same thresholds as the LaSalle Chain/Belt Patterns view (backend/patterns.py).
MIN_RECURRING = 4
RECURRING_GAP_DAYS = 60
BURST_WINDOW_DAYS = 30
BURST_MIN = 3
NEAR_DAYS = 14
# A repeat group that has been quiet for this many times its usual gap is
# treated as stopped. It is not called overdue.
QUIET_FACTOR = 2
# The chance of a change in the next 30 days needs this many finished runs
# that lasted longer than the part's present age. With fewer, the curve has no
# information at that age and would show a false 0 %.
P30_MIN_AT_RISK = 3
# Act now list: at most this many items of each kind.
ACT_PER_KIND = 5
COMPONENT_KINDS = ("chain", "belt", "bearing")
CHAIN_BELT = ("chain", "belt")
TREND_WEEKS = 104

CAUSES = C.OrderedDict([
    ("sprocket", r"\bSPROCKETS?\b|\bSPKS?\b"),
    ("alignment", r"\bALIGN\w*|\bMISALIGN\w*"),
    ("tension / take-up", r"\bTENSION\w*|\bTAKE ?-?UPS?\b|\bTIGHTEN\w*"),
    ("bearing", r"\bBEARINGS?\b|\bBRGS?\b"),
    ("drive", r"\bDRIVES?\b"),
    ("motor", r"\bMOTORS?\b"),
    ("gearbox / reducer", r"\bGEAR ?BOX(?:ES)?\b|\bREDUCERS?\b"),
    ("wear strip / UHMW", r"\bWEAR ?STRIPS?\b|\bWEAR ?PLATES?\b|\bUHMW\b"),
])
_CAUSE_RE = {k: re.compile(v) for k, v in CAUSES.items()}
# The component word, and the word in front of it, are taken out before the
# cause scan. Then "DRIVE CHAIN" does not count as a drive cause, but
# "DRIVE MOTOR" in the same sentence still counts as a motor cause.
_STRIP_RE = {
    "chain": re.compile(r"\b(?:[A-Z]+\s+)?CHAINS?\b"),
    "belt": re.compile(r"\b(?:[A-Z]+\s+)?BELTS?\b"),
}


# Words that pollock.part_name can leave in front of the part word but that
# name an action, not a part ("INSPECT BEARING").
_NAME_VERBS = {"INSPECT", "CHECK", "GREASE", "REPAIR", "ADJUST", "WELD", "FIX", "LUBE", "LUBRICATE", "TIGHTEN",
               "CLEAN", "ALIGN", "REMOVE", "PULL", "SHORTEN", "LENGTHEN", "REBUILD", "RESET", "SPLICE", "TRACK",
               "REPLACING", "CHANGING", "INSTALLING", "NEEDS", "NEED", "PUT", "GET", "ADD", "MAKE", "WORK"}


def _pname(kind, up):
    return " ".join(w for w in P.part_name(kind, up).split() if w not in _NAME_VERBS)


def _iso(d):
    return d.isoformat() if d else None


def _median(xs):
    return statistics.median(xs) if xs else None


def _quartiles(xs):
    """25th and 75th percentile. Needs two or more values."""
    if len(xs) < 2:
        return None, None
    q = statistics.quantiles(xs, n=4, method="inclusive")
    return q[0], q[2]


def _dates(orders):
    return sorted({o["d"] for o in orders})


def _gaps(dates):
    return [(b - a).days for a, b in zip(dates, dates[1:])]


def _area_of(D, orders):
    c = C.Counter(o["area"] for o in orders)
    return c.most_common(1)[0][0] if c else ""


# ── Life curve (Kaplan-Meier) ─────────────────────────────────────────────────

def km(gaps, open_run):
    """Kaplan-Meier survival over the time between changes.

    Each gap between two changes is a finished run. The run that is still in
    service at `as_of` is censored: it ended in no change yet. Returns the
    step points [(day, survival)] and the function S(day).
    """
    runs = [(g, 1) for g in gaps if g > 0]
    if open_run and open_run > 0:
        runs.append((open_run, 0))
    runs.sort()
    n = len(runs)
    s = 1.0
    steps = []
    i = 0
    while i < len(runs):
        t = runs[i][0]
        d = c = 0
        while i < len(runs) and runs[i][0] == t:
            d += runs[i][1]
            c += 1 - runs[i][1]
            i += 1
        if d:
            s *= 1 - d / n
            steps.append((t, s))
        n -= d + c

    def S(x):
        v = 1.0
        for t, sv in steps:
            if t <= x:
                v = sv
            else:
                break
        return v

    return steps, S


def life(dates, as_of):
    """Life figures for one group of change dates (sorted, distinct)."""
    gaps = _gaps(dates)
    age = (as_of - dates[-1]).days
    steps, S = km(gaps, age)
    med = next((t for t, sv in steps if sv <= 0.5), None)
    longest = max(gaps) if gaps else 0
    beyond = age > longest
    at_risk = sum(1 for g in gaps if g > age)
    p30 = None
    if not beyond and at_risk >= P30_MIN_AT_RISK:
        sa = S(age)
        if sa > 0:
            p30 = round(1 - S(age + 30) / sa, 3)
    days_left = (med - age) if med is not None else None
    return {
        "curve": [{"day": 0, "s": 1.0}] + [{"day": t, "s": round(sv, 4)} for t, sv in steps],
        "median_life": med, "in_service": age, "days_left": days_left, "p30": p30,
        "longest_run": longest, "beyond_history": beyond, "runs": len(gaps), "at_risk": at_risk,
    }


def _life_state(L):
    if L["days_left"] is None:
        return "watch", "more than half of its runs are still open; no usual life yet"
    if L["beyond_history"]:
        return "watch", f"no change on record for {L['in_service']} days, longer than any recorded run"
    if L["in_service"] > QUIET_FACTOR * L["median_life"]:
        return "watch", (f"no change on record for {L['in_service']} days; usual life {L['median_life']} days. "
                         "Check the records")
    if L["days_left"] <= 0:
        return "act", f"past its usual life by {-L['days_left']} days"
    if L["days_left"] <= 30:
        return "watch", f"about {L['days_left']} days left"
    return "plan", f"about {L['days_left']} days left"


# ── Pages ─────────────────────────────────────────────────────────────────────

def components(D, conn=None, kind="chain"):
    rx = P._COMP_RE[kind]
    G = C.defaultdict(list)
    for o in D.repair:
        if rx.search(o["up"]) and P._REPLACE_RE.search(o["up"]):
            G[(o["asset"], _pname(kind, o["up"]))].append(o)
    rows = []
    for (asset, name), L in G.items():
        if len(L) < LIST_MIN_EVENTS:
            continue
        L.sort(key=lambda o: o["d"])
        dates = _dates(L)
        gaps = _gaps(dates)
        named = bool(name)
        label = f"{name.title()} {kind}" if named else f"Unnamed {kind}"
        row = {
            "id": f"{kind}|{asset}|{name}", "kind": kind, "asset": asset, "an": D.aname(asset),
            "area": L[-1]["area"], "ar": D.area(L[-1]["area"]), "name": label, "named": named,
            "source": "work order text", "orders": len(L), "events": len(dates),
            "n12": sum(1 for d in dates if d > D.y1), "first": _iso(dates[0]), "last": _iso(dates[-1]),
            "since": (D.as_of - dates[-1]).days, "median_gap": _median(gaps),
            "curve": None, "median_life": None, "days_left": None, "p30": None, "in_service": None,
            "beyond_history": None, "state": None, "reason": None,
            "history": [{"d": o["d"].isoformat(), "wo": o["wo"], "t": o["text"]} for o in reversed(L)],
        }
        # A curve only for a named part with enough changes. An unnamed group
        # mixes every chain (or belt) on the machine, so its gaps are not the
        # life of one part.
        if named and len(dates) >= CURVE_MIN_EVENTS:
            Lf = life(dates, D.as_of)
            row.update({k: Lf[k] for k in ("curve", "median_life", "days_left", "p30", "in_service",
                                           "beyond_history", "longest_run", "runs", "at_risk")})
            row["state"], row["reason"] = _life_state(Lf)
        rows.append(row)
    order = {"act": 0, "watch": 1, "plan": 2, None: 3}
    rows.sort(key=lambda r: (order[r["state"]], r["days_left"] if r["days_left"] is not None else 10 ** 6,
                             -r["n12"], -r["events"]))
    return {"kind": kind, "rows": rows, "rules": {
        "event": "a repair order whose text names the part and says replace, change or install",
        "curve_min_events": CURVE_MIN_EVENTS, "list_min_orders": LIST_MIN_EVENTS,
        "curve_needs_named_part": True, "dates": "office dates (Monday to Friday)"},
        "summary": {"groups": len(rows), "with_curve": sum(1 for r in rows if r["curve"]),
                    "act": sum(1 for r in rows if r["state"] == "act"),
                    "watch": sum(1 for r in rows if r["state"] == "watch")}}


def clusters(D, conn=None):
    base = P.page(D, conn, "repeats")
    G = C.defaultdict(list)
    for o in D.repair:
        comp = P.first_component(o["up"])
        if comp:
            G[(o["asset"], P.first_verb(o["up"]), comp)].append(o)
    rows = []
    for r in base["rows"]:
        asset, verb, comp = r["id"].split("|")
        L = G[(asset, verb, comp)]
        dates = _dates(L)
        since = (D.as_of - dates[-1]).days
        # Gaps that end in the last 12 months: the same window as Trylen's "gap".
        gaps = [(b - a).days for a, b in zip(dates, dates[1:]) if b > D.y1]
        out = dict(r)
        out.update({"since": since, "gaps12": len(gaps), "median_gap": None, "next_in_days": None,
                    "range": None, "overdue_days": None, "quiet": False, "state": None, "reason": None})
        if len(gaps) >= 3:
            med = statistics.median(gaps)
            lo, hi = _quartiles(gaps)
            nxt = round(med - since)
            out.update({"median_gap": med, "next_in_days": nxt, "range": [round(lo - since), round(hi - since)],
                        "overdue_days": -nxt if nxt < 0 else None})
            if since > QUIET_FACTOR * med:
                out.update({"quiet": True, "state": "ok",
                            "reason": f"no repeat for {since} days, {QUIET_FACTOR}x the usual gap"})
            elif nxt <= 0:
                out.update({"state": "act", "reason": f"due again; usual gap {round(med)} days, last {since} days ago"})
            elif out["range"][0] <= 0:
                out.update({"state": "watch", "reason": f"inside its usual window; next in about {nxt} days"})
            else:
                out.update({"state": "plan", "reason": f"next in about {nxt} days"})
        rows.append(out)
    order = {"act": 0, "watch": 1, "plan": 2, None: 3, "ok": 4}
    rows.sort(key=lambda r: (r["routine"], order[r["state"]], -r["n12"]))
    s = dict(base["summary"])
    s.update({"forecast": sum(1 for r in rows if r["next_in_days"] is not None),
              "act": sum(1 for r in rows if r["state"] == "act" and not r["routine"]),
              "watch": sum(1 for r in rows if r["state"] == "watch" and not r["routine"])})
    return {"repeat_days": base["repeat_days"], "rows": rows, "summary": s, "rules": {
        "group": "the same first verb and part word on the same machine, repair orders only",
        "listed": "3 or more in the last 12 months, with at least one repeat inside 90 days",
        "forecast": "median gap between distinct dates, gaps ending in the last 12 months; needs 3 gaps",
        "range": "25th to 75th percentile of those gaps, minus days since the last one",
        "quiet": f"quiet for more than {QUIET_FACTOR}x the usual gap: shown as stopped"}}


def scorecard(D, conn):
    base = P.page(D, conn, "pms")
    sched = {}
    try:
        for wo, apid, srvt in conn.execute("SELECT CAST(FWWONA AS INTEGER), TRIM(FWAPID), TRIM(FWSRVT) FROM f1207"):
            sched[int(wo or 0)] = (apid, srvt)
    except sqlite3.Error:
        pass
    pm_by_wo = {o["wo"]: o for o in D.pm}
    rows99 = []
    try:
        rows99 = [r for r in conn.execute("SELECT CAST(F1DOCO AS INTEGER), F1UPMJ, CAST(F1UPMT / 100 AS INTEGER) "
                                          "FROM f1307 WHERE TRIM(F1EWST) = '99'") if int(r[0]) in pm_by_wo]
    except sqlite3.Error:
        pass
    stamp = C.Counter((d, m) for _, d, m in rows99)
    bulk_wo = {int(w) for w, d, m in rows99 if stamp[(d, m)] >= 20}
    per = C.defaultdict(lambda: {"bulk": 0, "bulk12": 0, "closed12": 0})
    for o in D.pm:
        if o["st"] != "99":
            continue
        key = sched.get(o["wo"]) or ("manual", o["asset"], o["text"])
        rid = "|".join(str(k) for k in key)[:120]
        e = per[rid]
        recent = bool(o["done"] and o["done"] > D.y1)
        e["closed12"] += recent
        if o["wo"] in bulk_wo:
            e["bulk"] += 1
            e["bulk12"] += recent
    rows = []
    for r in base["rows"]:
        e = per.get(r["id"], {"bulk": 0, "bulk12": 0, "closed12": 0})
        x = dict(r)
        x.update({"bulk": e["bulk"], "bulk12": e["bulk12"], "closed12_by_close": e["closed12"],
                  "bulk_share12": round(e["bulk12"] / e["closed12"], 3) if e["closed12"] else None,
                  "close_share12": round(r["closed12"] / r["gen12"], 3) if r["gen12"] else None})
        rows.append(x)
    return {"months": base["months"], "monthly": base["monthly"], "rows": rows, "summary": base["summary"],
            "rules": {"bulk": "a close that shares its update date and minute with 19 or more other PM closes",
                      "close_share12": "PM orders created in the last 12 months that are closed, of those created",
                      "bulk_share12": "closes in the last 12 months (by close date) that were bulk closes",
                      "lag": "median days from created to closed; the close date is an office date"}}


def backlog(D, conn):
    base = P.page(D, conn, "backlog")
    # Weekly count of open repair orders. Every closed or canceled repair
    # order has its close row in f1307 (checked on the Aug 26, 2026 dump:
    # 16,772 of 16,772, and the row date equals the completion date). So the
    # count at the end of each week is: created on or before that day, and
    # not yet closed or canceled on that day. Orders open now count as never
    # closed. Office dates only.
    first_close = {}
    try:
        for wo, eff, upd in conn.execute("SELECT CAST(F1DOCO AS INTEGER), F1EFTB, F1UPMJ FROM f1307 "
                                         "WHERE TRIM(F1EWST) IN ('98','99')"):
            d = P.jdate(eff) if (eff or 0) > 0 else P.jdate(upd)
            if d and (wo not in first_close or d < first_close[wo]):
                first_close[wo] = d
    except sqlite3.Error:
        first_close = None
    trend = None
    if first_close is not None:
        opens, closes = [], []
        for o in D.orders:
            if not o["repair"]:
                continue
            opens.append(o["d"])
            if o["st"] in P.OPEN_EXCLUDE:
                c = first_close.get(o["wo"]) or o["done"]
                if c:
                    closes.append(c)
        opens.sort()
        closes.sort()
        import bisect
        ends = [D.as_of - dt.timedelta(days=7 * i) for i in range(TREND_WEEKS - 1, -1, -1)]
        trend = [{"week_end": e.isoformat(), "open": bisect.bisect_right(opens, e) - bisect.bisect_right(closes, e)}
                 for e in ends]
    out = dict(base)
    out["trend"] = trend
    out["trend_rule"] = ("open repair orders at the end of each week: created by that day and not yet closed "
                         "or canceled; office dates")
    return out


def _flag_groups(D):
    """Chain and belt repair work per (machine, part word), last 12 months."""
    out = []
    for kind in CHAIN_BELT:
        rx = P._COMP_RE[kind]
        G = C.defaultdict(list)
        for o in D.repair:
            if rx.search(o["up"]):
                G[o["asset"]].append(o)
        for asset, L in G.items():
            L.sort(key=lambda o: o["d"])
            recent = [o for o in L if o["d"] > D.y1]
            dates = _dates(recent)
            gaps = _gaps(dates)
            med = _median(gaps)
            flags = []
            if len(dates) >= MIN_RECURRING and med is not None and med <= RECURRING_GAP_DAYS:
                flags.append("recurring_short_interval")
            burst = 0
            j = 0
            for i, d in enumerate(dates):
                while (d - dates[j]).days > BURST_WINDOW_DAYS - 1:
                    j += 1
                burst = max(burst, i - j + 1)
            if burst >= BURST_MIN:
                flags.append("burst")
            out.append({"key": f"{kind}|{asset}", "kind": kind, "asset": asset, "an": D.aname(asset),
                        "area": _area_of(D, L), "ar": D.area(_area_of(D, L)), "orders": len(L),
                        "orders12": len(recent), "dates12": len(dates), "median_gap12": med,
                        "max_in_30d": burst, "flags": flags, "last": _iso(L[-1]["d"]), "_orders": L,
                        "_recent": recent})
    return out


def patterns(D, conn=None):
    groups = _flag_groups(D)
    rows = []
    for g in groups:
        if not g["flags"]:
            continue
        r = {k: v for k, v in g.items() if not k.startswith("_")}
        r["recent"] = [D.ref(o) for o in reversed(g["_recent"][-15:])]
        rows.append(r)
    rows.sort(key=lambda r: (-len(r["flags"]), -r["orders12"]))
    return {"rows": rows, "thresholds": {
        "window": "last 12 months", "recurring_short_interval": f"{MIN_RECURRING} or more distinct dates and a "
        f"median gap of {RECURRING_GAP_DAYS} days or less", "burst": f"{BURST_MIN} or more distinct dates inside "
        f"{BURST_WINDOW_DAYS} days", "work": "repair orders whose text names a chain or a belt"},
        "summary": {"groups": len(groups), "flagged": len(rows),
                    "recurring": sum(1 for r in rows if "recurring_short_interval" in r["flags"]),
                    "burst": sum(1 for r in rows if "burst" in r["flags"])}}


def _causes(text_up, kind):
    t = _STRIP_RE[kind].sub(" ", text_up)
    return [c for c, rx in _CAUSE_RE.items() if rx.search(t)]


def rootcause(D, conn=None):
    groups = [g for g in _flag_groups(D) if g["flags"]]
    by_asset = C.defaultdict(list)
    for o in D.repair:
        by_asset[o["asset"]].append(o)
    rows = []
    for g in groups:
        own = {o["wo"] for o in g["_orders"]}
        text_wo = C.defaultdict(set)
        near_wo = C.defaultdict(set)
        for o in g["_recent"]:
            for c in _causes(o["up"], g["kind"]):
                text_wo[c].add(o["wo"])
        events = [o["d"] for o in g["_recent"]]
        for o in by_asset[g["asset"]]:
            if o["wo"] in own:
                continue
            if not any(abs((o["d"] - e).days) <= NEAR_DAYS for e in events):
                continue
            for c, rx in _CAUSE_RE.items():
                if rx.search(o["up"]):
                    near_wo[c].add(o["wo"])
        causes = []
        for c in CAUSES:
            if text_wo[c] or near_wo[c]:
                causes.append({"cause": c, "text": len(text_wo[c]), "near": len(near_wo[c]),
                               "total": len(text_wo[c] | near_wo[c]),
                               "wos": sorted(text_wo[c] | near_wo[c], reverse=True)[:20]})
        causes.sort(key=lambda x: -x["total"])
        rows.append({"key": g["key"], "kind": g["kind"], "asset": g["asset"], "an": g["an"], "ar": g["ar"],
                     "flags": g["flags"], "orders12": g["orders12"], "causes": causes})
    rows.sort(key=lambda r: -sum(c["total"] for c in r["causes"]))
    top = [r for r in rows if r["causes"]][:8]
    nodes, links, idx = [], [], {}

    def node(nid, label, side):
        if nid not in idx:
            idx[nid] = len(nodes)
            nodes.append({"id": nid, "label": label, "side": side})
        return idx[nid]

    for r in top:
        a = node(r["key"], f"{r['an'] or r['asset']} {r['kind']}", "component")
        for c in r["causes"]:
            b = node(f"cause|{c['cause']}", c["cause"], "cause")
            links.append({"source": a, "target": b, "value": c["total"], "text": c["text"], "near": c["near"]})
    return {"rows": rows, "sankey": {"nodes": nodes, "links": links},
            "rules": {"groups": "chain and belt groups flagged on the Patterns view",
                      "text": "the cause is named in the group's own work order text (component word taken out first)",
                      "near": f"the cause is named on a different repair order on the same machine within {NEAR_DAYS} days",
                      "count": "distinct work orders", "sankey": "the 8 groups with the most evidence"}}


def intervals(D, conn=None):
    rows = []
    for kind in CHAIN_BELT:
        rx = P._COMP_RE[kind]
        G = C.defaultdict(list)
        for o in D.repair:
            if rx.search(o["up"]) and P._REPLACE_RE.search(o["up"]):
                G[(o["asset"], _pname(kind, o["up"]))].append(o)
        for (asset, name), L in G.items():
            dates = _dates(L)
            if len(dates) < 2:
                continue
            L.sort(key=lambda o: o["d"])
            gaps = _gaps(dates)
            rows.append({"id": f"{kind}|{asset}|{name}", "kind": kind, "asset": asset, "an": D.aname(asset),
                         "ar": D.area(L[-1]["area"]), "name": f"{name.title()} {kind}" if name else f"Unnamed {kind}",
                         "named": bool(name), "changes": len(dates), "orders": len(L),
                         "median_interval": _median(gaps), "shortest": min(gaps), "longest": max(gaps),
                         "last": _iso(dates[-1]), "since": (D.as_of - dates[-1]).days,
                         "list": [{"d": o["d"].isoformat(), "wo": o["wo"], "t": o["text"]} for o in reversed(L)]})
    rows.sort(key=lambda r: (-r["changes"], r["median_interval"] or 0))
    return {"rows": rows, "rules": {"change": "a repair order whose text names the part and says replace, "
                                              "change or install; several orders on one date count as one change",
                                    "listed": "2 or more distinct change dates"}}


def health(D, conn):
    base = P.page(D, conn, "health")
    out = dict(base)
    n_sched, n_iv = 0, 0
    try:
        n_sched, n_iv = conn.execute("SELECT COUNT(*), SUM(CASE WHEN d > 0 THEN 1 ELSE 0 END) FROM "
                                     "(SELECT MAX(FWSRVD) AS d FROM f1207 GROUP BY TRIM(FWAPID), TRIM(FWSRVT), FWDOCO)").fetchone()
    except sqlite3.Error:
        pass
    bd = sorted(o["d"] for o in D.orders if o["type"] == "2" or o["w10"] == "BD")
    out["left_out"] = [{
        "view": "Frequency Change Candidates",
        "why": (f"It needs the interval of each PM and the breakdowns between PMs. {int(n_iv or 0)} of "
                f"{int(n_sched or 0)} PM schedules hold an interval, and {len(bd)} breakdowns are on record"
                + (f", all since {bd[0].isoformat()}." if bd else ".")),
        "back_when": "Breakdowns are marked on orders for some months.",
    }]
    return out


def overview(D, conn):
    home = P.page(D, conn, "home")
    items = []
    cl = page(D, conn, "clusters")
    reps = sorted((r for r in cl["rows"] if not r["routine"] and r["state"] == "act"), key=lambda r: -r["n12"])
    for r in reps:
        items.append({"kind": "repeat", "id": r["id"], "title": f"{r['verb']} {r['comp']}", "asset": r["asset"],
                      "an": r["an"], "ar": r["ar"], "state": "act", "reason": r["reason"],
                      "sort": -r["n12"]})
    for kind in COMPONENT_KINDS:
        for r in page(D, conn, f"components:{kind}")["rows"]:
            if r["state"] != "act":
                continue
            items.append({"kind": kind, "id": r["id"], "title": r["name"], "asset": r["asset"], "an": r["an"],
                          "ar": r["ar"], "state": "act", "reason": r["reason"], "sort": r["days_left"]})
    for r in page(D, conn, "backlog")["rows"]:
        if r["live"] and r["safety"] and r["age"] > 90:
            items.append({"kind": "safety", "id": str(r["wo"]), "wo": r["wo"], "title": r["t"], "asset": r["a"],
                          "an": r["an"], "ar": r["ar"], "state": "act",
                          "reason": f"safety work open {r['age']} days", "sort": -r["age"]})
    counts = C.Counter(i["kind"] for i in items)
    kinds = ["safety", "repeat", "chain", "belt", "bearing"]
    items.sort(key=lambda i: (kinds.index(i["kind"]), i["sort"]))
    seen = C.Counter()
    short = []
    for i in items:
        i.pop("sort")
        seen[i["kind"]] += 1
        if seen[i["kind"]] <= ACT_PER_KIND:
            short.append(i)
    out = dict(home)
    out["act_now"] = short[:20]
    out["act_now_rule"] = (f"at most {ACT_PER_KIND} of each kind: open safety work older than 90 days that is "
                           "still being worked, repeat jobs due again, named parts past their usual life")
    out["act_now_total"] = len(items)
    out["act_now_counts"] = dict(counts)
    return out


def machine(D, conn, code):
    if code not in D.asset_name and not any(o["asset"] == code for o in D.orders):
        raise KeyError(code)
    mine = [o for o in D.orders if o["asset"] == code]
    chain, c, seen = [], code, set()
    while c and c not in seen and len(chain) < 8:
        seen.add(c)
        chain.append({"a": c, "an": D.aname(c)})
        c = D.parent.get(c, "")
    kids = C.Counter(o["asset"] for o in D.orders if D.parent.get(o["asset"]) == code)
    area = _area_of(D, mine)
    rep = [o for o in mine if o["repair"] and o["st"] != "98"]
    mine.sort(key=lambda o: o["d"], reverse=True)
    parts = []
    for kind in COMPONENT_KINDS:
        parts += [{k: r[k] for k in ("id", "kind", "name", "named", "events", "last", "since", "median_gap",
                                     "days_left", "median_life", "state", "reason", "source")}
                  for r in page(D, conn, f"components:{kind}")["rows"] if r["asset"] == code]
    repeats = [{k: r[k] for k in ("id", "verb", "comp", "n12", "median_gap", "next_in_days", "range",
                                  "overdue_days", "state", "reason", "routine")}
               for r in page(D, conn, "clusters")["rows"] if r["asset"] == code]
    pms = [{k: r[k] for k in ("id", "name", "freq", "gen12", "closed12", "open", "lag", "last_closed",
                              "bulk12", "close_share12")}
           for r in page(D, conn, "scorecard")["rows"] if r["asset"] == code]
    return {
        "asset": code, "an": D.aname(code), "area": area, "ar": D.area(area) if area else "",
        "where": list(reversed(chain)),
        "children": [{"a": a, "an": D.aname(a), "orders": n} for a, n in kids.most_common(30)],
        "counts": {"repair12": sum(1 for o in rep if o["d"] > D.y1),
                   "repair_prev12": sum(1 for o in rep if D.y2 < o["d"] <= D.y1),
                   "open": sum(1 for o in rep if o["st"] not in P.OPEN_EXCLUDE),
                   "pm12": sum(1 for o in mine if o["type"] == P.PM_TYPE and o["d"] > D.y1),
                   "hours12_est": round(sum(o["h"] for o in rep if o["d"] > D.y1), 1)},
        "timeline_total": len(mine),
        "timeline": [{"d": o["d"].isoformat(), "wo": o["wo"], "type": o["type"],
                      "ty": P.TYPE_LABEL.get(o["type"], o["type"]), "t": o["text"],
                      "open": o["st"] not in P.OPEN_EXCLUDE, "canceled": o["st"] == "98"} for o in mine[:500]],
        "parts": parts, "repeats": repeats, "pms": pms,
        "notes": ["Hours are estimates at Pollock.", "Dates are office dates."],
    }


def search(D, conn, q):
    q = (q or "").strip()
    if not q:
        return {"q": q, "results": []}
    qu = q.upper()
    res = []
    if q.isdigit():
        for wo in sorted(D.by_wo):
            if str(wo).startswith(q):
                o = D.by_wo[wo]
                res.append({"type": "wo", "id": str(wo), "label": f"WO {wo}", "sub": o["text"][:80], "asset": o["asset"]})
                if len(res) >= 8:
                    break
    used = C.Counter(o["asset"] for o in D.orders)
    mach = [(a, n) for a, n in D.asset_name.items() if qu in a.upper() or qu in n.upper()]
    mach.sort(key=lambda x: (x[0].upper() != qu, -used.get(x[0], 0), x[0]))
    for a, n in mach[:8]:
        res.append({"type": "machine", "id": a, "label": f"{a} {n}".strip(), "sub": f"{used.get(a, 0)} orders"})
    for r in page(D, conn, "scorecard")["rows"]:
        if qu in r["name"].upper():
            res.append({"type": "pm", "id": r["id"], "label": r["name"], "sub": f"{r['an'] or r['asset']} · {r['freq']}",
                        "asset": r["asset"]})
            if sum(1 for x in res if x["type"] == "pm") >= 5:
                break
    for kind in COMPONENT_KINDS:
        for r in page(D, conn, f"components:{kind}")["rows"]:
            if r["named"] and qu in r["name"].upper():
                res.append({"type": "part", "id": r["id"], "label": r["name"], "sub": r["an"] or r["asset"],
                            "asset": r["asset"], "kind": kind})
    return {"q": q, "results": res[:20]}


# ── Cache ─────────────────────────────────────────────────────────────────────

PAGES = {"overview": overview, "scorecard": scorecard, "backlog": backlog, "clusters": clusters,
         "patterns": patterns, "rootcause": rootcause, "intervals": intervals, "health": health}
for _k in COMPONENT_KINDS:
    PAGES[f"components:{_k}"] = (lambda kind: (lambda D, conn: components(D, conn, kind)))(_k)

_lock = threading.RLock()
_state = {"token": None, "D": None, "store": {}}


def data(conn, token):
    """The Data object for the loaded dataset, built once."""
    with _lock:
        if _state["token"] != token:
            _state.update(token=token, D=P.Data(conn), store={})
            _state["D"]._pages = {}
        return _state["D"]


def page(D, conn, name):
    """One page, computed once per dataset. Trylen's pages share the same store."""
    with _lock:
        store = D._pages
        key = f"mvp:{name}"
        if key not in store:
            store[key] = PAGES[name](D, conn)
        return store[key]
