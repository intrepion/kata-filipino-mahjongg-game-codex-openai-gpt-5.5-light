# Authored coverage

The report instruments both authored TypeScript files. The rules suite runs in a temporary directory, and a headless Chromium session runs the game over a loopback server. Use the repository's locked Playwright dependency and its matching Chromium build. The existing verification and deployment steps are unchanged.

Remaining branches are compatibility and defensive invariants: the older
non-globalThis entry point, an unexpected Claim Priority reason, asking for a
winning explanation without a winning hand, advancing an already-finished round,
and passing a guided stage without any available claim. The shipped flows and
coverage scope are unchanged.
