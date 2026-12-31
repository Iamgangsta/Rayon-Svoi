---
paths:
  - "server/**/*.py"
  - "server/**/*.sql"
---

# Server rules
- FastAPI + Python + asyncpg/PostgreSQL is the current backend baseline; verify actual patterns before editing.
- Validate Telegram initData on the server. Never accept a client-supplied user ID as authenticated identity.
- Server owns balances, transactions, construction eligibility, slot assignment, build timers, offline accrual, progression, and anti-replay/anti-tamper checks.
- Use parameterized SQL and explicit transaction boundaries for multi-step writes.
- Never log secrets, raw credentials, payment tokens, or unnecessary personal data.
- Schema changes require migration/backward-compatibility review and tests. Do not apply production migrations.
