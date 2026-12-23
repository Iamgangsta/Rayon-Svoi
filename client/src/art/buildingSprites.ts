// СОЗДАНО АВТОМАТИЧЕСКИ: tools/sprites/make.py. Не править руками — перегенерировать.
export const SPRITE_W = 288;
export const SPRITE_H = 360;
/** ширина плитки на холсте спрайта: масштаб на экране = ширина клетки / SPRITE_TILE_W (одинаков у всех зданий) */
export const SPRITE_TILE_W = 192;
/** постоянная точка привязки: центр клетки на холсте спрайта */
export const SPRITE_ANCHOR = { x: 144, y: 282 };
export interface SpriteArt {
  file: string;
  /** граница плотных пикселей здания (без тени), px холста */
  bounds: { x0: number; y0: number; x1: number; y1: number };
}
export const BUILDING_SPRITES: Record<string, SpriteArt> = {
  kiosk: { file: 'kiosk.png', bounds: { x0: 84, y0: 142, x1: 220, y1: 324 } },
  garage: { file: 'garage.png', bounds: { x0: 72, y0: 160, x1: 230, y1: 336 } },
  hq: { file: 'hq.png', bounds: { x0: 74, y0: 73, x1: 219, y1: 320 } },
  bench: { file: 'bench.png', bounds: { x0: 92, y0: 203, x1: 220, y1: 326 } },
  sportground: { file: 'sportground.png', bounds: { x0: 53, y0: 176, x1: 235, y1: 329 } },
  gym: { file: 'gym.png', bounds: { x0: 82, y0: 179, x1: 233, y1: 325 } },
  market: { file: 'market.png', bounds: { x0: 54, y0: 167, x1: 239, y1: 327 } },
  club: { file: 'club.png', bounds: { x0: 76, y0: 138, x1: 215, y1: 328 } },
};
