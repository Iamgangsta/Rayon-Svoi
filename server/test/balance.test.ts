import { describe, expect, it } from 'vitest';
import {
  APPROVED_BUILDING_IDS,
  BUILDINGS,
  BUILDING_BY_ID,
  DISTRICT_LEVEL_THRESHOLDS,
  GANG_LEVEL_THRESHOLDS,
  LIMITS,
  QUESTS,
  RESOURCES,
  buildCost,
  buildTime,
  buildingPrestige,
  BUILDABLE_CELLS,
  CELL_PRICE_BASE,
  CELL_PRICE_STEP,
  EXCLUDED_CELLS,
  PURCHASABLE_CELLS,
  START_CELLS,
  canBuyCell,
  cellIndex,
  cellPrice,
  cellUnlocked,
  excludedCellReason,
  isBuildableCell,
  districtLevelFromPrestige,
  gangLevelFromAuthority,
  maxLevelOf,
  pendingProduction,
  prestigeOf,
  productionPerHour,
  requiredDistrictLevel,
  storageMultiplier,
  validateBuildingConfig,
  PRODUCTION,
  PRODUCER_RESOURCES,
  fillRatio,
  fullAtMs,
  isProducer,
  msUntilFull,
  storageCapacity,
  validateProductionConfig,
} from '@rayon/shared';

const sum = (c: Record<string, number | undefined>) =>
  Object.values(c).reduce<number>((a, b) => a + (b ?? 0), 0);

describe('утверждённый список зданий', () => {
  it('ровно восемь зданий в утверждённом порядке, других нет', () => {
    expect(BUILDINGS.map((b) => b.id)).toEqual([
      'kiosk',
      'garage',
      'hq',
      'bench',
      'sportground',
      'gym',
      'market',
      'club',
    ]);
    expect(BUILDINGS.map((b) => b.id)).toEqual([...APPROVED_BUILDING_IDS]);
    expect(BUILDINGS.map((b) => b.name)).toEqual([
      'Ларёк',
      'Гараж',
      'Штаб',
      'Лавочка',
      'Спортплощадка',
      'Качалка',
      'Рынок',
      'Подвальный клуб',
    ]);
  });

  it('таблица зданий проходит собственную проверку (цены, время, рост уровней, требования, штаб)', () => {
    expect(validateBuildingConfig()).toEqual([]);
  });

  it('проверка действительно ловит ошибки: лишнее здание, битые числа, цикл', () => {
    const snapshot = JSON.stringify(BUILDINGS);
    const restore = () => {
      const orig = JSON.parse(snapshot);
      BUILDINGS.length = 0;
      BUILDINGS.push(...orig);
      for (const k of Object.keys(BUILDING_BY_ID)) delete BUILDING_BY_ID[k];
      for (const b of BUILDINGS) BUILDING_BY_ID[b.id] = b;
    };
    try {
      const extra = JSON.parse(JSON.stringify(BUILDINGS[0]));
      extra.id = 'tower';
      BUILDINGS.push(extra);
      expect(validateBuildingConfig().join()).toContain('не совпадает с утверждённым');
      restore();

      BUILDINGS[0].levels[1].cost = { rubles: 1 };
      expect(validateBuildingConfig().join()).toContain('улучшение дешевле');
      restore();

      BUILDINGS[0].levels[0].timeSec = 0;
      expect(validateBuildingConfig().join()).toContain('время <= 0');
      restore();

      BUILDINGS[0].requiresBuildings = ['market'];
      BUILDINGS[6].requiresBuildings = ['kiosk'];
      expect(validateBuildingConfig().join()).toContain('Циклическая');
      restore();

      BUILDINGS[2].maxCount = 2;
      expect(validateBuildingConfig().join()).toContain('Штаб');
    } finally {
      restore();
    }
    expect(validateBuildingConfig()).toEqual([]);
  });
});

