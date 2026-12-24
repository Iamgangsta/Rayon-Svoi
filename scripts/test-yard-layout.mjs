import assert from 'node:assert/strict';
import {
  BUILDABLE_CELLS,
  START_CELLS,
  LIMITS,
  isBuildableCell,
  isStartCell,
  buildingFootprintCells,
  canPlaceBuildingAt,
} from '../shared/src/config.ts';

const n = LIMITS.GRID_SIZE;
const border = [];
for (let cell = 0; cell < n * n; cell++) {
  const row = Math.floor(cell / n);
  const col = cell % n;
  if (row === 0 || row === n - 1 || col === 0 || col === n - 1) border.push(cell);
}
assert.equal(BUILDABLE_CELLS.length, 36, '6x6 interior should have 36 buildable cells');
assert.equal(START_CELLS.length, 16, 'central 4x4 should contain 16 starter cells');
assert.ok(START_CELLS.every(isBuildableCell), 'every starter cell must be buildable');
assert.ok(border.every((cell) => !isBuildableCell(cell)), 'outer ring must remain blocked');

for (let cell = 0; cell < n * n; cell++) {
  const footprint = buildingFootprintCells(cell);
  const valid = footprint !== null && footprint.every(isBuildableCell);
  assert.equal(canPlaceBuildingAt(cell, [], []), valid, `placement validity must match full 2x2 footprint at cell ${cell}`);
}

const validAnchors = BUILDABLE_CELLS.filter((cell) =>
  canPlaceBuildingAt(cell, [], []),
);
assert.ok(validAnchors.length > 0, 'there must be valid first-building placements');

for (const first of validAnchors) {
  for (const second of validAnchors) {
    const firstFootprint = new Set(buildingFootprintCells(first));
    const secondFootprint = buildingFootprintCells(second);
    const overlaps = secondFootprint.some((cell) => firstFootprint.has(cell));
    assert.equal(
      canPlaceBuildingAt(second, [], [first]),
      !overlaps,
      `second building at ${second} should ${overlaps ? 'be blocked' : 'fit'} when first is at ${first}`,
    );
  }
}

assert.ok(START_CELLS.some((cell) => canPlaceBuildingAt(cell, [], [])), 'tutorial must have at least one legal placement in starter area');
console.log(`Yard layout checks passed: ${BUILDABLE_CELLS.length} buildable cells, ${START_CELLS.length} starter cells, all 2x2 footprints and pairwise collisions verified.`);


// Geometry regression guard: the isometric grid is anchored in the same source-image
// coordinate space as Phaser's courtyard background (not CSS viewport coordinates).
import { YARD_BG, YARD_GRID } from '../shared/src/yardLayout.ts';
assert.equal(YARD_BG.width, 1672, 'courtyard art width must match the source background');
assert.equal(YARD_BG.height, 941, 'courtyard art height must match the source background');
assert.ok(YARD_GRID.centerX > 0 && YARD_GRID.centerX < YARD_BG.width, 'grid center X must be inside background');
assert.ok(YARD_GRID.centerY > 0 && YARD_GRID.centerY < YARD_BG.height, 'grid center Y must be inside background');
assert.ok(YARD_GRID.tileWidth >= 120 && YARD_GRID.tileWidth <= 200, 'grid tile width should stay in the intended visual range');
const half = YARD_GRID.tileWidth / 2;
const halfHeight = half / 2;
const gridCenters = Array.from({ length: n * n }, (_, cell) => {
  const i = Math.floor(cell / n), j = cell % n;
  return {
    x: YARD_GRID.centerX + ((i - j) * YARD_GRID.tileWidth) / 2,
    y: YARD_GRID.centerY + ((i + j - (n - 1)) * halfHeight) / 2,
  };
});
assert.ok(gridCenters.every(({ x, y }) => x >= 0 && x <= YARD_BG.width && y >= 0 && y <= YARD_BG.height),
  'all isometric cell centers must remain within the background coordinate space');
console.log(`Grid/background geometry verified: ${YARD_BG.width}×${YARD_BG.height}, center ${YARD_GRID.centerX},${YARD_GRID.centerY}, tile ${YARD_GRID.tileWidth}.`);


// Art pipeline regression guard: validate the catalog and its manifest without brittle multiline regex parsing.
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../client/public/art/assets/buildings/', import.meta.url));
const artSource = await readFile(new URL('../client/src/art/buildingSprites.ts', import.meta.url), 'utf8');
const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
assert.deepEqual(manifest.canvas, { width: 288, height: 360 }, 'building sprite canvas must remain the shared 288×360 transparent artboard');
assert.deepEqual(manifest.anchor, { x: 144, y: 282 }, 'sprite anchor must match the in-game shared placement anchor');

const catalogStart = artSource.indexOf('export const BUILDING_SPRITES');
assert.ok(catalogStart >= 0, 'building sprite catalog export must exist');
const catalog = artSource.slice(catalogStart);
const registered = [...catalog.matchAll(/^\s{2}(\w+):\s*\{\s*file:\s*'([^']+)'\s*,\s*bounds:\s*\{\s*x0:\s*(\d+)\s*,\s*y0:\s*(\d+)\s*,\s*x1:\s*(\d+)\s*,\s*y1:\s*(\d+)\s*\}\s*\}\s*,?$/gm)];
assert.equal(registered.length, 8, 'all eight core building types must have registered art');
assert.equal(Object.keys(manifest.sprites).length, 8, 'art manifest must contain all eight core buildings');
for (const [, type, file, x0, y0, x1, y1] of registered) {
  assert.ok(manifest.sprites[type], `manifest missing ${type}`);
  assert.equal(manifest.sprites[type].file, file, `manifest filename mismatch for ${type}`);
  assert.deepEqual(manifest.sprites[type].bounds, { x0: Number(x0), y0: Number(y0), x1: Number(x1), y1: Number(y1) }, `sprite bounds mismatch for ${type}`);
  for (const variant of ['', '_l2', '_l3']) {
    const asset = join(root, file.replace('.png', `${variant}.png`));
    await stat(asset);
    const png = await readFile(asset);
    assert.equal(png.toString('ascii', 1, 4), 'PNG', `${type}${variant} must be a PNG`);
    assert.equal(png.readUInt32BE(16), manifest.canvas.width, `${type}${variant} width must match the shared artboard`);
    assert.equal(png.readUInt32BE(20), manifest.canvas.height, `${type}${variant} height must match the shared artboard`);
  }
}
console.log('Building art checks passed: 8 types × 3 levels, all PNGs present, shared canvas/anchor and manifest bounds consistent.');
