---
name: rayon-qa
description: Run and report the appropriate non-production checks for the current Rayon Svoi change.
---

# Rayon QA

1. Read project status, work log, workflow YAML, package scripts, and test configuration.
2. Identify exactly which files changed and select only relevant checks.
3. Client: use the repository's configured package manager and run the actual client build.
4. Server: install from the declared requirements only when needed and run `pytest -q` from the server directory.
5. Inspect CI run/job conclusions for the exact commit when available.
6. For visual work, launch the real app and capture a real screenshot if the environment supports it.
7. Never touch Render, production data, secrets, or deployment settings.
8. Report command, commit, outcome, and limitations. A build is not an end-to-end test.
