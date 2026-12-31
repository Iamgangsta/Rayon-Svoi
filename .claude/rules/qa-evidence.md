---
paths:
  - ".github/workflows/**/*"
  - "server/tests/**/*"
  - "**/*test*"
  - "**/*spec*"
---

# QA evidence rules
- A green client build proves compilation/bundling only; it does not prove a working Telegram user journey.
- Passing pytest tests prove only the behaviors covered by those tests.
- Distinguish CI from local, integration, end-to-end, visual, and production checks.
- Never invent a test run, screenshot, device, browser, environment, or successful result.
- Keep checks reproducible and report exact commands and outcomes.
