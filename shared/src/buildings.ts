import { LIMITS, RESOURCES, type Cost } from './config';

/**
 * ВОСЕМЬ ЗДАНИЙ «РАЙОНА: СВОИ» — утверждённый список. Других зданий в игре нет.
 *
 * Как читать таблицу уровней (`levels[0]` — постройка, дальше — улучшения):
 *  - cost          цена постройки / улучшения до этого уровня
 *  - timeSec       время постройки / улучшения до этого уровня
 *  - prestige      бонус РАЙОНУ: престиж, который здание даёт на этом уровне (суммарно, не «за шаг»)
 *  - storagePct    бонус РАЙОНУ: на сколько % увеличивается лимит накопления во всех зданиях (только штаб)
 *  - districtLevel минимальный уровень района для постройки/улучшения до этого уровня
 *
 * Максимальный уровень здания = число строк в `levels`.
 * Производство и лимиты накопления вынесены в отдельный конфиг: ./production.ts
 */
export interface LevelDef {
  cost: Cost;
  timeSec: number;
  prestige: number;
  storagePct?: number;
  districtLevel: number;
}

export interface BuildingDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  /** Здания, которые должны быть построены (хотя бы 1 уровня) до постройки этого */
  requiresBuildings: string[];
  /** Сколько таких зданий можно иметь в районе (по умолчанию без ограничений) */
  maxCount?: number;
  levels: LevelDef[];
}

export const BUILDINGS: BuildingDef[] = [
  {
    id: 'kiosk',
    name: 'Ларёк',
    icon: '🏪',
    description: 'Торгует всякой мелочью. Приносит рубли.',
    requiresBuildings: [],
    levels: [
      {
        cost: { rubles: 100, materials: 50 },
        timeSec: 30,
        prestige: 3,
        districtLevel: 1,
      },
      {
        cost: { rubles: 120, materials: 60 },
        timeSec: 60,
        prestige: 6,
        districtLevel: 2,
      },
      {
        cost: { rubles: 180, materials: 90 },
        timeSec: 90,
        prestige: 9,
        districtLevel: 3,
      },
    ],
  },
  {
    id: 'garage',
    name: 'Гараж',
    icon: '🔧',
    description: 'Здесь чинят и разбирают машины. Приносит материалы для стройки.',
    requiresBuildings: [],
    levels: [
      {
        cost: { rubles: 150, materials: 80 },
        timeSec: 60,
        prestige: 3,
        districtLevel: 1,
      },
      {
        cost: { rubles: 180, materials: 96 },
        timeSec: 120,
        prestige: 6,
        districtLevel: 2,
      },
      {
        cost: { rubles: 270, materials: 144 },
        timeSec: 180,
        prestige: 9,
        districtLevel: 3,
      },
    ],
  },
  {
    id: 'hq',
    name: 'Штаб',
    icon: '🏴',
    description:
      'Сердце банды: копит авторитет и увеличивает запас во всех зданиях района (+20% за уровень). Только один.',
    requiresBuildings: ['kiosk'],
    maxCount: 1,
    levels: [
      {
        cost: { rubles: 250, materials: 150 },
        timeSec: 120,
        prestige: 8,
        storagePct: 20,
        districtLevel: 1,
      },
      {
        cost: { rubles: 300, materials: 180 },
        timeSec: 240,
        prestige: 16,
        storagePct: 40,
        districtLevel: 2,
      },
      {
        cost: { rubles: 450, materials: 270 },
        timeSec: 360,
        prestige: 24,
        storagePct: 60,
        districtLevel: 3,
      },
    ],
  },
  {
    id: 'bench',
    name: 'Лавочка',
    icon: '🪑',
    description:
      'Место сходки. Ничего не производит, зато даёт престиж району. Простое здание: всего 2 уровня.',
    requiresBuildings: ['kiosk'],
    levels: [
      {
        cost: { rubles: 80, materials: 100 },
        timeSec: 90,
        prestige: 4,
        districtLevel: 1,
      },
      {
        cost: { rubles: 96, materials: 120 },
        timeSec: 180,
        prestige: 8,
        districtLevel: 2,
      },
    ],
  },
  {
    id: 'sportground',
    name: 'Спортплощадка',
    icon: '🏀',
    description: 'Брусья, турники, баскетбол. Много авторитета среди молодёжи. Не больше двух.',
    requiresBuildings: ['hq'],
    maxCount: 2,
    levels: [
      {
        cost: { rubles: 200, materials: 250 },
        timeSec: 150,
        prestige: 7,
        districtLevel: 2,
      },
      {
        cost: { rubles: 240, materials: 300 },
        timeSec: 300,
        prestige: 14,
        districtLevel: 2,
      },
      {
        cost: { rubles: 360, materials: 450 },
        timeSec: 450,
        prestige: 21,
        districtLevel: 3,
      },
    ],
  },
  {
    id: 'gym',
    name: 'Качалка',
    icon: '🏋️',
    description: 'Подвальный зал. Растит авторитет банды. Не больше двух.',
    requiresBuildings: ['garage'],
    maxCount: 2,
    levels: [
      {
        cost: { rubles: 300, materials: 200 },
        timeSec: 180,
        prestige: 8,
        districtLevel: 2,
      },
      {
        cost: { rubles: 360, materials: 240 },
        timeSec: 360,
        prestige: 16,
        districtLevel: 2,
      },
      {
        cost: { rubles: 540, materials: 360 },
        timeSec: 540,
        prestige: 24,
        districtLevel: 3,
      },
    ],
  },
  {
    id: 'market',
    name: 'Рынок',
    icon: '🛒',
    description: 'Большая точка. Много рублей. Не больше двух.',
    requiresBuildings: ['kiosk'],
    maxCount: 2,
    levels: [
      {
        cost: { rubles: 600, materials: 300 },
        timeSec: 300,
        prestige: 10,
        districtLevel: 3,
      },
      {
        cost: { rubles: 720, materials: 360 },
        timeSec: 600,
        prestige: 20,
        districtLevel: 3,
      },
      {
        cost: { rubles: 1080, materials: 540 },
        timeSec: 900,
        prestige: 30,
        districtLevel: 3,
      },
    ],
  },
  {
    id: 'club',
    name: 'Подвальный клуб',
    icon: '🎤',
    description: 'Музыка, люди, слава. Много авторитета и рублей. Только один.',
    requiresBuildings: ['bench', 'gym'],
    maxCount: 1,
    levels: [
      {
        cost: { rubles: 900, materials: 500 },
        timeSec: 420,
        prestige: 15,
        districtLevel: 4,
      },
      {
        cost: { rubles: 1080, materials: 600 },
        timeSec: 840,
        prestige: 30,
        districtLevel: 4,
      },
      {
        cost: { rubles: 1620, materials: 900 },
        timeSec: 1260,
        prestige: 45,
        districtLevel: 4,
      },
    ],
  },
];

