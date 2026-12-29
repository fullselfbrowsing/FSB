# 0039. Show where FSB has completed tasks

- Status: Accepted
- Date: 2026-12-10

## Context and problem statement

The extension Memory tab and showcase About page presented the bundled guide inventory as built-in knowledge. The owner wanted each site on the graph to have an example of work FSB had done there.

## Considered options

1. Keep a graph of the sites with bundled automation guides.
2. Populate the shared graph from reviewed benchmark results and recorded workflows.

## Decision outcome

Use reviewed results and recorded workflows. A benchmark site appears after at least one task starting on that hostname receives credit. Its entry shows a credited task and the site's completed and attempted task counts. A recorded session qualifies a public hostname when a successful FSB action returns content or controls from that site. Attribute the result using its reported origin or a confirmed tab in the same session. A URL mention, tab listing, navigation alone or error page does not establish a workflow. A session example describes only the action observed. Only reviewed benchmark tasks contribute to the benchmark counts.

## Consequences

Overview, Expanded and both legends read the same snapshot. Searching for a hostname displays its evidence as text for keyboard and screen-reader users. Hostnames, original benchmark prompts and public page or feature names retain their original spelling. Both surfaces translate category names, evidence labels and session descriptions.

The graph reads no personal browsing history at runtime. The reserved `get_site_guide` tool returns a null guide. Run `node scripts/build-tested-sites.mjs` after updating the reviewed results or adding a verified workflow to the [recorded sites catalog](../../scripts/data/recorded-site-workflows.json). Keep account identifiers, private URLs and transcript contents out of the catalog.

## Evidence

[Reviewed benchmark results](../../mind2web/BENCHMARK-REPORT.md) · [Snapshot parity test](../../tests/about-knowledge-categories-parity.test.js) · [Previous graph interaction decision](0028-control-panel-site-knowledge-graph.md)
