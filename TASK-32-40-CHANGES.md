# Tasks 32–40 — visual feedback polish

Implemented as a grouped UI pass on top of task 31:

- **32 — Construction start:** after a successful server response, show a brief “Строительство началось” panel with the building name.
- **33 — Upgrade start:** show a separate “Улучшение началось” notice after the confirmed upgrade action.
- **34 — Construction completion:** detect the building's transition from active timer to completed state and show a completion card.
- **35 — Upgrade completion:** use the same confirmed transition but label it as an upgrade and show the resulting level.
- **36 — Building identity:** completion feedback includes the building's actual shared definition icon/name.
- **37 — Clear action status:** overlays use status/aria-live semantics and distinguish start from finish.
- **38 — Short presentation:** overlays self-dismiss and do not block interaction.
- **39 — Responsive visual style:** cards adapt to narrow mobile widths and reuse the game's dark/gold palette.
- **40 — Motion accessibility:** animations are minimized for `prefers-reduced-motion` users.

Changed: `client/src/app.ts`, `client/src/style.css`; added this changelog.
Server, APIs, economy, building times, progression, and persistence were not modified.

Validation: ZIP integrity checked. TypeScript build and browser runtime test were not run.
