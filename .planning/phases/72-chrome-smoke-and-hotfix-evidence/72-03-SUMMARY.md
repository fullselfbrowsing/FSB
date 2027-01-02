---
phase: 72-chrome-smoke-and-hotfix-evidence
plan: 03
status: complete
requirements-completed: [SMOKE-01, SMOKE-03]
---

# Capability smoke inventory

`catalog/capability-smoke-inventory.json` covers 129 audited app IDs and all 129 service labels in the shipped catalog. Four reviewed public cases can run from the command line. Twelve account-backed cases record the operation, required inputs, and pass conditions without keeping account identifiers or inputs. The Bitbucket and Jira entries specify second-page checks.

The inventory was checked against all 2,319 packaged descriptors. The connected Chrome profiles exposed no matching account-backed tabs for the shortlist. Account checks remain pending an authorized session and the candidate build.