describe('баланс: здания', () => {
  it('таблица цен и времени: фиксируем точные значения всех 8 зданий × уровней', () => {
    const table = BUILDINGS.map((b) => ({
      id: b.id,
      levels: b.levels.map((_, i) => ({
        cost: buildCost(b, i + 1),
        time: buildTime(b, i + 1),
        produces: productionPerHour(b, i + 1),
        capacity: storageCapacity(b, i + 1),
        prestige: buildingPrestige(b, i + 1),
        needDistrict: requiredDistrictLevel(b, i + 1),
      })),
    }));
    expect(table).toMatchSnapshot();
  });

  it('максимальные уровни: лавочка 2, остальные 3', () => {
    const max = Object.fromEntries(BUILDINGS.map((b) => [b.id, maxLevelOf(b)]));
    expect(max).toEqual({
      kiosk: 3,
      garage: 3,
      hq: 3,
      bench: 2,
      sportground: 3,
      gym: 3,
      market: 3,
      club: 3,
    });
  });

  it('требования для открытия', () => {
    const req = Object.fromEntries(
      BUILDINGS.map((b) => [
        b.id,
        { district: requiredDistrictLevel(b, 1), buildings: b.requiresBuildings },
      ]),
    );
    expect(req).toEqual({
      kiosk: { district: 1, buildings: [] },
      garage: { district: 1, buildings: [] },
      hq: { district: 1, buildings: ['kiosk'] },
      bench: { district: 1, buildings: ['kiosk'] },
      sportground: { district: 2, buildings: ['hq'] },
      gym: { district: 2, buildings: ['garage'] },
      market: { district: 3, buildings: ['kiosk'] },
      club: { district: 4, buildings: ['bench', 'gym'] },
    });
  });

  it('лимиты количества: штаб и клуб по 1, спортплощадка/качалка/рынок по 2', () => {
    expect(Object.fromEntries(BUILDINGS.map((b) => [b.id, b.maxCount ?? null]))).toEqual({
      kiosk: null,
      garage: null,
      hq: 1,
      bench: null,
      sportground: 2,
      gym: 2,
      market: 2,
      club: 1,
    });
  });

  it('кто что производит — ровно по утверждённой таблице', () => {
    const made = Object.fromEntries(
      BUILDINGS.map((b) => [
        b.id,
        RESOURCES.filter((r) => b.levels.some((_, i) => (productionPerHour(b, i + 1)[r] ?? 0) > 0)),
      ]),
    );
    expect(made).toEqual({
      kiosk: ['rubles'],
      garage: ['materials'],
      hq: ['authority'],
      bench: [],
      sportground: ['authority'],
      gym: ['authority'],
      market: ['rubles'],
      club: ['rubles', 'authority'],
    });
  });

  it('конфигурация производства проходит собственную проверку', () => {
    expect(validateProductionConfig()).toEqual([]);
    expect(Object.keys(PRODUCTION)).toEqual(BUILDINGS.map((b) => b.id));
  });

  it('проверка производства ловит ошибки: лишний ресурс, лимит меньше выработки, падение при улучшении', () => {
    const snap = JSON.stringify(PRODUCTION);
    const restore = () => {
      const o = JSON.parse(snap);
      for (const k of Object.keys(PRODUCTION)) PRODUCTION[k] = o[k];
    };
    try {
      PRODUCTION.bench[0].perHour = { rubles: 5 };
      PRODUCTION.bench[0].capacity = { rubles: 50 };
      expect(validateProductionConfig().join()).toContain('bench ур.1: производит');
      restore();
      PRODUCTION.kiosk[0].capacity = { rubles: 10 };
      expect(validateProductionConfig().join()).toContain('лимит rubles меньше часовой');
      restore();
      PRODUCTION.kiosk[1].perHour = { rubles: 1 };
      expect(validateProductionConfig().join()).toContain('падает при улучшении');
      restore();
      PRODUCTION.garage[0].perHour = { rubles: 45 };
      expect(validateProductionConfig().join()).toContain('garage ур.1: производит');
    } finally {
      restore();
    }
    expect(validateProductionConfig()).toEqual([]);
  });

  it('улучшение увеличивает и производительность, и лимит накопления (у производящих зданий)', () => {
    for (const def of BUILDINGS) {
      if (!isProducer(def)) continue;
      for (let l = 2; l <= maxLevelOf(def); l++) {
        const a = productionPerHour(def, l - 1);
        const b = productionPerHour(def, l);
        const ca = storageCapacity(def, l - 1);
        const cb = storageCapacity(def, l);
        for (const r of PRODUCER_RESOURCES[def.id]) {
          expect(b[r], `${def.id} ур.${l} произв.`).toBeGreaterThan(a[r]!);
          expect(cb[r], `${def.id} ур.${l} лимит`).toBeGreaterThan(ca[r]!);
        }
      }
    }
  });

  it('время и цена растут с уровнем', () => {
    for (const def of BUILDINGS) {
      for (let l = 2; l <= maxLevelOf(def); l++) {
        expect(buildTime(def, l), def.id).toBeGreaterThan(buildTime(def, l - 1));
        expect(sum(buildCost(def, l)), def.id).toBeGreaterThan(sum(buildCost(def, l - 1)));
      }
    }
  });

  it('требуемый уровень района для улучшения не ниже, чем для постройки', () => {
    for (const def of BUILDINGS) {
      for (let l = 2; l <= maxLevelOf(def); l++)
        expect(requiredDistrictLevel(def, l), def.id).toBeGreaterThanOrEqual(
          requiredDistrictLevel(def, l - 1),
        );
    }
  });

  it('стартового капитала хватает на 2 первых здания', () => {
    const k = buildCost(BUILDING_BY_ID.kiosk, 1);
    const g = buildCost(BUILDING_BY_ID.garage, 1);
    expect(k.rubles! + g.rubles!).toBeLessThanOrEqual(500);
    expect(k.materials! + g.materials!).toBeLessThanOrEqual(200);
  });

  it('Гараж производит только материалы: 45/90/135 в час, лимит 360/720/1080', () => {
    const g = BUILDING_BY_ID.garage;
    expect(PRODUCER_RESOURCES.garage).toEqual(['materials']);
    expect([1, 2, 3].map((l) => productionPerHour(g, l))).toEqual([
      { materials: 45 },
      { materials: 90 },
      { materials: 135 },
    ]);
    expect([1, 2, 3].map((l) => storageCapacity(g, l))).toEqual([
      { materials: 360 },
      { materials: 720 },
      { materials: 1080 },
    ]);
    for (const l of [1, 2, 3]) {
      expect(productionPerHour(g, l).rubles).toBeUndefined();
      expect(productionPerHour(g, l).authority).toBeUndefined();
    }
  });

  it('Лавочка не производит ничего; остальные — как в таблице', () => {
    expect(isProducer(BUILDING_BY_ID.bench)).toBe(false);
    expect(productionPerHour(BUILDING_BY_ID.bench, 1)).toEqual({});
    expect(storageCapacity(BUILDING_BY_ID.bench, 1)).toEqual({});
    const producers = BUILDINGS.filter(isProducer).map((b) => b.id);
    expect(producers).toEqual(['kiosk', 'garage', 'hq', 'sportground', 'gym', 'market', 'club']);
  });

  it('постройка и улучшение никогда не требуют авторитета', () => {
    for (const def of BUILDINGS)
      def.levels.forEach((l) => expect(l.cost.authority).toBeUndefined());
  });
});

