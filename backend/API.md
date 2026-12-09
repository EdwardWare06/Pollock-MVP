# Pollock MVP API

Run (from `backend/`):

    .venv/Scripts/python.exe app.py          # http://127.0.0.1:8770

`LOAD_DUMP` picks a dump; without it the newest `data/PLL*.sql` is used. The parsed SQLite cache goes in `work/`.
`HOST` and `PORT` change the address. The frontend build goes in `backend/static/` and is served at `/` (any
other path falls back to `index.html`).

Rules for every response:

- `as_of` is the newest order date in the data (2026-08-25 for the Aug 26 dump). All ages and "last 12 months"
  windows are measured from it.
- Text is masked with `pollock.mask` ("SEE [name]", initials tags removed). No user ids are sent.
- Dates are office dates (Monday to Friday). Hours are estimates. Parts are requests (nothing is issued).
- Errors on `/api/*` come back as `{"error": "..."}` with 400 or 404.

| Endpoint | Page | Notes |
|---|---|---|
| `/api/meta` | shell | site, counts, dump name, area labels |
| `/api/overview` | Week | Trylen's home tiles, `act_now` (max 5 per kind, 20 in all), `act_now_counts`, `act_now_total` |
| `/api/scorecard` | PMs: PM follow-through | one row per PM schedule; `bulk`, `bulk12`, `bulk_share12`, `close_share12`; no find rate |
| `/api/backlog` | Backlog: stale work | Trylen's backlog + `trend` (104 weeks of open repair orders) |
| `/api/clusters` | Repeat problems (Cluster Watch) | Trylen's repeat groups + `median_gap`, `next_in_days`, `range`, `overdue_days`, `state`, `reason` |
| `/api/components?kind=chain\|belt\|bearing` | Component life | per (machine, named part); `curve` only for named parts with 6+ change dates; `days_left` for the row, `p30` for the side panel |
| `/api/patterns` | Chain/belt patterns | flagged groups, `thresholds` |
| `/api/rootcause` | Causes (Root Cause Map) | `rows` + `sankey` {nodes, links}; counts are distinct work orders |
| `/api/intervals` | Intervals by location (side panel) | per (machine, named part), chain and belt, 2+ change dates |
| `/api/health` | More: Data health | Trylen's health + `left_out` (Frequency Change Candidates and why) |
| `/api/machine/<code>` | Machine page | counts, `timeline` (max 500, `timeline_total`), `parts`, `repeats`, `pms` |
| `/api/orders?area=&centre=&asset=&comp=&month=&q=&kind=repair\|pm&replaced=1&safety=1&limit=` | drill-down | Trylen's `find_orders` |
| `/api/order/<wo>` | WO side panel | Trylen's `order_detail`: status path, parts requests, attachments count, asset chain |
| `/api/search?q=` | Ctrl K | max 20 results; `type` = wo, machine, pm, part |

States: `act`, `watch`, `plan`, and `ok` (clusters only: a group quiet for more than 2x its usual gap).
Component rows without a curve have `state: null`: show history only.

Shapes below are real responses, trimmed: a list shows its first item, and "…" stands for the rest.

### `GET /api/meta`

```json
{
 "site": "Pollock",
 "site_code": "PLL",
 "as_of": "2026-08-25",
 "first": "2022-04",
 "orders": 49271,
 "repair": 17627,
 "pm": 30780,
 "dump": "PLL-latech-dump-082626a.sql",
 "areas": [
  {
   "key": "BO1",
   "label": "Boiler 1"
  },
  "…"
 ],
 "notes": [
  "The data is a file. It does not update on its own.",
  "…"
 ]
}
```

### `GET /api/overview`

