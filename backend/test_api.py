"""Checks for every Pollock MVP endpoint, through the Flask test client.

Run from backend/:  .venv/Scripts/python.exe test_api.py
Needs ../work/pll.sqlite (the parsed Aug 26, 2026 dump).
"""
import json
import re
import sys
import time
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
import app as A
import pollock as P

DB = Path(__file__).resolve().parent.parent / "work" / "pll.sqlite"
ok = fail = 0


def check(cond, msg):
    global ok, fail
    if cond:
        ok += 1
    else:
        fail += 1
        print("FAIL:", msg)


t0 = time.time()
client = A.create_app(DB, "PLL-latech-dump-082626a.sql").test_client()


def get(url, code=200):
    r = client.get(url)
    check(r.status_code == code, f"{url} -> {r.status_code}")
    return r.get_json()


SEE = re.compile(r"\bSEE\s+([A-Z][A-Z.'-]*)")


def texts(x):
    if isinstance(x, dict):
        for v in x.values():
            yield from texts(v)
    elif isinstance(x, list):
        for v in x:
            yield from texts(v)
    elif isinstance(x, str):
        yield x


def no_names(url, body):
    bad = [s for s in texts(body) for m in SEE.finditer(s.upper()) if m.group(1) not in P._SEE_KEEP]
    check(not bad, f"{url}: unmasked 'SEE <name>' e.g. {bad[:2]}")


counts = {}
for url in ["/api/meta", "/api/overview", "/api/scorecard", "/api/backlog", "/api/clusters",
            "/api/components?kind=chain", "/api/components?kind=belt", "/api/components?kind=bearing",
            "/api/patterns", "/api/rootcause", "/api/intervals", "/api/health"]:
    b = get(url)
    check(b.get("as_of") == "2026-08-25", f"{url} as_of {b.get('as_of')}")
    no_names(url, b)
    counts[url] = len(b.get("rows", b.get("act_now", [])))
    json.dumps(b)

meta = get("/api/meta")
check(meta["site"] == "Pollock" and meta["orders"] > 40000, "meta counts")

ov = get("/api/overview")
check({"tiles", "act_now", "act_now_total"} <= set(ov), "overview keys")
check(all(i["state"] in ("act", "watch", "plan") for i in ov["act_now"]), "overview states")
check(all(i["kind"] in ("safety", "repeat", "chain", "belt", "bearing") and i["reason"] for i in ov["act_now"]),
      "overview item kind and reason")
check(len(ov["act_now"]) <= 20, "overview list is short")
import collections
check(max(collections.Counter(i["kind"] for i in ov["act_now"]).values(), default=0) <= 5, "overview: 5 or fewer per kind")

sc = get("/api/scorecard")
check(len(sc["rows"]) > 200, f"scorecard rows {len(sc['rows'])}")
check(all(r["bulk"] <= r["closed"] for r in sc["rows"]), "bulk closes <= closes")
check(all(r["bulk_share12"] is None or 0 <= r["bulk_share12"] <= 1 for r in sc["rows"]), "bulk share in 0..1")
check(sum(r["bulk"] for r in sc["rows"]) <= sc["summary"]["batch_closes"], "per-schedule bulk <= Trylen's batch rows")
check("find_rate" not in json.dumps(sc), "no find rate")

bl = get("/api/backlog")
check(bl["summary"]["open"] == 855, f"backlog open {bl['summary']['open']}")
check(bl["trend"] and bl["trend"][-1]["open"] == bl["summary"]["open"], "trend ends at the open count")
check(len(bl["trend"]) == 104 and bl["trend"][-1]["week_end"] == "2026-08-25", "trend weeks")

cl = get("/api/clusters")
check(len(cl["rows"]) == 239, f"cluster rows {len(cl['rows'])}")
for r in cl["rows"]:
    if r["gaps12"] < 3:
        check(r["next_in_days"] is None, f"cluster {r['id']} forecast without 3 gaps")
    else:
        check(r["next_in_days"] == round(r["median_gap"] - r["since"]), f"cluster {r['id']} next_in math")
        check(r["range"][0] <= r["range"][1], f"cluster {r['id']} range order")
        if r["state"] == "act":
            check(r["since"] <= 2 * r["median_gap"], f"cluster {r['id']} act while quiet")
        if r["next_in_days"] < 0:
            check(r["overdue_days"] == -r["next_in_days"], f"cluster {r['id']} overdue")
