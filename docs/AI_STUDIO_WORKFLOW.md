# AI Game Studio workflow — РАЙОН: СВОИ

This is a lightweight adaptation inspired by Claude Code Game Studios. It is not a wholesale import of that template and does not install its shell hooks, scripts, 49-agent hierarchy, or engine-specific scaffolding.

## Why this adaptation
The repository is an existing Telegram Mini App foundation. The adaptation adds project-aware role prompts, path-scoped rules, and two repeatable workflows without replacing the app or changing its runtime stack.

## Available Claude Code roles
- `producer`: scope, sequencing, continuity, status and work log.
- `technical-director`: architecture, security and integration decisions.
- `lead-programmer`: implementation across the existing client and API.
- `game-designer`: mechanics, economy, progression and monetization.
- `art-director`: visual consistency with the approved courtyard concept.
- `qa-lead`: test strategy and evidence quality.

These are role instructions for Claude Code subagents; they do not represent six independent running services or guarantee parallel execution.

## Skills
- `/rayon-next`: resume from project records and recommend one safe vertical slice.
- `/rayon-qa`: select, run and report the appropriate checks.

## Collaboration cycle
1. Read project status and work log.
2. Inspect real code and relevant approved design sources.
3. Propose a small change and acceptance criteria.
4. Obtain user approval for design/scope changes and sensitive operations.
5. Implement one vertical slice.
6. Run reproducible checks and capture real runtime evidence for visual changes.
7. Update project status and append the work log.
8. Report commits, changed files, checks, and outstanding gaps.

## Deliberately not imported
- No automatic shell hooks or commit/push interceptors.
- No GitHub Actions changes.
- No new runtime dependencies.
- No Phaser/Godot/Unity/Unreal setup.
- No Render or production configuration changes.
- No automatic commits, merges, deployments, or external actions.

## Upstream
Inspired by [Donchitos/Claude-Code-Game-Studios](https://github.com/Donchitos/Claude-Code-Game-Studios), MIT-licensed. This repository contains a small project-specific adaptation, not a vendored copy of upstream source.
