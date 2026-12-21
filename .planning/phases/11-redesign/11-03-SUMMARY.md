---
phase: 11-redesign
plan: 03
subsystem: phone-app
one_liner: Overview is one page: range chips, the orange card, a Tokens / Cost / Success rate graph, and Pair, Pause and Kill in one row.
completed: 2026-12-21
---

# Plan 11-03 summary

- Each tab of the panel is its own file. Rules is called Safeguard in the bottom bar.
- `UsageMeter` gives a per-day series, and hourly buckets kept for today only (`h/<day>/<hh>/<model>`). The day buckets are unchanged. Calls made before this build have no hour, so today's graph starts with the update while its totals are right.
- `UsageGraph` holds the graph's arithmetic without Android, so scale, ticks and the picked day are tested on the JVM.
- A card shows only for states that need the person: paused, reconnecting, disconnected, unreachable, interrupted, off.
- Gone, as in the design: Requests, To agent, From agent, Screenshots, Kept from the agent, Saved logins.

Deliberate: the graph also shows while unpaired when there is usage to show. Kill and Pause are hidden while unpaired.

Checked on the emulator next to the design, dark and light: bound with 30 days, 7 days and Today, Cost, Success rate, a picked day, Paused, Kill to the stopped page, unpaired with and without usage.
