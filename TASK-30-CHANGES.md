# Task 30 — Quest completion reward animation

- Added a compact celebratory overlay after the quest claim API returns successfully.
- Shows completed-quest message, the configured resource reward, and XP amount.
- Added a halo pulse and 12 short golden spark particles, with responsive sizing and reduced-motion support.
- Overlay self-removes after 1.9 seconds.
- Trigger is strictly after the server-confirmed claim; no reward/economy logic, API calls, storage, or server code changed.

Validation: archive integrity checked with `unzip -t`. Client build/browser visual test not run in this environment.
