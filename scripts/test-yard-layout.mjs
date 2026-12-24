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
