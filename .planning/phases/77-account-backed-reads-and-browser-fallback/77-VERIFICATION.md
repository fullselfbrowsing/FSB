---
phase: 77-account-backed-reads-and-browser-fallback
status: human_needed
---

# Account-backed reads and visible-page fallback

The Asana, GitLab, and Netlify cohorts reuse the existing authorized tab transport. Retool binds cookie and CSRF handling to a supported exact tab origin. ClickUp returns an unavailable outcome when its prior session transport is unsupported.

The Gemini fallback reads only the visible active conversation with a bounded isolated-page parser. Tests reject hidden content and unconfirmed page shells. Neither fallback nor a passing fixture supplies browser evidence.

APP-01 awaits signed-in transport evidence. APP-02 has a working visible-page fallback and corrected commerce provenance. Remaining unsupported app contracts and fallback paths need review.