/** Утверждённый порядок и состав списка — менять только осознанно */
export const APPROVED_BUILDING_IDS = [
  'kiosk',
  'garage',
  'hq',
  'bench',
  'sportground',
  'gym',
  'market',
  'club',
] as const;

export const BUILDING_BY_ID: Record<string, BuildingDef> = Object.fromEntries(
  BUILDINGS.map((b) => [b.id, b]),
);

// ---------- доступ к параметрам уровня ----------
export const maxLevelOf = (def: BuildingDef) => def.levels.length;

/** Параметры уровня `level` (1..maxLevel); за пределами — undefined */
export function levelDef(def: BuildingDef, level: number): LevelDef | undefined {
  return def.levels[level - 1];
}

export function buildCost(def: BuildingDef, targetLevel: number): Cost {
  return { ...(levelDef(def, targetLevel)?.cost ?? {}) };
}

export function buildTime(def: BuildingDef, targetLevel: number): number {
  return levelDef(def, targetLevel)?.timeSec ?? 0;
}

/** Какой уровень района нужен, чтобы построить/улучшить до targetLevel */
export function requiredDistrictLevel(def: BuildingDef, targetLevel: number): number {
  return levelDef(def, targetLevel)?.districtLevel ?? 1;
}

/** Престиж района от здания данного уровня (0 — если не построено) */
export function buildingPrestige(def: BuildingDef, level: number): number {
  return level >= 1 ? (levelDef(def, level)?.prestige ?? 0) : 0;
}

