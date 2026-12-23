import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BUILDABLE_CELLS,
  EXCLUDED_CELLS,
  EXCLUDED_CELL_REASONS,
  PURCHASABLE_CELLS,
  START_CELLS,
  YARD_BG,
  YARD_GRID,
  cellCol,
  cellRow,
  isBuildableCell,
  buildingFootprintCells,
  buildingClearanceCells,
  canPlaceBuildingAt,
} from '@rayon/shared';

/** Задача №12: клетки на объектах окружения исключены из строительной сетки; сетка привязана к фону */
const root = fileURLToPath(new URL('../../', import.meta.url));
const objects = JSON.parse(readFileSync(`${root}tools/background/yard_objects.json`, 'utf8')).objects as Record<
  string,
  [number, number][]
>;

const center = (cell: number) => {
  const tw = YARD_GRID.tileWidth;
  const th = tw / 2;
  const i = cellRow(cell);
  const j = cellCol(cell);
  return { x: YARD_GRID.centerX + ((i - j) * tw) / 2, y: YARD_GRID.centerY + ((i + j - 7) * th) / 2 };
};
const inDiamond = (cell: number, x: number, y: number) => {
  const c = center(cell);
  const tw = YARD_GRID.tileWidth;
  return Math.abs(x - c.x) / (tw / 2) + Math.abs(y - c.y) / (tw / 4) <= 1;
};
const inPoly = (poly: [number, number][], x: number, y: number) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
/** Какая доля ромба клетки лежит на крупных объектах окружения (по контурам из yard_objects.json) */
const overlap = (cell: number) => {
  const c = center(cell);
  const tw = YARD_GRID.tileWidth;
  let total = 0;
  let hit = 0;
  const names = new Set<string>();
  for (let y = c.y - tw / 4; y <= c.y + tw / 4; y += 3)
    for (let x = c.x - tw / 2; x <= c.x + tw / 2; x += 3) {
      if (!inDiamond(cell, x, y)) continue;
      total++;
      for (const [name, poly] of Object.entries(objects))
        if (inPoly(poly, x, y)) {
          hit++;
          names.add(name);
          break;
        }
    }
  return { frac: hit / total, names: [...names] };
};

describe('привязка сетки к фону и список исключённых клеток', () => {
  it('сетка 8×8 целиком лежит на фоне, а размеры фона совпадают с файлом', () => {
    const png = readFileSync(`${root}client/public/assets/courtyard-background.png`);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([YARD_BG.width, YARD_BG.height]);
    for (let c = 0; c < 64; c++) {
      const p = center(c);
      const tw = YARD_GRID.tileWidth;
      expect(p.x - tw / 2, `клетка ${c}`).toBeGreaterThanOrEqual(0);
      expect(p.x + tw / 2, `клетка ${c}`).toBeLessThanOrEqual(YARD_BG.width);
      expect(p.y - tw / 4, `клетка ${c}`).toBeGreaterThanOrEqual(0);
      expect(p.y + tw / 4, `клетка ${c}`).toBeLessThanOrEqual(YARD_BG.height);
    }
  });

  it('единый список: исключённые + строительные = 64, стартовые 16 внутри строительных, цена покупки считается по нему', () => {
    expect(EXCLUDED_CELLS.length + BUILDABLE_CELLS.length).toBe(64);
    expect(new Set([...EXCLUDED_CELLS, ...BUILDABLE_CELLS]).size).toBe(64);
    expect([...BUILDABLE_CELLS]).toEqual([...BUILDABLE_CELLS].sort((a, b) => a - b));
    expect(START_CELLS.length).toBe(16);
    for (const c of START_CELLS) expect(isBuildableCell(c)).toBe(true);
    expect(PURCHASABLE_CELLS).toBe(BUILDABLE_CELLS.length - 16);
    expect(EXCLUDED_CELLS.length).toBeGreaterThan(0); // двор действительно содержит объекты на сетке
  });

  it('у каждой исключённой клетки есть причина — название объекта окружения', () => {
    for (const c of EXCLUDED_CELLS) expect(EXCLUDED_CELL_REASONS[c], `клетка ${c}`).toMatch(/\S{4,}/);
  });

  it('клетки на крупных объектах (дом, корт и ограда, тренажёры, киоск, рынок, гаражи) исключены, и наоборот', () => {
    for (let c = 0; c < 64; c++) {
      const o = overlap(c);
      if (o.frac > 0.12) expect(isBuildableCell(c), `клетка ${c} лежит на «${o.names.join(', ')}» (${(o.frac * 100).toFixed(0)}%)`).toBe(false);
      if (isBuildableCell(c)) expect(o.frac, `строительная клетка ${c} задевает «${o.names.join(', ')}»`).toBeLessThanOrEqual(0.06);
    }
    // названия в причинах — настоящие объекты из списка контуров или общая подпись для кустов, лавочек и мелочи
    const known = Object.keys(objects);
    for (const c of EXCLUDED_CELLS) {
      const why = EXCLUDED_CELL_REASONS[c];
      expect(known.some((n) => why.includes(n)) || /кусты|окружения|отрезана/.test(why), `причина клетки ${c}: ${why}`).toBe(true);
    }
  });
});

