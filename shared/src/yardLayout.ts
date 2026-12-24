// Layout for the clean courtyard background. No decorative background objects block construction.

/** Background dimensions; keep in sync with client/public/art/assets/courtyard-background.png */
export const YARD_BG = { width: 1672, height: 941 };
/** 8x8 isometric grid position and tile width in background coordinates */
// Mobile visual QA showed the playable paving still left a margin at the top/bottom;
// a small additional scale increase brings the outer diamonds closer to the yard contour.
export const YARD_GRID = { centerX: 796, centerY: 516, tileWidth: 164 };
/** Clean background has no excluded construction cells. */
export const EXCLUDED_CELL_REASONS: Readonly<Record<number, string>> = {};