```json
{
 "as_of": "2026-08-25",
 "first": "2022-04",
 "orders": 49271,
 "tiles": {
  "repair12": 5355,
  "repair_prev12": 3502,
  "open": 855,
  "live": 384,
  "quiet": 471,
  "pm_share": 0.9216785592932382,
  "pm_gen": 5886,
  "repeat_groups": 202,
  "breakdowns": 8,
  "gaps": 5
 },
 "spark": [
  346,
  "…"
 ],
 "spark_months": [
  "2024-09",
  "…"
 ],
 "repeats": [
  {
   "id": "PP600E|REPLACE|belt",
   "asset": "PP600E",
   "an": "Sawline",
   "ar": "Saw Line",
   "verb": "Replace",
   "comp": "belt",
   "n12": 22,
   "gap": 12,
   "named": [
    "#1",
    "…"
   ]
  },
  "…"
 ],
 "quiet_parts": [
  {
   "wo": 141224,
   "t": "Repalce the overs hog",
   "a": "PP750A10",
   "an": "Overs Hog",
   "ar": "Lathe",
   "age": 211,
   "parts": 95640,
   "st": "Awaiting Parts"
  },
  "…"
 ],
 "rising": [
  {
   "key": "PLU",
   "label": "Press / Glue Line",
   "last12": 1526,
   "prev12": 749
  }
 ],
 "act_now": [
  {
   "kind": "repeat",
   "id": "PP600A|REPLACE|belt",
   "title": "Replace belt",
   "asset": "PP600A",
   "an": "#1 Dryer",
   "ar": "Dryer 1",
   "state": "act",
   "reason": "due again; usual gap 29 days, last 48 days ago"
  },
  "…"
 ],
 "act_now_rule": "at most 5 of each kind: open safety work older than 90 days that is…",
 "act_now_total": 44,
 "act_now_counts": {
  "repeat": 26,
  "chain": 10,
  "belt": 8
 }
}
```

### `GET /api/scorecard`

```json
{
 "as_of": "2026-08-25",
 "months": [
  "2022-04",
  "…"
 ],
 "monthly": {
  "plant": {
   "gen": [
    190,
    "…"
   ],
   "closed": [
    188,
    "…"
   ],
   "open": [
    0,
    "…"
   ],
   "cancelled": [
    2,
    "…"
   ]
  },
  "rolling": {
   "gen": [
    0,
    "…"
   ],
   "closed": [
    0,
    "…"
   ],
   "open": [
    0,
    "…"
   ],
   "cancelled": [
    0,
    "…"
   ]
  }
 },
 "rows": [
  {
   "id": "PP800|WEEKLY04",
   "name": "Weekly inspection volvo",
   "asset": "PP800",
   "an": "Rolling Stock",
   "area": "RST",
   "ar": "Rolling Stock",
   "rolling": true,
   "srvt": "WEEKLY04",
   "freq": "Weekly · list 4",
   "gen": 454,
   "closed": 86,
   "open": 364,
   "cancelled": 4,
   "gen12": 106,
   "closed12": 0,
   "open12": 102,
   "last_closed": "2026-01-15",
   "last_gen": "2026-08-25",
   "lag": 1213,
   "since_close": 222,
   "bulk": 86,
   "bulk12": 86,
   "closed12_by_close": 86,
   "bulk_share12": 1.0,
   "close_share12": 0.0
  },
  "…"
 ],
 "summary": {
  "plant": {
   "gen": 5886,
   "closed": 5425,
   "open": 426,
   "cancelled": 35,
   "share": 0.9216785592932382
  },
  "rolling": {
   "gen": 1064,
   "closed": 0,
   "open": 1032,
   "cancelled": 32,
   "share": 0.0
  },
  "schedules": 339,
  "interval_set": 7,
  "closes": 26301,
  "batch_closes": 15604,
  "batch_share": 0.5932854264096422,
  "open_total": 4370,
  "open_rolling": 3693
 },
 "rules": {
  "bulk": "a close that shares its update date and minute with 19 or more othe…",
  "close_share12": "PM orders created in the last 12 months that are closed, of those c…",
  "bulk_share12": "closes in the last 12 months (by close date) that were bulk closes",
  "lag": "median days from created to closed; the close date is an office date"
 }
}
```

### `GET /api/backlog`

