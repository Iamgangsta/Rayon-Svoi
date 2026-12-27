import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { YARD_BG, YARD_GRID } from '../shared/src/yardLayout.ts';

const scene = await readFile(new URL('../client/src/yard.ts', import.meta.url), 'utf8');
const css = await readFile(new URL('../client/src/style.css', import.meta.url), 'utf8');

assert.deepEqual(YARD_BG, { width: 1672, height: 941 }, 'yard layout must match source background dimensions');
assert.ok(YARD_GRID.tileWidth > 0 && YARD_GRID.centerX > 0 && YARD_GRID.centerY > 0, 'grid geometry must be defined');
assert.match(scene, /add\.image\(YARD_BG\.width \/ 2, YARD_BG\.height \/ 2, 'yard_background'\)/, 'yard background must be a Phaser world object');
assert.match(scene, /cam\.setZoom\(this\.dpr \* this\.fit \* this\.uz\)/, 'camera zoom must include DPR, fit, and user zoom');
assert.match(scene, /cam\.centerOn\(YARD_BG\.width \/ 2 \+ this\.offX, YARD_BG\.height \/ 2 \+ this\.offY\)/, 'camera pan must move the shared world');
assert.match(scene, /Phaser\.Math\.Clamp\(pinchStart\.zoom \* distance\(a, b\) \/ pinchStart\.distance, 0\.48, 2\.4\)/, 'pinch zoom must stay in the supported range');
assert.match(css, /\.main\s*\{[^}]*background-image:\s*none\s*!important/s, 'CSS must not render a second stationary courtyard background');
assert.doesNotMatch(css, /courtyard-background\.png/, 'courtyard art must be rendered only once by Phaser; CSS must not add a stationary duplicate');
assert.match(css, /#yard\s*\{[^}]*background:\s*(?:#18202a|radial-gradient)\b/s, 'yard fallback must provide a CSS backdrop behind the transparent Phaser canvas');
assert.match(css, /touch-action:\s*none/, 'canvas must suppress browser touch gestures so Phaser owns pan/pinch');

console.log('Yard camera contract passed: single Phaser background, shared camera transform, wide-range pinch zoom, and mobile touch ownership.');