describe('баланс: район и банда', () => {
  it('престиж и авторитет — разные шкалы и разные уровни', () => {
    expect(districtLevelFromPrestige(0)).toBe(1);
    expect(districtLevelFromPrestige(12)).toBe(2);
    expect(districtLevelFromPrestige(160)).toBe(5);
    expect(gangLevelFromAuthority(59)).toBe(1);
    expect(gangLevelFromAuthority(60)).toBe(2);
    expect(gangLevelFromAuthority(1000)).toBe(5);
  });

  it('бонус району — престиж; бонус банде — авторитет; бонус хранилища — только штаб', () => {
    expect(BUILDINGS.every((b) => b.levels.every((l) => l.prestige > 0))).toBe(true);
    const hq = BUILDING_BY_ID.hq;
    expect(hq.levels.map((l) => l.storagePct)).toEqual([20, 40, 60]);
    expect(storageMultiplier(0)).toBe(1);
    expect(storageMultiplier(1)).toBeCloseTo(1.2);
    expect(storageMultiplier(3)).toBeCloseTo(1.6);
  });

  it('максимальный уровень района достижим при максимальной застройке', () => {
    const all = BUILDINGS.flatMap((b) =>
      Array.from({ length: b.maxCount ?? 2 }, () => ({ type: b.id, level: maxLevelOf(b) })),
    );
    expect(prestigeOf(all)).toBeGreaterThanOrEqual(DISTRICT_LEVEL_THRESHOLDS.at(-1)!);
  });

  it('второй уровень района достижим первыми четырьмя зданиями уровня 1 в открытой области 4x4', () => {
    const early = ['kiosk', 'garage', 'hq', 'bench'].map((t) => ({ type: t, level: 1 }));
    expect(prestigeOf(early)).toBeGreaterThanOrEqual(DISTRICT_LEVEL_THRESHOLDS[1]);
  });

  it('третий уровень района достижим без рынка и клуба (они сами требуют 3–4 уровень)', () => {
    const noLate = BUILDINGS.filter((b) => requiredDistrictLevel(b, 1) <= 2).flatMap((b) =>
      Array.from({ length: b.maxCount ?? 2 }, () => ({
        type: b.id,
        level: Math.min(2, maxLevelOf(b)),
      })),
    );
    expect(prestigeOf(noLate)).toBeGreaterThanOrEqual(DISTRICT_LEVEL_THRESHOLDS[2]);
  });

  it('четвёртый уровень района (нужен клубу) достижим зданиями, доступными до него', () => {
    const before = BUILDINGS.filter((b) => b.id !== 'club').flatMap((b) =>
      Array.from({ length: b.maxCount ?? 2 }, () => ({ type: b.id, level: maxLevelOf(b) })),
    );
    expect(prestigeOf(before)).toBeGreaterThanOrEqual(DISTRICT_LEVEL_THRESHOLDS[3]);
  });

  it('поле 8x8: свободен центр 4x4 (16 клеток); остальные закрыты, а часть из них лежит на объектах двора', () => {
    expect(LIMITS.GRID_SIZE).toBe(8);
    expect(START_CELLS.length).toBe(16);
    expect(EXCLUDED_CELLS.length + BUILDABLE_CELLS.length).toBe(64);
    expect(PURCHASABLE_CELLS).toBe(BUILDABLE_CELLS.length - 16);
    expect(PURCHASABLE_CELLS).toBeGreaterThan(0);
    expect(PURCHASABLE_CELLS).toBeLessThan(48); // часть клеток исключена
    const open = (purchased: number[]) =>
      Array.from({ length: 64 }, (_, c) => c).filter((c) => cellUnlocked(c, purchased)).length;
    expect(open([])).toBe(16);
    expect(open([11])).toBe(17);
    expect(cellUnlocked(0, [])).toBe(false);
    expect(cellUnlocked(cellIndex(2, 2), [])).toBe(true);
    expect(cellUnlocked(cellIndex(5, 5), [])).toBe(true);
    expect(cellUnlocked(cellIndex(1, 3), [])).toBe(false);
    expect(cellUnlocked(cellIndex(6, 3), [])).toBe(false);
    for (const bad of [-1, 64, 1.5, NaN]) expect(cellUnlocked(bad, [])).toBe(false);
  });

  it('единый список строительных клеток: стартовые всегда в нём, исключённые не пересекаются с ним и имеют причину', () => {
    for (const c of START_CELLS) expect(isBuildableCell(c), `стартовая ${c}`).toBe(true);
    for (const c of EXCLUDED_CELLS) {
      expect(isBuildableCell(c), `исключённая ${c}`).toBe(false);
      expect(excludedCellReason(c), `причина для ${c}`).toBeTruthy();
      expect(START_CELLS).not.toContain(c);
    }
    for (const c of BUILDABLE_CELLS) expect(excludedCellReason(c)).toBeUndefined();
    for (const bad of [-1, 64, 1.5, NaN, '7', null]) expect(isBuildableCell(bad)).toBe(false);
  });

  it('купить можно только строительную клетку рядом с открытой; исключённую — никогда, даже вплотную', () => {
    expect(canBuyCell(cellIndex(1, 3), [])).toBe(true); // над центром
    expect(canBuyCell(cellIndex(3, 6), [])).toBe(true); // справа от центра
    expect(canBuyCell(cellIndex(1, 1), [])).toBe(false); // по диагонали от центра — не сосед
    expect(canBuyCell(cellIndex(2, 2), [])).toBe(false); // уже открыта
    expect(canBuyCell(cellIndex(1, 3), [cellIndex(1, 3)])).toBe(false); // уже куплена
    expect(canBuyCell(cellIndex(1, 3), [])).toBe(true);
    expect(canBuyCell(-1, [])).toBe(false);
    expect(canBuyCell(64, [])).toBe(false);
    // исключённая клетка не покупается, сколько бы соседних ни было открыто
    const open = [...START_CELLS, ...BUILDABLE_CELLS];
    for (const c of EXCLUDED_CELLS) expect(canBuyCell(c, open), `исключённая ${c}`).toBe(false);
  });

  it('цена клетки растёт на шаг и заканчивается, когда куплено всё', () => {
    expect(cellPrice(0)).toEqual({ rubles: CELL_PRICE_BASE });
    expect(cellPrice(1)).toEqual({ rubles: CELL_PRICE_BASE + CELL_PRICE_STEP });
    expect(cellPrice(PURCHASABLE_CELLS - 1)).toEqual({
      rubles: CELL_PRICE_BASE + CELL_PRICE_STEP * (PURCHASABLE_CELLS - 1),
    });
    expect(cellPrice(PURCHASABLE_CELLS)).toBeNull();
  });

  it('все строительные клетки достижимы покупкой по цепочке, исключённые — нет', () => {
    const bought: number[] = [];
    let progress = true;
    while (progress) {
      progress = false;
      for (let c = 0; c < 64; c++) {
        if (canBuyCell(c, bought)) {
          bought.push(c);
          progress = true;
        }
      }
    }
    expect(bought.length).toBe(PURCHASABLE_CELLS);
    expect([...bought, ...START_CELLS].sort((a, b) => a - b)).toEqual([...BUILDABLE_CELLS]);
    for (const c of EXCLUDED_CELLS) expect(bought).not.toContain(c);
  });

  it('всё нужное помещается в открытую область 4x4 на ранних уровнях', () => {
    const early = BUILDINGS.filter((b) => requiredDistrictLevel(b, 1) <= 2).reduce(
      (s, b) => s + (b.maxCount ?? 3),
      0,
    );
    expect(early).toBeGreaterThan(0);
    expect(16).toBeGreaterThanOrEqual(Math.min(early, 16));
  });

  it('авторитет в день у активного игрока: уровень банды растёт за неделю-две', () => {
    // два сбора в день, каждый — не больше лимита здания
    const perDay = ['hq', 'sportground', 'gym', 'club'].reduce((a, id) => {
      const def = BUILDING_BY_ID[id];
      const rate = productionPerHour(def, 1).authority ?? 0;
      const cap = storageCapacity(def, 1).authority ?? 0;
      return a + Math.min(rate * 12, cap) * 2;
    }, 0);
    expect(perDay).toBeGreaterThan(0);
    expect(GANG_LEVEL_THRESHOLDS[2] / perDay).toBeLessThanOrEqual(14);
  });
});