```json
{
 "as_of": "2026-08-25",
 "live_days": 90,
 "rows": [
  {
   "wo": 106103,
   "d": "2022-11-09",
   "t": "Replace the valves on the air dryer",
   "a": "PP500",
   "an": "Green End",
   "ar": "No area",
   "st": "WO Scheduled",
   "open": true,
   "ty": "Maintenance order",
   "h": 0.0,
   "age": 1385,
   "changed": "2026-08-20",
   "quiet": 5,
   "live": true,
   "parts": 770,
   "stc": "50",
   "area": "",
   "band": 5,
   "safety": false
  },
  "…"
 ],
 "bands": [
  {
   "label": "0–30 days",
   "live": 239,
   "quiet": 0
  },
  "…"
 ],
 "areas": [
  {
   "key": "PLU",
   "label": "Press / Glue Line",
   "live": 137,
   "quiet": 41
  },
  "…"
 ],
 "statuses": [
  {
   "key": "10",
   "label": "Work Requested",
   "live": 45,
   "quiet": 0
  },
  "…"
 ],
 "summary": {
  "open": 855,
  "live": 384,
  "quiet": 471,
  "over_year": 347,
  "awaiting_parts": 144,
  "parts": 1089025,
  "oldest": 2220
 },
 "open_pms": {
  "total": 4370,
  "rolling": 3693,
  "median_age": 556,
  "tasks": [
   {
    "t": "Monthly trailer inspeciton",
    "ar": "Rolling Stock",
    "n": 252
   },
   "…"
  ]
 },
 "trend": [
  {
   "week_end": "2024-09-03",
   "open": 415
  },
  "…"
 ],
 "trend_rule": "open repair orders at the end of each week: created by that day and…"
}
```

### `GET /api/clusters`

```json
{
 "as_of": "2026-08-25",
 "repeat_days": 90,
 "rows": [
  {
   "id": "PP600A|REPLACE|belt",
   "asset": "PP600A",
   "an": "#1 Dryer",
   "area": "DR1",
   "ar": "Dryer 1",
   "verb": "Replace",
   "comp": "belt",
   "n": 43,
   "n12": 12,
   "n_prev": 5,
   "close": 39,
   "gap": 21,
   "last": "2026-07-08",
   "routine": false,
   "named": [
    "Drive",
    "…"
   ],
   "dates": [
    "2025-02-17",
    "…"
   ],
   "orders": [
    {
     "wo": 147273,
     "d": "2026-07-08",
     "t": "Replace the drive belts on #9, #10,#11,#13,#14, and #15 fans.",
     "a": "PP600A",
     "an": "#1 Dryer",
     "ar": "Dryer 1",
     "st": "Available to Schedule",
     "open": true,
     "ty": "Maintenance order",
     "h": 1.0
    },
    "…"
   ],
   "since": 48,
   "gaps12": 9,
   "median_gap": 29,
   "next_in_days": -19,
   "range": [
    -27,
    "…"
   ],
   "overdue_days": 19,
   "quiet": false,
   "state": "act",
   "reason": "due again; usual gap 29 days, last 48 days ago"
  },
  "…"
 ],
 "summary": {
  "groups": 239,
  "routine": 37,
  "with_repeat_all_time": 839,
  "keys": 4099,
  "orders12": 1025,
  "forecast": 190,
  "act": 26,
  "watch": 19
 },
 "rules": {
  "group": "the same first verb and part word on the same machine, repair order…",
  "listed": "3 or more in the last 12 months, with at least one repeat inside 90…",
  "forecast": "median gap between distinct dates, gaps ending in the last 12 month…",
  "range": "25th to 75th percentile of those gaps, minus days since the last one",
  "quiet": "quiet for more than 2x the usual gap: shown as stopped"
 }
}
```

### `GET /api/components?kind=chain`

```json
{
 "as_of": "2026-08-25",
 "kind": "chain",
 "rows": [
  {
   "id": "chain|PP501|#1 BARK",
   "kind": "chain",
   "asset": "PP501",
   "an": "Log Processing",
   "area": "LP1",
   "ar": "Log Processing",
   "name": "#1 Bark chain",
   "named": true,
   "source": "work order text",
   "orders": 8,
   "events": 7,
   "n12": 0,
   "first": "2020-12-14",
   "last": "2025-05-19",
   "since": 463,
   "median_gap": 195.0,
   "curve": [
    {
     "day": 0,
     "s": 1.0
    },
    "…"
   ],
   "median_life": 344,
   "days_left": -119,
   "p30": null,
   "in_service": 463,
   "beyond_history": false,
   "state": "act",
   "reason": "past its usual life by 119 days",
   "history": [
    {
     "d": "2025-05-19",
     "wo": 133801,
     "t": "Replace the #1 bark chain drive chain"
    },
    "…"
   ],
   "longest_run": 836,
   "runs": 6,
   "at_risk": 1
  },
  "…"
 ],
 "rules": {
  "event": "a repair order whose text names the part and says replace, change o…",
  "curve_min_events": 6,
  "list_min_orders": 3,
  "curve_needs_named_part": true,
  "dates": "office dates (Monday to Friday)"
 },
 "summary": {
  "groups": 125,
  "with_curve": 52,
  "act": 10,
  "watch": 36
 }
}
```

