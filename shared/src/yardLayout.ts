// Layout for the clean courtyard background. No decorative background objects block construction.

/** Background dimensions; keep in sync with client/public/art/assets/courtyard-background.png */
export const YARD_BG = { width: 1672, height: 941 };
/** 8x8 isometric grid position and tile width in background coordinates */
export const YARD_GRID = { centerX: 796, centerY: 516, tileWidth: 144 };
/** Clean background has no excluded construction cells. */
export const EXCLUDED_CELL_REASONS: Readonly<Record<number, string>> = {};