export function prestigeOf(buildings: { type: string; level: number }[]): number {
  let p = 0;
  for (const b of buildings) {
    const def = BUILDING_BY_ID[b.type];
    if (def) p += buildingPrestige(def, b.level);
  }
  return p;
}

/** Множитель ёмкости хранилищ от уровня штаба */
export function storageMultiplier(hqLevel: number): number {
  const pct = hqLevel >= 1 ? (levelDef(BUILDING_BY_ID.hq, hqLevel)?.storagePct ?? 0) : 0;
  return 1 + pct / 100;
}

/**
 * Проверка самой конфигурации зданий. Пустой список = всё в порядке.
 * Вызывается при старте сервера и в тестах: неверная таблица не должна дойти до игроков.
 */
export function validateBuildingConfig(): string[] {
  const errs: string[] = [];
  const ids = BUILDINGS.map((b) => b.id);
  if (JSON.stringify(ids) !== JSON.stringify(APPROVED_BUILDING_IDS)) {
    errs.push(`Список зданий не совпадает с утверждённым: ${ids.join(', ')}`);
  }
  if (new Set(ids).size !== ids.length) errs.push('Повторяющиеся id зданий');
  for (const b of BUILDINGS) {
    const tag = b.id;
    if (!b.levels.length) errs.push(`${tag}: нет уровней`);
    if (b.levels.length > LIMITS.MAX_BUILDING_LEVEL)
      errs.push(`${tag}: уровней больше ${LIMITS.MAX_BUILDING_LEVEL}`);
    if (b.maxCount !== undefined && b.maxCount < 1) errs.push(`${tag}: maxCount < 1`);
    for (const r of b.requiresBuildings) {
      if (!BUILDING_BY_ID[r]) errs.push(`${tag}: требует несуществующее здание ${r}`);
      if (r === b.id) errs.push(`${tag}: требует само себя`);
    }
    b.levels.forEach((l, i) => {
      const t = `${tag} ур.${i + 1}`;
      const prev = b.levels[i - 1];
      const money = RESOURCES.reduce((s, r) => s + (l.cost[r] ?? 0), 0);
      if (money <= 0) errs.push(`${t}: нулевая цена`);
      if (RESOURCES.some((r) => (l.cost[r] ?? 0) < 0)) errs.push(`${t}: отрицательная цена`);
      if (l.cost.authority) errs.push(`${t}: авторитет нельзя тратить на постройку`);
      if (l.timeSec <= 0) errs.push(`${t}: время <= 0`);
      if (l.prestige <= 0) errs.push(`${t}: нет бонуса престижа`);
      if (l.districtLevel < 1) errs.push(`${t}: districtLevel < 1`);
      if (prev) {
        const prevMoney = RESOURCES.reduce((s, r) => s + (prev.cost[r] ?? 0), 0);
        if (money < prevMoney) errs.push(`${t}: улучшение дешевле предыдущего уровня`);
        if (l.timeSec < prev.timeSec) errs.push(`${t}: улучшение быстрее предыдущего уровня`);
        if (l.prestige <= prev.prestige) errs.push(`${t}: престиж не растёт`);
        if (l.districtLevel < prev.districtLevel)
          errs.push(`${t}: уровень района для улучшения ниже, чем для постройки`);
      }
    });
  }
  // нет циклов в требованиях и есть с чего начать
  const done = new Set<string>();
  let progress = true;
  while (progress) {
    progress = false;
    for (const b of BUILDINGS) {
      if (!done.has(b.id) && b.requiresBuildings.every((r) => done.has(r))) {
        done.add(b.id);
        progress = true;
      }
    }
  }
  if (done.size !== BUILDINGS.length) errs.push('Циклическая зависимость требований');
  if (!BUILDINGS.some((b) => !b.requiresBuildings.length && b.levels[0].districtLevel === 1))
    errs.push('Нет здания, доступного с самого начала');
  const hq = BUILDING_BY_ID.hq;
  if (!hq || hq.maxCount !== 1) errs.push('Штаб должен быть единственным');
  if (hq && hq.levels.some((l) => !l.storagePct))
    errs.push('У штаба на каждом уровне должен быть бонус хранилища');
  if (BUILDINGS.some((b) => b.id !== 'hq' && b.levels.some((l) => l.storagePct)))
    errs.push('Бонус хранилища — только у штаба');
  return errs;
}
