---
quick_id: 261228-prh
mode: quick
phase: quick-261228-prh
plan: 01
type: execute
wave: 1
depends_on: []
autonomous: true
---

# Approvals judge the words a control shows, and an approved address opens

The owner, 2026-12-28: "yes please", to both things found while Bypass permissions was tested. The owner approved this plan.

With Bypass permissions off, FSB judges a press by the words the owner reads on the control, and an address the owner
approves opens, once.

| Asks | Stays quiet |
| --- | --- |
| "Delete" in an app's menu | A mail row "Your order has shipped" |
| "Send", "Pay" or "Buy" on a button, however the app draws it | A chat row that ends in "Send me the file" |
| "Allow from this source", "Pair new device" | "Passwords & accounts", "Permission manager", "Installed apps" |
| "Add account", "Change password" | A web search result "How to buy a house" |
| A cart bar "3 items, Checkout, $24.50" | Scrolling, dragging and typing, as before |

It makes no difference whether the agent names the control, uses its ref or taps a position. The rules:

1. A control with words of its own is judged by those, as before.
2. Otherwise its title counts: the first text inside it, or the text beside a bare switch.
3. Further texts inside it count only when they are as short as a button's, three words at most. In a web link that goes for
   the title too.
4. Inside a control "account", "password" and "permission" count only next to a verb, as in "Add account".

Three things the owner saw and approved:

1. More sheets than before, now and then for something harmless, such as a note titled "Buy milk".
2. Addresses with such words still ask. Opening a page pays nothing, but some links act as soon as they open.
3. The work goes onto the branch and the pull request of 261228-03e, since both change the same files.

## Tasks

1. `project/ControlText.kt`: a control's title and its other texts, found by the functions that name it for the agent, so the
   name the agent reads and the words FSB judges cannot drift apart. `project/LiveTree.kt` fills it in, for a ref and a point.
2. `safety/EffectClassifier.kt`: one judge with the rules above, for the supervisor, the executor and the session recorder.
3. `safety/ConfirmationGate.kt` and `safety/SafetySupervisor.kt`: an approved tap by position runs only while the same kind of
   control is still under it.
4. Addresses, in `act/ActionExecutor.kt`, `act/HeldStart.kt` and `PhoneAccessibilityService.kt`: the approval is for that one
   address and used up by it, its run waits for no app in front, and asking is not an attempt. The sheet names the site and
   the path.
5. The guide, `AGENTS.md`, `DEVICE-GAP.md` and the changelog.
6. Tests beside the code, and a run on a throwaway emulator. The owner's phone is not touched.

Not in this change: words in other languages than English.
