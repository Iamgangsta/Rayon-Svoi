// Единый игровой конфиг: используется и сервером, и клиентом.

export type ResourceId = 'rubles' | 'materials' | 'authority';
export const RESOURCES: ResourceId[] = ['rubles', 'materials', 'authority'];
export const RESOURCE_NAMES: Record<ResourceId, string> = {
  rubles: 'Рубли',
  materials: 'Материалы',
  authority: 'Авторитет',
};

export type Cost = Partial<Record<ResourceId, number>>;

export const START_RESOURCES: Record<ResourceId, number> = {
  rubles: 500,
  materials: 200,
  authority: 0,
};

export const LIMITS = {
  GRID_SIZE: 8, // поле 8x8 = 64 клетки; свободны центральные 4x4, остальные покупаются
  RESOURCE_CAP: 1_000_000,
  DISTRICT_NAME_MIN: 3,
  DISTRICT_NAME_MAX: 20,
  GANG_NAME_MIN: 3,
  GANG_NAME_MAX: 20,
  MOTTO_MAX: 60,
  CHAT_MSG_MAX: 200,
  CHAT_RATE_WINDOW_SEC: 10,
  CHAT_RATE_MAX: 5,
  MAX_BUILDING_LEVEL: 3,
  LEADERBOARD_SIZE: 50,
  XP_PER_LEVEL: 100,
};

export const EMBLEMS = ['🦅', '🐺', '🦁', '🐻', '🔥', '💀', '⚡', '👑'];
export const COLORS = [
  '#e74c3c',
  '#e67e22',
  '#f1c40f',
  '#2ecc71',
  '#1abc9c',
  '#3498db',
  '#9b59b6',
  '#ecf0f1',
];

export const BANNED_WORDS = [
  'admin',
  'админ',
  'модератор',
  'moderator',
  'fuck',
  'shit',
  'хуй',
  'пизд',
  'бляд',
  'ебан',
  'сука',
];

// ---------- Район: ПРЕСТИЖ (считается только из зданий) ----------
export const DISTRICT_LEVEL_THRESHOLDS = [0, 12, 40, 90, 160]; // уровни 1..5
export function districtLevelFromPrestige(prestige: number): number {
  let lvl = 1;
  DISTRICT_LEVEL_THRESHOLDS.forEach((t, i) => {
    if (prestige >= t) lvl = i + 1;
  });
  return lvl;
}

// ---------- Двор: клетки и их покупка ----------
// Поле GRID_SIZE x GRID_SIZE. Центральный квадрат START_SIDE x START_SIDE открыт всегда.
// Все клетки строительные: чистый фон двора не содержит декоративных препятствий.
// Открытые клетки хранятся на сервере; уровень района клетки больше не открывает.
export const START_SIDE = 4;
export const CELL_PRICE_BASE = 150; // цена первой купленной клетки, ₽
export const CELL_PRICE_STEP = 50; // каждая следующая дороже на столько, ₽

export const cellRow = (cell: number): number => Math.floor(cell / LIMITS.GRID_SIZE);
export const cellCol = (cell: number): number => cell % LIMITS.GRID_SIZE;
export const cellIndex = (row: number, col: number): number => row * LIMITS.GRID_SIZE + col;
export const isValidCell = (cell: unknown): cell is number =>
  typeof cell === 'number' && Number.isInteger(cell) && cell >= 0 && cell < LIMITS.GRID_SIZE ** 2;

/** Бесплатная стартовая клетка (центр поля) */
export function isStartCell(cell: number): boolean {
  if (!isValidCell(cell)) return false;
  const from = (LIMITS.GRID_SIZE - START_SIDE) / 2;
  const to = from + START_SIDE - 1;
  const i = cellRow(cell);
  const j = cellCol(cell);
  return i >= from && i <= to && j >= from && j <= to;
}
export const START_CELLS: number[] = Array.from({ length: LIMITS.GRID_SIZE ** 2 }, (_, c) => c).filter(
  isStartCell,
);
export const TOTAL_CELLS = LIMITS.GRID_SIZE ** 2;

