# РАЙОН: СВОИ — project instructions

This repository is an existing Telegram Mini App game project. Do not treat it as a blank template.

## Project truth
- Read `PROJECT_STATUS.md` first, then the latest entries in `docs/WORK_LOG.md`.
- Read `docs/GAME_DESIGN_DOCUMENT.md`, `docs/STYLE_BIBLE.md`, and the relevant technical files before changing a system.
- The latest explicit user decision and newest dated status entry override older notes. If two current documents conflict and priority is unclear, stop and ask.
- Distinguish target design from implemented behavior. Never describe a planned feature as shipped.
- The approved visual anchor is `client/public/art/concept-main-screen.webp`; do not redesign it or replace it with a new concept without approval.

## Current repository architecture (verify before changing)
- Client: React 18 + TypeScript + Vite.
- Server: Python FastAPI + asyncpg/PostgreSQL.
- Telegram Mini App authentication: server validates raw Telegram initData; never trust a client-supplied user ID.
- Current code is an onboarding/foundation slice, not the complete game. Inspect actual code before assuming systems exist.
- Do not introduce Phaser, another engine, dependencies, services, or infrastructure without a reviewed technical decision.

## Non-negotiable boundaries
- Work only on `feature/game-foundation` unless the user explicitly names another branch.
- Never change `main`, merge a PR, alter Render, deploy, rotate secrets, or change production configuration without separate explicit approval.
- Never commit secrets, tokens, credentials, private user data, or production database contents.
- Do not overwrite or delete existing files without inspecting their current contents and explaining the change.
- Ask before any destructive, externally visible, paid, production, or irreversible action.
- Do not invent tests, screenshots, runtime results, or CI outcomes.

## Collaboration protocol
1. Inspect the current branch, relevant files, and existing tests.
2. Summarize the proposed change and its scope.
3. Preserve existing behavior unless the task explicitly changes it.
4. Implement the smallest coherent vertical slice.
5. Run the relevant checks when tools/environment permit; report exact commands and outcomes.
6. For visual changes, launch the real app and retain a real screenshot when possible. A generated concept image is not runtime evidence.
7. Update `PROJECT_STATUS.md` and append a dated entry to `docs/WORK_LOG.md` after meaningful work.
8. Report changed files, commits, checks, known gaps, and what was not verified.

## Design and gameplay guardrails
- The game is a personal post-Soviet courtyard/district strategy in Telegram Mini App form.
- Preserve the approved warm, sunny, cozy isometric 1990s courtyard art direction.
- The district has 12 differently shaped/size-compatible construction sites; do not silently hard-code a 4/5/3 distribution where source documents disagree.
- Building placement is server-authoritative; the server owns balances, timers, progression, and anti-tamper validation.
- Telegram Stars are relevant to this project. Do not mix in Legacy War currencies or systems.
- No gambling, betting, cash-prize tournaments, or promises of player earnings.
- Do not add buildings, currencies, tabs, mechanics, or monetization rules without approval.
- Preserve the five-tab navigation where applicable: ДВОР · БАНДА · СОБЫТИЯ · РЫНОК · ПРОФИЛЬ. If a newer explicit decision conflicts, ask before changing it.

## Definition of done
A task is done only when the requested behavior is implemented, relevant checks pass (or limitations are stated), documentation is updated, and no unapproved production/branch actions occurred.