describe('клиент использует единый список клеток', () => {
  const yard = readFileSync(`${root}client/src/yard.ts`, 'utf8');
  const app = readFileSync(`${root}client/src/app.ts`, 'utf8');

  it('сцена: фон и сетка в одних координатах, клетки только из списка, у исключённых нет ни плитки, ни замка, ни клика', () => {
    expect(yard).toContain('assets/courtyard-background.png'); // фон — часть сцены, двигается вместе с сеткой
    expect(yard).toContain('YARD_GRID.tileWidth');
    expect(yard).toContain('for (const cl of BUILDABLE_CELLS)');
    expect(yard).toContain('canBuyCell(cl, purchased)'); // то же правило, что на сервере
    expect(yard).toContain("if (!isBuildableCell(i * N + j)) continue; // клетка на объекте двора");
    expect(yard).toContain('lock: !occupied && (kind ===');
  });

  it('интерфейс считает свободные клетки только по строительным и не отправляет обучение на исключённые', () => {
    expect(app).toContain('filter(isBuildableCell)');
    expect(app).toContain('isBuildableCell(c) && !busy.has(c)');
  });
});


describe('строительная площадка здания 2×2 и свободный зазор', () => {
  it('строение занимает четыре клетки и не выходит за границы поля', () => {
    expect(buildingFootprintCells(27)).toEqual([27, 28, 35, 36]);
    expect(buildingFootprintCells(7)).toBeNull();
    expect(buildingFootprintCells(63)).toBeNull();
  });

  it('размещение требует все 4 клетки открытыми', () => {
    expect(canPlaceBuildingAt(27, [27, 28, 35, 36], [])).toBe(true);
    expect(canPlaceBuildingAt(27, [27, 28, 35], [])).toBe(false);
  });

  it('между зданиями обязателен минимум один свободный ряд/столбец', () => {
    expect(canPlaceBuildingAt(27, Array.from({ length: 64 }, (_, c) => c), [27])).toBe(false);
    expect(canPlaceBuildingAt(27, Array.from({ length: 64 }, (_, c) => c), [54])).toBe(true);
  });

  it('зона размещения включает 1-клеточный зазор вокруг footprint', () => {
    expect(buildingClearanceCells(27)).toContain(18);
    expect(buildingClearanceCells(27)).toContain(45);
  });
});


describe('строительная площадка здания 2×2 и свободный зазор', () => {
  it('строение занимает четыре клетки и не выходит за границы поля', () => {
    expect(buildingFootprintCells(27)).toEqual([27, 28, 35, 36]);
    expect(buildingFootprintCells(7)).toBeNull();
    expect(buildingFootprintCells(63)).toBeNull();
  });
  it('размещение требует все 4 клетки открытыми', () => {
    expect(canPlaceBuildingAt(27, [27, 28, 35, 36], [])).toBe(true);
    expect(canPlaceBuildingAt(27, [27, 28, 35], [])).toBe(false);
  });
  it('между зданиями обязателен минимум один свободный ряд/столбец', () => {
    expect(canPlaceBuildingAt(27, Array.from({ length: 64 }, (_, c) => c), [27])).toBe(false);
    expect(canPlaceBuildingAt(27, Array.from({ length: 64 }, (_, c) => c), [54])).toBe(true);
  });
  it('зона размещения включает 1-клеточный зазор вокруг footprint', () => {
    expect(buildingClearanceCells(27)).toContain(18);
    expect(buildingClearanceCells(27)).toContain(45);
  });
});
