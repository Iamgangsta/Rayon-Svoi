# Compact 1990s Courtyard — Art Integration Specification

## Goal

Replace the current clean placeholder courtyard art with a cohesive, compact post-Soviet 1990s courtyard while preserving the existing Phaser yard implementation and all gameplay rules.

## Approved visual direction

- Isometric, detailed 3D diorama with a grounded late-1990s post-Soviet neighborhood mood.
- Worn five-story panel apartment blocks, aged balconies, peeling plaster, patched asphalt and concrete paths.
- Rusted garage doors, small kiosk, old domestic cars, benches, playground equipment, fences, bins, utility poles and mature trees.
- Muted concrete, faded brick, rust and dark green vegetation; restrained warm amber window/light accents.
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

The approved visual task does not authorize changing grid rules, cell unlock/purchase behavior, building footprints, building definitions, economy, prices, timers, rewards, API contracts, database schema or saved progress.

The product-level phrase “expand from 4×4 to 8×8” must not be implemented by changing the current grid model in this art-only phase. The code currently models an 8×8 grid with an excluded border and a 4×4 starter zone. Any future change to progression or cell unlocking requires a separate gameplay decision and approval.

## Asset acceptance checklist

1. Background is a clean environment plate with no HUD, UI, floating labels, game-building icons or text.
2. Keep the central playable paving visually calm and free of fixed props so the existing grid and 2×2 building sprites remain legible.
3. Put fixed scenery around the perimeter; do not place cars, trees, fences, playground objects or dumpsters underneath buildable footprints.
4. Match the exact background dimensions (1672×941) or update the shared dimensions and all geometry tests together after measuring the final asset.
5. Keep contrast and lighting consistent with the existing eight building sprites; avoid excessively dark central paving.
6. Verify all 64 grid centers and all legal 2×2 footprints remain on unobstructed paving using the geometry test.
7. Verify landscape and portrait browser profiles, camera drag/pinch, and Telegram safe-area behavior.
8. Keep the original asset available in Git history for straightforward rollback.

## Relevant implementation files

- `client/src/yard.ts` — Phaser background, camera, grid and building rendering.
- `shared/src/yardLayout.ts` — background dimensions and grid anchor.
- `shared/src/config.ts` — grid size, starter cells, excluded border and building placement rules.
- `client/src/art/buildingSprites.ts` — the eight approved building sprite registrations.
- `scripts/test-yard-layout.mjs` — grid geometry and sprite asset contract.
- `scripts/test-yard-camera-contract.mjs` — shared camera/background contract.

## Delivery sequence

1. Produce and inspect the clean environment background at the required aspect and coordinate system.
2. Integrate the background as a separate asset-only change.
3. Run geometry, art-manifest, camera and mobile visual checks.
4. Review the rendered result before changing any building sprites or HUD artwork.