/** Все клетки поля пригодны для строительства; исключённых клеток нет. */
export const EXCLUDED_CELLS: readonly number[] = [];
export const BUILDABLE_CELLS: readonly number[] = Array.from({ length: TOTAL_CELLS }, (_, c) => c);
const BUILDABLE_SET: ReadonlySet<number> = new Set(BUILDABLE_CELLS);
export const PURCHASABLE_CELLS = BUILDABLE_CELLS.length - START_CELLS.length;

/** Можно ли строить и покупать на клетке */
export function isBuildableCell(cell: unknown): cell is number {
  return isValidCell(cell) && BUILDABLE_SET.has(cell);
}
/** Причина исключения; для всех клеток — undefined */
export function excludedCellReason(_cell: number): string | undefined {
  return undefined;
}

export function unlockedCellSet(purchased: readonly number[]): Set<number> {
  return new Set<number>([...START_CELLS, ...purchased.filter(isValidCell)]);
}
export function cellUnlocked(cell: number, purchased: readonly number[]): boolean {
  return isValidCell(cell) && (isStartCell(cell) || purchased.includes(cell));
}
/** Соседи по стороне (вверх, вниз, влево, вправо) внутри поля */
export function cellNeighbors(cell: number): number[] {
  const n = LIMITS.GRID_SIZE;
  const i = cellRow(cell);
  const j = cellCol(cell);
  const out: number[] = [];
  if (i > 0) out.push(cellIndex(i - 1, j));
  if (i < n - 1) out.push(cellIndex(i + 1, j));
  if (j > 0) out.push(cellIndex(i, j - 1));
  if (j < n - 1) out.push(cellIndex(i, j + 1));
  return out;
}
/** Можно ли купить клетку: она строительная, закрыта и граничит с открытой */
export function canBuyCell(cell: number, purchased: readonly number[]): boolean {
  if (!isBuildableCell(cell)) return false;
  const open = unlockedCellSet(purchased);
  if (open.has(cell)) return false;
  return cellNeighbors(cell).some((c) => open.has(c));
}
/** Можно ли строить на клетке: она строительная и уже открыта */
export function cellBuildable(cell: number, purchased: readonly number[]): boolean {
  return isBuildableCell(cell) && cellUnlocked(cell, purchased);
}
/** Здание занимает квадрат 2×2 клетки. cell — верхняя/задняя левая клетка footprint. */
export function buildingFootprintCells(cell: number): number[] | null {
  if (!isValidCell(cell)) return null;
  const row = cellRow(cell);
  const col = cellCol(cell);
  if (row + 1 >= LIMITS.GRID_SIZE || col + 1 >= LIMITS.GRID_SIZE) return null;
  return [cellIndex(row, col), cellIndex(row, col + 1), cellIndex(row + 1, col), cellIndex(row + 1, col + 1)];
}

/** 1 клетка свободного зазора вокруг 2×2 footprint; зона не выходит за край поля. */
export function buildingClearanceCells(cell: number): number[] | null {
  const footprint = buildingFootprintCells(cell);
  if (!footprint) return null;
  const row = cellRow(cell);
  const col = cellCol(cell);
  const out: number[] = [];
  for (let r = Math.max(0, row - 1); r <= Math.min(LIMITS.GRID_SIZE - 1, row + 2); r++)
    for (let c = Math.max(0, col - 1); c <= Math.min(LIMITS.GRID_SIZE - 1, col + 2); c++)
      out.push(cellIndex(r, c));
  return out;
}

/** Проверка размещения: все 4 клетки открыты/строительные, а зоны зданий с 1-клеточным зазором не пересекаются. */
export function canPlaceBuildingAt(cell: number, purchased: readonly number[], existingAnchors: readonly number[]): boolean {
  const footprint = buildingFootprintCells(cell);
  const clearance = buildingClearanceCells(cell);
  if (!footprint || !clearance) return false;
  if (footprint.some((c) => !cellBuildable(c, purchased))) return false;
  const candidateZone = new Set(clearance);
  for (const anchor of existingAnchors) {
    const existingFootprint = buildingFootprintCells(anchor);
    const existingClearance = buildingClearanceCells(anchor);
    if (!existingFootprint || !existingClearance) return false;
    // Проверяем зазор в обе стороны: чужой footprint не должен входить в зону одного свободного ряда.
    if (existingFootprint.some((c) => candidateZone.has(c))) return false;
    if (footprint.some((c) => new Set(existingClearance).has(c))) return false;
  }
  return true;
}

