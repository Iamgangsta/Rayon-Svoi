# Compact 1990s Courtyard — Art Integration Specification

## Goal

Create a game-ready courtyard environment for the main yard screen of «РАЙОН: СВОИ». The visual target is the first approved main-screen concept from this project, not the later rejected realistic/painterly courtyard image.

## Authoritative visual direction

- Match the first approved screen concept: polished stylized 3D game diorama / miniature environment, with clear readable forms, appealing material rendering and deliberate game-art composition.
- Keep the post-Soviet 1990s identity: compact panel-block courtyard, worn five-story apartment facades, aged balconies, patched asphalt and concrete paths, rusted garages, old domestic cars, a small kiosk, benches, playground details, fences, bins and mature trees.
- The environment should feel like a cohesive premium mobile strategy game scene, not a photograph, architectural visualization, gritty photorealistic painting or wide open-world city.
- Use the concept's stylized proportions, lighting, material finish, camera perspective and visual hierarchy as the reference. Do not invent a new art style for the background.
- Palette: concrete grey, faded plaster and brick, muted dark green vegetation, controlled rust, warm amber/orange highlights. Keep the center readable and sufficiently bright for gameplay.
- No contemporary luxury architecture, modern cars, futuristic/cyberpunk styling, giant cityscape, UI labels or text baked into the background.

## Existing runtime contract (must be preserved)

- Phaser loads `client/public/art/assets/courtyard-background.png` as the single world-space background.
- Background coordinate space is `1672 × 941`; keep `shared/src/yardLayout.ts` synchronized with the actual image dimensions.
- Current grid anchor is `centerX: 796`, `centerY: 516`, `tileWidth: 164`.
- The current grid is 8×8. Its outer ring is excluded from construction, leaving a 6×6 buildable interior; the central 4×4 is the starter area.
- Building footprint remains 2×2 cells.
- Exactly eight gameplay building types remain registered: kiosk, garage, hq, bench, sportground, gym, market and club.
- Background decorations are scenery only. They must not become buildable cells, buildings, producers, resources or clickable gameplay objects.
- Camera drag, pinch zoom, safe-area layout, portrait fallback and landscape-first HUD remain intact.
- Keep the background as a Phaser world object so it moves and scales with the grid. Do not add a second CSS background.

## Important scope boundary

This is a visual-only task. It does not authorize changing grid rules, cell unlock/purchase behavior, building footprints, building definitions, economy, prices, timers, rewards, API contracts, database schema or saved progress.

The product-level phrase “expand from 4×4 to 8×8” must not be implemented by changing the current grid model in this art-only phase. The code currently models an 8×8 grid with an excluded border and a 4×4 starter zone. Any future change to progression or cell unlocking requires a separate gameplay decision and approval.

## Asset acceptance checklist

1. The environment plate must match the first approved main-screen concept's stylized 3D diorama language; reject realistic photography/painterly reinterpretations.
2. No HUD, UI, floating labels, game-building icons or text baked into the background.
3. Keep the central playable paving visually calm and free of fixed props so the existing grid and 2×2 building sprites remain legible.
4. Put fixed scenery around the perimeter; do not place cars, trees, fences, playground objects or dumpsters underneath buildable footprints.
5. Match the exact background dimensions (1672×941) or update the shared dimensions and all geometry tests together after measuring the final asset.
6. Keep contrast, camera perspective, lighting and material finish consistent with the first approved screen concept and the existing eight building sprites; avoid excessively dark central paving.
7. Verify all 64 grid centers and all legal 2×2 footprints remain on unobstructed paving using the geometry test.
8. Verify landscape and portrait browser profiles, camera drag/pinch, and Telegram safe-area behavior.
9. Keep the original asset available in Git history for straightforward rollback.

## Relevant implementation files

- `client/src/yard.ts` — Phaser background, camera, grid and building rendering.
- `shared/src/yardLayout.ts` — background dimensions and grid anchor.
- `shared/src/config.ts` — grid size, starter cells, excluded border and building placement rules.
- `client/src/art/buildingSprites.ts` — the eight approved building sprite registrations.
- `scripts/test-yard-layout.mjs` — grid geometry and sprite asset contract.
- `scripts/test-yard-camera-contract.mjs` — shared camera/background contract.

## Delivery sequence

1. Use the first approved main-screen concept as the visual target; do not use the rejected realistic courtyard image.
2. Produce and inspect a clean environment background at the required aspect and coordinate system.
3. Integrate the background as a separate asset-only change.
4. Run geometry, art-manifest, camera and mobile visual checks.
5. Review the rendered result before changing any building sprites or HUD artwork.
