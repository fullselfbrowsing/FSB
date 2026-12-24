# Local injection classifier

Google's layered prompt-injection defense combines detection with constrained capabilities and human confirmation. AgentDojo demonstrates attacks on instruction-following agents through tool data and motivates retaining the existing package and confirmation policy when a text classifier clears a screen.

Use a deterministic offline classifier that scores instruction override markers, imperative action language, and high-risk targets or role impersonation. Use a three-way outcome with a deliberately conservative middle band. Normalize Unicode and the case of displayed text. Apply the decision before emitting tree text or accepting a live action, and stop even on an uncertain result. Use a small local dataset of positive, ambiguous, benign, and security-adjacent screens. Numbers from that dataset describe fixture coverage only.

- [Google's layered prompt-injection defense](https://blog.google/security/mitigating-prompt-injection-attacks/)
- [AgentDojo paper](https://arxiv.org/abs/2406.13352)
- [Android RemoteInput contract](https://developer.android.com/reference/android/app/RemoteInput)
- [FSB replay shape](https://github.com/fullselfbrowsing/FSB/blob/main/extension/utils/lattice-replay.js)