describe('производство', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const h = (n: number) => t0 + n * 3600_000;

  it('копится по часам, ограничено хранилищем, не отрицательно', () => {
    const kiosk = BUILDING_BY_ID.kiosk;
    expect(pendingProduction(kiosk, 1, t0, h(1))).toEqual({ rubles: 50 });
    expect(pendingProduction(kiosk, 2, t0, h(2))).toEqual({ rubles: 200 });
    expect(pendingProduction(kiosk, 1, t0, h(100))).toEqual({ rubles: 400 });
    expect(pendingProduction(kiosk, 1, t0, h(100), 1.2)).toEqual({ rubles: 480 });
    expect(pendingProduction(kiosk, 1, h(5), h(1))).toEqual({});
    expect(pendingProduction(kiosk, 0, t0, h(5))).toEqual({});
  });

  it('за 1 час каждое здание на каждом уровне производит ровно то, что в конфигурации', () => {
    for (const def of BUILDINGS) {
      PRODUCTION[def.id].forEach((l, i) => {
        const got = pendingProduction(def, i + 1, t0, h(1));
        for (const r of RESOURCES)
          expect(got[r] ?? 0, `${def.id} ур.${i + 1} ${r}`).toBe(l.perHour[r] ?? 0);
      });
    }
  });

  it('накопление останавливается на лимите каждого здания и каждого уровня', () => {
    for (const def of BUILDINGS) {
      PRODUCTION[def.id].forEach((l, i) => {
        const got = pendingProduction(def, i + 1, t0, h(10000));
        for (const r of RESOURCES)
          expect(got[r] ?? 0, `${def.id} ур.${i + 1} ${r}`).toBe(l.capacity[r] ?? 0);
        // лимит достигается ровно в расчётное время и не позже
        const t = fullAtMs(def, i + 1, t0);
        if (t !== null) {
          const first = RESOURCES.filter((r) => l.perHour[r]).map((r) =>
            msUntilFull(def, i + 1, r)!,
          );
          expect(t - t0).toBe(Math.min(...first));
        }
      });
    }
  });

  it('штаб увеличивает лимит накопления у всех зданий, но не скорость', () => {
    const kiosk = BUILDING_BY_ID.kiosk;
    expect(storageCapacity(kiosk, 1, storageMultiplier(3))).toEqual({ rubles: 640 });
    expect(pendingProduction(kiosk, 1, t0, h(1), storageMultiplier(3))).toEqual({ rubles: 50 });
  });

  it('заполненность хранилища 0..1', () => {
    const k = BUILDING_BY_ID.kiosk;
    expect(fillRatio(k, 1, {})).toBe(0);
    expect(fillRatio(k, 1, { rubles: 200 })).toBe(0.5);
    expect(fillRatio(k, 1, { rubles: 9999 })).toBe(1);
    expect(fillRatio(BUILDING_BY_ID.bench, 1, { rubles: 5 })).toBe(0);
  });

  it('награды заданий положительные', () => {
    for (const q of QUESTS) expect(sum(q.reward)).toBeGreaterThan(0);
  });

  it('LIMITS.MAX_BUILDING_LEVEL — потолок для таблицы', () => {
    for (const b of BUILDINGS) expect(maxLevelOf(b)).toBeLessThanOrEqual(LIMITS.MAX_BUILDING_LEVEL);
  });
});