### `GET /api/patterns`

```json
{
 "as_of": "2026-08-25",
 "rows": [
  {
   "key": "chain|PP501",
   "kind": "chain",
   "asset": "PP501",
   "an": "Log Processing",
   "area": "LP1",
   "ar": "Log Processing",
   "orders": 323,
   "orders12": 82,
   "dates12": 42,
   "median_gap12": 6,
   "max_in_30d": 7,
   "flags": [
    "recurring_short_interval",
    "…"
   ],
   "last": "2026-07-07",
   "recent": [
    {
     "wo": 147202,
     "d": "2026-07-07",
     "t": "Main gator chain drive housing need to check bushings and make sure…",
     "a": "PP501",
     "an": "Log Processing",
     "ar": "Log Processing",
     "st": "WO Closed",
     "open": false,
     "ty": "Maintenance order",
     "h": 1.5
    },
    "…"
   ]
  },
  "…"
 ],
 "thresholds": {
  "window": "last 12 months",
  "recurring_short_interval": "4 or more distinct dates and a median gap of 60 days or less",
  "burst": "3 or more distinct dates inside 30 days",
  "work": "repair orders whose text names a chain or a belt"
 },
 "summary": {
  "groups": 325,
  "flagged": 111,
  "recurring": 105,
  "burst": 79
 }
}
```

### `GET /api/rootcause`

```json
{
 "as_of": "2026-08-25",
 "rows": [
  {
   "key": "chain|PP508",
   "kind": "chain",
   "asset": "PP508",
   "an": "Lathe Area",
   "ar": "Lathe",
   "flags": [
    "recurring_short_interval",
    "…"
   ],
   "orders12": 57,
   "causes": [
    {
     "cause": "drive",
     "text": 6,
     "near": 18,
     "total": 24,
     "wos": [
      148667,
      "…"
     ]
    },
    "…"
   ]
  },
  "…"
 ],
 "sankey": {
  "nodes": [
   {
    "id": "chain|PP508",
    "label": "Lathe Area chain",
    "side": "component"
   },
   "…"
  ],
  "links": [
   {
    "source": 0,
    "target": 1,
    "value": 24,
    "text": 6,
    "near": 18
   },
   "…"
  ]
 },
 "rules": {
  "groups": "chain and belt groups flagged on the Patterns view",
  "text": "the cause is named in the group's own work order text (component wo…",
  "near": "the cause is named on a different repair order on the same machine …",
  "count": "distinct work orders",
  "sankey": "the 8 groups with the most evidence"
 }
}
```

### `GET /api/intervals`

```json
{
 "as_of": "2026-08-25",
 "rows": [
  {
   "id": "chain|PP600E1|DRIVE",
   "kind": "chain",
   "asset": "PP600E1",
   "an": "Sawline Infeed",
   "ar": "Saw Line",
   "name": "Drive chain",
   "named": true,
   "changes": 36,
   "orders": 37,
   "median_interval": 35,
   "shortest": 6,
   "longest": 183,
   "last": "2026-08-20",
   "since": 5,
   "list": [
    {
     "d": "2026-08-20",
     "wo": 149125,
     "t": "Replace idler sprocket and drive chain on right side infeed rollers"
    },
    "…"
   ]
  },
  "…"
 ],
 "rules": {
  "change": "a repair order whose text names the part and says replace, change o…",
  "listed": "2 or more distinct change dates"
 }
}
```

### `GET /api/health`

```json
{
 "as_of": "2026-08-25",
 "fields": [
  {
   "key": "text",
   "what": "What was done",
   "how": "The description on the order",
   "share": 0.9992599444958372,
   "state": "ok",
   "note": "One sentence on almost every order. This is the best record the pla…"
  },
  "…"
 ],
 "monthly": [
  {
   "month": "2025-07",
   "orders": 271,
   "breakdown": 0,
   "from_pm": 0,
   "state": 0.0,
   "craft": 0.0,
   "priority": 0.0,
   "files": 0
  },
  "…"
 ],
 "summary": {
  "orders12": 5405,
  "ok": 3,
  "part": 5,
  "no": 5,
  "new_orders": 1273,
  "same_day_close": 0.09787059787059788
 },
 "left_out": [
  {
   "view": "Frequency Change Candidates",
   "why": "It needs the interval of each PM and the breakdowns between PMs. 7 …",
   "back_when": "Breakdowns are marked on orders for some months."
  }
 ]
}
```