/** Цена следующей клетки; paidCount — сколько клеток игрок уже купил */
export function cellPrice(paidCount: number): Cost | null {
  if (paidCount >= PURCHASABLE_CELLS) return null;
  return { rubles: CELL_PRICE_BASE + CELL_PRICE_STEP * Math.max(0, paidCount) };
}

// ---------- Банда: АВТОРИТЕТ (копится производством зданий и заданиями) ----------
export const GANG_LEVEL_THRESHOLDS = [0, 60, 200, 500, 1000];
export function gangLevelFromAuthority(authorityEarned: number): number {
  let lvl = 1;
  GANG_LEVEL_THRESHOLDS.forEach((t, i) => {
    if (authorityEarned >= t) lvl = i + 1;
  });
  return lvl;
}

// ---------- Задания ----------
export type QuestKind = 'tutorial' | 'daily';
export type QuestMetric =
  | 'district_created'
  | 'gang_created'
  | 'buildings_built'
  | 'collects'
  | 'upgrades'
  | 'chat_messages'
  | 'login'
  | 'tutorial'; // обучающая цепочка: прогресс ставит только сервер по фактам (здание есть, материалы собраны)

export interface QuestDef {
  id: string;
  kind: QuestKind;
  title: string;
  metric: QuestMetric;
  target: number;
  reward: Cost;
  xp: number;
}

export const QUESTS: QuestDef[] = [
  {
    id: 't_district',
    kind: 'tutorial',
    title: 'Создай свой район',
    metric: 'district_created',
    target: 1,
    reward: { rubles: 100 },
    xp: 20,
  },
  {
    id: 't_gang',
    kind: 'tutorial',
    title: 'Собери банду',
    metric: 'gang_created',
    target: 1,
    reward: { materials: 50 },
    xp: 20,
  },
  // --- Обучающая цепочка из 5 этапов (см. TUTORIAL_STAGES). Идентификаторы t_build и t_collect сохранены
  // от прежней версии, чтобы у старых игроков не потерялся прогресс и награды не выдались повторно. ---
  {
    id: 't_build',
    kind: 'tutorial',
    title: 'Построй свой первый Ларёк',
    metric: 'tutorial',
    target: 1,
    reward: { rubles: 150, materials: 50 },
    xp: 30,
  },
  {
    id: 't_garage',
    kind: 'tutorial',
    title: 'Построй Гараж',
    metric: 'tutorial',
    target: 1,
    reward: { rubles: 100, materials: 50 },
    xp: 30,
  },
  {
    id: 't_collect',
    kind: 'tutorial',
    title: 'Забери материалы из Гаража',
    metric: 'tutorial',
    target: 1,
    reward: { authority: 5 },
    xp: 20,
  },
  {
    id: 't_hq',
    kind: 'tutorial',
    title: 'Построй свой Штаб',
    metric: 'tutorial',
    target: 1,
    reward: { rubles: 150, materials: 100 },
    xp: 40,
  },
  {
    id: 't_bench',
    kind: 'tutorial',
    title: 'Построй Лавочку',
    metric: 'tutorial',
    target: 1,
    reward: { rubles: 100 },
    xp: 30,
  },
  {
    id: 'd_login',
    kind: 'daily',
    title: 'Заходи каждый день',
    metric: 'login',
    target: 1,
    reward: { rubles: 100 },
    xp: 5,
  },
  {
    id: 'd_collect',
    kind: 'daily',
    title: 'Собери прибыль 3 раза',
    metric: 'collects',
    target: 3,
    reward: { rubles: 150, materials: 50 },
    xp: 15,
  },
  {
    id: 'd_upgrade',
    kind: 'daily',
    title: 'Улучши или построй здание',
    metric: 'buildings_built',
    target: 1,
    reward: { materials: 100, authority: 3 },
    xp: 15,
  },
  {
    id: 'd_chat',
    kind: 'daily',
    title: 'Напиши в общий чат',
    metric: 'chat_messages',
    target: 1,
    reward: { rubles: 50 },
    xp: 5,
  },
];

