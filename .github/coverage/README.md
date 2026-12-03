# Authored coverage

The report instruments both authored TypeScript files. The rules suite runs in a temporary directory, and a headless Chromium session runs the game over a loopback server. Use the repository's locked Playwright dependency and its matching Chromium build. The existing verification and deployment steps are unchanged.