### `GET /api/machine/PP600E1`

```json
{
 "as_of": "2026-08-25",
 "asset": "PP600E1",
 "an": "Sawline Infeed",
 "area": "SAW",
 "ar": "Saw Line",
 "where": [
  {
   "a": "PP",
   "an": "Pollock Plywood Plant"
  },
  "…"
 ],
 "children": [
  {
   "a": "PP600E1C",
   "an": "Feeder",
   "orders": 24
  },
  "…"
 ],
 "counts": {
  "repair12": 113,
  "repair_prev12": 90,
  "open": 3,
  "pm12": 7,
  "hours12_est": 142.0
 },
 "timeline_total": 502,
 "timeline": [
  {
   "d": "2026-08-25",
   "wo": 149308,
   "type": "1",
   "ty": "Maintenance order",
   "t": "Need new ross valve on pinch wheel",
   "open": true,
   "canceled": false
  },
  "…"
 ],
 "parts": [
  {
   "id": "chain|PP600E1|DRIVE",
   "kind": "chain",
   "name": "Drive chain",
   "named": true,
   "events": 36,
   "last": "2026-08-20",
   "since": 5,
   "median_gap": 35,
   "days_left": 30,
   "median_life": 35,
   "state": "watch",
   "reason": "about 30 days left",
   "source": "work order text"
  },
  "…"
 ],
 "repeats": [
  {
   "id": "PP600E1|REPLACE|bearing",
   "verb": "Replace",
   "comp": "bearing",
   "n12": 7,
   "median_gap": 32,
   "next_in_days": -4,
   "range": [
    -16,
    "…"
   ],
   "overdue_days": 4,
   "state": "act",
   "reason": "due again; usual gap 32 days, last 36 days ago",
   "routine": false
  },
  "…"
 ],
 "pms": [
  {
   "id": "PP600E1|WEEKLY",
   "name": "Replace worn bolts on the feeder suction heads",
   "freq": "Weekly",
   "gen12": 7,
   "closed12": 7,
   "open": 0,
   "lag": 7,
   "last_closed": "2026-08-20",
   "bulk12": 2,
   "close_share12": 1.0
  }
 ],
 "notes": [
  "Hours are estimates at Pollock.",
  "…"
 ]
}
```

### `GET /api/orders?comp=chain&limit=3`

```json
{
 "as_of": "2026-08-25",
 "total": 3393,
 "rows": [
  {
   "wo": 149286,
   "d": "2026-08-25",
   "t": "Lay up line conveyer chain drive belt needs to be replaced",
   "a": "PP600IAR",
   "an": "Lay-Up-Line Transfer Chains",
   "ar": "Press / Glue Line",
   "st": "WO Closed",
   "open": false,
   "ty": "Maintenance order",
   "h": 1.0
  },
  "…"
 ]
}
```

### `GET /api/order/149286`

```json
{
 "as_of": "2026-08-25",
 "wo": 149286,
 "d": "2026-08-25",
 "t": "Lay up line conveyer chain drive belt needs to be replaced",
 "a": "PP600IAR",
 "an": "Lay-Up-Line Transfer Chains",
 "ar": "Press / Glue Line",
 "st": "WO Closed",
 "open": false,
 "ty": "Maintenance order",
 "h": 1.0,
 "closed": "2026-08-25",
 "type": "1",
 "centre": "Glue Line",
 "priority": "2 Urgent",
 "state": "Scheduled",
 "plan": "Shut down",
 "craft": "MLW",
 "path": [
  {
   "code": "10",
   "label": "Work Requested",
   "d": "2026-08-25"
  },
  "…"
 ],
 "parts": [
  {
   "desc": "Belt, lul drive, eagle pd spm",
   "direct": false,
   "amount": 365.47,
   "qty": 1.0,
   "um": "EA"
  }
 ],
 "files": 2,
 "where": [
  {
   "a": "PP",
   "an": "Pollock Plywood Plant"
  },
  "…"
 ],
 "safety": false,
 "hot": false
}
```

### `GET /api/search?q=bark`

```json
{
 "as_of": "2026-08-25",
 "q": "bark",
 "results": [
  {
   "type": "machine",
   "id": "PP501B",
   "label": "PP501B Debarker Area",
   "sub": "1718 orders"
  },
  "…"
 ]
}
```