// ---------- Обучение: первые 5 этапов ----------
// Этап хранится на сервере (player_profiles.tutorial_stage): 1..5 — текущий, 6 — обучение пройдено.
// Этап засчитывает только сервер по фактам: здание построено и достроено, материалы Гаража собраны.
export const TUTORIAL_TOTAL = 5;
export const TUTORIAL_DONE = TUTORIAL_TOTAL + 1;

export interface TutorialStageDef {
  stage: number;
  questId: string;
  kind: 'build' | 'collect';
  /** здание, которое строим (build) или с которого собираем (collect) */
  building: 'kiosk' | 'garage' | 'hq' | 'bench';
  title: string;
  /** короткая инструкция на панели */
  hint: string;
  /** подпись кнопки перехода к действию */
  action: string;
  /** что показать игроку, когда этап выполнен */
  after: string;
}

export const TUTORIAL_STAGES: TutorialStageDef[] = [
  {
    stage: 1,
    questId: 't_build',
    kind: 'build',
    building: 'kiosk',
    title: 'Построй свой первый Ларёк',
    hint: 'Ларёк приносит рубли. Выбери свободную клетку и начни стройку.',
    action: 'Построить Ларёк',
    after: 'Ларёк построен! Он будет приносить рубли.',
  },
  {
    stage: 2,
    questId: 't_garage',
    kind: 'build',
    building: 'garage',
    title: 'Построй Гараж',
    hint: 'Гараж будет производить строительные материалы для дальнейшего строительства района.',
    action: 'Построить Гараж',
    after: 'Гараж построен! Он производит материалы для стройки.',
  },
  {
    stage: 3,
    questId: 't_collect',
    kind: 'collect',
    building: 'garage',
    title: 'Забери материалы из Гаража',
    hint: 'Гараж уже работает. Дождись материалов и забери их.',
    action: 'Забрать материалы',
    after: 'Материалы получены! На них строится и улучшается район.',
  },
  {
    stage: 4,
    questId: 't_hq',
    kind: 'build',
    building: 'hq',
    title: 'Построй свой Штаб',
    hint: 'Штаб копит авторитет банды и увеличивает запас во всех зданиях района.',
    action: 'Построить Штаб',
    after: 'Штаб построен! Он копит авторитет и увеличивает запас зданий (+20% за уровень).',
  },
  {
    stage: 5,
    questId: 't_bench',
    kind: 'build',
    building: 'bench',
    title: 'Построй Лавочку',
    hint: 'Лавочка ничего не производит, зато даёт престиж району.',
    action: 'Построить Лавочку',
    after: 'Лавочка построена! Она ничего не производит, зато растит престиж района.',
  },
];

/** С какого этапа обучения здание разрешено строить; остальные откроются после обучения */
export const TUTORIAL_BUILD_STAGE: Record<string, number> = Object.fromEntries(
  TUTORIAL_STAGES.filter((t) => t.kind === 'build').map((t) => [t.building, t.stage]),
);
/** Можно ли строить это здание на данном этапе обучения (после обучения — любое) */
export function tutorialAllowsBuild(type: string, stage: number): boolean {
  if (stage >= TUTORIAL_DONE) return true;
  return (TUTORIAL_BUILD_STAGE[type] ?? TUTORIAL_DONE) <= stage;
}

export const QUEST_BY_ID: Record<string, QuestDef> = Object.fromEntries(
  QUESTS.map((q) => [q.id, q]),
);

// ---------- Достижения ----------
export interface AchievementDef {
  id: string;
  title: string;
  icon: string;
}
export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first_build', title: 'Первая стройка', icon: '🏗️' },
  { id: 'gang_leader', title: 'Главарь', icon: '🤝' },
  { id: 'level_3', title: 'Район вырос до ур. 3', icon: '🏙️' },
  { id: 'rich', title: '1000 рублей на руках', icon: '💰' },
  { id: 'hq_built', title: 'Свой штаб', icon: '🏴' },
  { id: 'max_level', title: 'Здание 3 уровня', icon: '⭐' },
];
