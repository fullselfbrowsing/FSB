# Measurements

Local fixture measurements. Not a phone dump.

## Token method

name: chars-div-4
label: estimate
formula: ceil(character length of the filtered projection / 4)
api: none

## Ref scheme

Primary key fields are window id, resource id, class name, and normalized text. Bounds and ancestor path are tie-break only. vendor_hash: not used

grammar_change: none

These fixture token counts are not the mainstream-app bar and are not evidence about mainstream apps. A missing Pixel or Samsung is a gap, not a grammar change, and a device gap is not a reason to change FSB's grammar.

unmodified FSB pass not run

| framework | tokens | token_method | token_label | fidelity | latency | ref_stability | device_gap |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Views | 47 | chars-div-4 | estimate | resource-ids-present | fixture-local:0 | n/a-single-snapshot | n/a-fixture |
| Compose-with-testTags | 36 | chars-div-4 | estimate | resource-ids-present | fixture-local:0 | n/a-single-snapshot | n/a-fixture |
| Compose-without-testTags | 36 | chars-div-4 | estimate | resource-ids-absent | fixture-local:0 | n/a-single-snapshot | n/a-fixture |
| Flutter-empty | 31 | chars-div-4 | estimate | empty-tree | fixture-local:0 | n/a-single-snapshot | n/a-fixture |
| WebView | 33 | chars-div-4 | estimate | unique-ids-present | fixture-local:0 | n/a-single-snapshot | n/a-fixture |
| game-empty | 29 | chars-div-4 | estimate | empty-tree | fixture-local:0 | n/a-single-snapshot | n/a-fixture |
| RecyclerView-scroll-and-return | 50 | chars-div-4 | estimate | scroll-and-return-stable | fixture-local:0 | stable e4 to e4, collisions 1 | n/a-fixture |
| Pixel | n/a-no-live-tree | chars-div-4 | estimate | GAP — no live tree | GAP — no live tree | n/a-no-live-tree | GAP — no Pixel attached |
| Samsung | n/a-no-live-tree | chars-div-4 | estimate | GAP — no live tree | GAP — no live tree | n/a-no-live-tree | GAP — no Samsung attached |
