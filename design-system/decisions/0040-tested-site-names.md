# 0040. Label tested sites by their public names

- Status: Accepted
- Date: 2026-12-10

## Context and problem statement

In the expanded graph, several Google services had long labels ending in the same domain. The owner asked to see recognizable names on the nodes and the full domain on hover.

## Considered options

Trim the suffix from each hostname, or use the public name of the service observed there. Trimming `mail.google.com` would miss the name Gmail.

## Decision outcome

Both graphs use the public site or service name when known and fall back to the recorded hostname. Give services sharing a brand distinct labels, such as Google Drive and Google Scholar. Keep a domain suffix when it is part of the brand, as in Booking.com.

## Consequences

Hover shows the exact hostname and task evidence. Searching by name or hostname reveals the same information for keyboard and touch users. The hostname identifies each site's evidence and counts across all locales.

## Evidence

[Public site names](../../scripts/data/tested-site-names.json) · [Tested sites and evidence](0039-tested-sites.md)