first_routine = next((i for i, r in enumerate(cl["rows"]) if r["routine"]), len(cl["rows"]))
check(all(r["routine"] for r in cl["rows"][first_routine:]), "non-routine groups first")

for kind in ("chain", "belt", "bearing"):
    c = get(f"/api/components?kind={kind}")
    for r in c["rows"]:
        check(r["source"] == "work order text", f"{r['id']} source")
        if r["curve"] is not None:
            check(r["named"] and r["events"] >= 6, f"{r['id']} curve with {r['events']} events, named={r['named']}")
            if r["median_life"] is not None:
                check(r["days_left"] == r["median_life"] - r["in_service"], f"{r['id']} days left math")
            check(r["in_service"] == r["since"], f"{r['id']} in service = days since last change")
            check(r["p30"] is None or 0 <= r["p30"] <= 1, f"{r['id']} p30 range")
            check(r["p30"] is None or r["at_risk"] >= 3, f"{r['id']} p30 without 3 longer runs")
            if r["state"] == "act":
                check(r["in_service"] <= 2 * r["median_life"], f"{r['id']} act while far past usual life")
            s = [p["s"] for p in r["curve"]]
            check(all(a >= b for a, b in zip(s, s[1:])), f"{r['id']} curve goes down")
        else:
            check(r["days_left"] is None and r["state"] is None, f"{r['id']} history-only row has a forecast")
        check(r["history"] and len(r["history"]) == r["orders"], f"{r['id']} history list")
    counts[f"curves:{kind}"] = sum(1 for r in c["rows"] if r["curve"])

pt = get("/api/patterns")
check(all(r["flags"] for r in pt["rows"]), "patterns rows are flagged")
check("thresholds" in pt, "patterns thresholds")
for r in pt["rows"]:
    if "recurring_short_interval" in r["flags"]:
        check(r["dates12"] >= 4 and r["median_gap12"] <= 60, f"{r['key']} recurring rule")
    if "burst" in r["flags"]:
        check(r["max_in_30d"] >= 3, f"{r['key']} burst rule")

rc = get("/api/rootcause")
check(len(rc["sankey"]["nodes"]) > 0 and len(rc["sankey"]["links"]) > 0, "rootcause sankey")
n = len(rc["sankey"]["nodes"])
check(all(0 <= l["source"] < n and 0 <= l["target"] < n for l in rc["sankey"]["links"]), "sankey indexes")
check(all(c["total"] <= c["text"] + c["near"] for r in rc["rows"] for c in r["causes"]), "cause totals")

iv = get("/api/intervals")
check(all(r["changes"] >= 2 and r["median_interval"] is not None for r in iv["rows"]), "intervals rows")
check({r["kind"] for r in iv["rows"]} == {"chain", "belt"}, "intervals kinds")

h = get("/api/health")
check(h["left_out"] and "Frequency Change Candidates" == h["left_out"][0]["view"], "health left-out entry")
check("7 of 339" in h["left_out"][0]["why"] and "2026-07-24" in h["left_out"][0]["why"], "health left-out numbers")

top = sc["rows"][0]["asset"] if sc["rows"] else "PP600E1"
m = get("/api/machine/PP600E1")
check(m["asset"] == "PP600E1" and m["timeline"] and m["counts"]["repair12"] >= 0, "machine page")
check(any(p["kind"] == "chain" for p in m["parts"]), "machine parts list")
no_names("/api/machine/PP600E1", m)
get("/api/machine/NOPE-123", 404)

o = get("/api/orders?comp=chain&limit=5")
check(o["total"] > 0 and len(o["rows"]) == 5, "orders drill-down")
wo = o["rows"][0]["wo"]
d = get(f"/api/order/{wo}")
check(d["wo"] == wo and "path" in d, "order detail")
check(not any(k in d for k in ("user", "an8", "AN8")), "order detail has no user ids")
get("/api/order/1", 404)

s = get("/api/search?q=chain")
check(0 < len(s["results"]) <= 20, "search results")
s = get(f"/api/search?q={wo}")
check(any(x["type"] == "wo" and x["id"] == str(wo) for x in s["results"]), "search finds a WO")
s = get("/api/search?q=PP600E1")
check(s["results"] and s["results"][0]["type"] in ("machine", "wo"), "search finds a machine")

print("counts:", json.dumps(counts))
print(f"PASS {ok}  FAIL {fail}  ({time.time() - t0:.1f} s)")
sys.exit(1 if fail else 0)
