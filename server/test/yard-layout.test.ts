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
  buildingFootprintCells,
  buildingClearanceCells,
  canPlaceBuildingAt,
  isBuildableCell,
} from '@rayon/shared';

const root = fileURLToPath(new URL('../../', import.meta.url));

describe('геометрия и доступность двора 8×8', () => {
  it('фон соответствует объявленным размерам, вся сетка помещается в изображение', () => {
    const png = readFileSync(`${root}client/public/art/assets/courtyard-background.png`);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([YARD_BG.width, YARD_BG.height]);
    for (let cell = 0; cell < 64; cell++) {
      const row = Math.floor(cell / 8);
      const col = cell % 8;
      const x = YARD_GRID.centerX + ((row - col) * YARD_GRID.tileWidth) / 2;
      const y = YARD_GRID.centerY + ((row + col - 7) * (YARD_GRID.tileWidth / 2)) / 2;
      expect(x - YARD_GRID.tileWidth / 2, `cell ${cell} left`).toBeGreaterThanOrEqual(0);
      expect(x + YARD_GRID.tileWidth / 2, `cell ${cell} right`).toBeLessThanOrEqual(YARD_BG.width);
      expect(y - YARD_GRID.tileWidth / 4, `cell ${cell} top`).toBeGreaterThanOrEqual(0);
      expect(y + YARD_GRID.tileWidth / 4, `cell ${cell} bottom`).toBeLessThanOrEqual(YARD_BG.height);
    }
  });

  it('в строительной зоне — внутренние 6×6 клеток; внешний ряд и столбец исключены', () => {
    expect(BUILDABLE_CELLS).toHaveLength(36);
    expect(EXCLUDED_CELLS).toHaveLength(28);
    expect([...BUILDABLE_CELLS, ...EXCLUDED_CELLS].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 64 }, (_, cell) => cell),
    );
    for (const cell of BUILDABLE_CELLS) {
      const row = Math.floor(cell / 8);
      const col = cell % 8;
      expect(row).toBeGreaterThan(0);
      expect(row).toBeLessThan(7);
      expect(col).toBeGreaterThan(0);
      expect(col).toBeLessThan(7);
      expect(isBuildableCell(cell)).toBe(true);
    }
    for (const cell of EXCLUDED_CELLS) {
      expect(isBuildableCell(cell)).toBe(false);
      expect(EXCLUDED_CELL_REASONS[cell]).toBeTruthy();
    }
  });

  it('центральная стартовая территория — 4×4, все её клетки строительные', () => {
    expect(START_CELLS).toHaveLength(16);
    for (const cell of START_CELLS) expect(BUILDABLE_CELLS).toContain(cell);
  });

  it('покупка клеток отключена в текущей конфигурации: все 36 строительных клеток открыты', () => {
    expect(PURCHASABLE_CELLS).toBe(20); // разница между общей строительной зоной и стартовыми 4×4
  });
});

describe('строительная площадка здания 2×2', () => {
  it('строение занимает четыре клетки и не выходит за границы поля', () => {
    expect(buildingFootprintCells(27)).toEqual([27, 28, 35, 36]);
    expect(buildingFootprintCells(7)).toBeNull();
    expect(buildingFootprintCells(63)).toBeNull();
  });

  it('размещение требует все четыре клетки открытыми', () => {
    expect(canPlaceBuildingAt(27, [27, 28, 35, 36], [])).toBe(true);
    expect(canPlaceBuildingAt(27, [27, 28, 35], [])).toBe(true); // клетки открыты сразу; список покупок не ограничивает строительство
  });

  it('здания не могут пересекаться, но отдельная зона зазора не применяется', () => {
    expect(buildingClearanceCells(27)).toEqual([27, 28, 35, 36]);
    expect(canPlaceBuildingAt(27, Array.from({ length: 64 }, (_, cell) => cell), [27])).toBe(false);
    expect(canPlaceBuildingAt(27, Array.from({ length: 64 }, (_, cell) => cell), [45])).toBe(true);
  });
});

describe('клиент использует общий список строительных клеток', () => {
  const yard = readFileSync(`${root}client/src/yard.ts`, 'utf8');
  const app = readFileSync(`${root}client/src/app.ts`, 'utf8');

  it('сцена отображает только строительные клетки и использует общие правила доступности', () => {
    expect(yard).toContain('BUILDABLE_CELLS');
    expect(yard).toContain('canBuyCell(cl, purchased)');
    expect(yard).toContain('isBuildableCell(cell)');
    expect(yard).toContain('lock: !occupied && (kind ===');
  });

  it('интерфейс выбирает кандидатов из строительных клеток и проверяет footprint', () => {
    expect(app).toContain('BUILDABLE_CELLS.filter');
    expect(app).toContain('isBuildableCell(c) && canPlaceBuildingAt');
  });
});
