import { RESOURCES, type Cost, type ResourceId } from './config';
import { BUILDINGS, BUILDING_BY_ID, maxLevelOf, type BuildingDef } from './buildings';

/**
 * КОНФИГУРАЦИЯ ПРОИЗВОДСТВА ЗДАНИЙ. Все цифры производства и лимитов накопления — только здесь.
 * Баланс настраивается правкой этой таблицы; остальной код её не дублирует.
 *
 * Для каждого здания и КАЖДОГО его уровня (по порядку, ур.1 = первая строка):
 *  - perHour   сколько ресурса здание производит в час (рубли, материалы — в кошелёк игрока,
 *              авторитет — банде). Пустой объект = здание не производит.
 *  - capacity  лимит накопления: сколько каждого ресурса может лежать в здании, пока игрок не собрал.
 *              Когда лимит достигнут, производство этого ресурса останавливается;
 *              после сбора таймер начинается заново. Лимит и производительность растут с улучшением.
 *
 * Штаб (см. storagePct в buildings.ts) дополнительно увеличивает лимит ВСЕХ зданий района.
 * Таймер у каждого здания свой: buildings.last_collect_at в PostgreSQL (считается на сервере).
 *
 * Кто что производит (утверждено): Ларёк, Рынок — рубли; Гараж — материалы; Штаб, Спортплощадка, Качалка — авторитет;
 * Подвальный клуб — рубли и авторитет; Лавочка не производит.
 */
export interface ProductionLevel {
  perHour: Cost;
  capacity: Cost;
}

export const PRODUCTION: Record<string, ProductionLevel[]> = {
  kiosk: [
    { perHour: { rubles: 50 }, capacity: { rubles: 400 } },
    { perHour: { rubles: 100 }, capacity: { rubles: 800 } },
    { perHour: { rubles: 150 }, capacity: { rubles: 1200 } },
  ],
  garage: [
    { perHour: { materials: 45 }, capacity: { materials: 360 } },
    { perHour: { materials: 90 }, capacity: { materials: 720 } },
    { perHour: { materials: 135 }, capacity: { materials: 1080 } },
  ],
  hq: [
    { perHour: { authority: 5 }, capacity: { authority: 60 } },
    { perHour: { authority: 10 }, capacity: { authority: 120 } },
    { perHour: { authority: 15 }, capacity: { authority: 180 } },
  ],
  bench: [
    { perHour: {}, capacity: {} },
    { perHour: {}, capacity: {} },
  ],
  sportground: [
    { perHour: { authority: 8 }, capacity: { authority: 96 } },
    { perHour: { authority: 16 }, capacity: { authority: 192 } },
    { perHour: { authority: 24 }, capacity: { authority: 288 } },
  ],
  gym: [
    { perHour: { authority: 10 }, capacity: { authority: 100 } },
    { perHour: { authority: 20 }, capacity: { authority: 200 } },
    { perHour: { authority: 30 }, capacity: { authority: 300 } },
  ],
  market: [
    { perHour: { rubles: 220 }, capacity: { rubles: 1760 } },
    { perHour: { rubles: 440 }, capacity: { rubles: 3520 } },
    { perHour: { rubles: 660 }, capacity: { rubles: 5280 } },
  ],
  club: [
    { perHour: { rubles: 80, authority: 30 }, capacity: { rubles: 640, authority: 240 } },
    { perHour: { rubles: 160, authority: 60 }, capacity: { rubles: 1280, authority: 480 } },
    { perHour: { rubles: 240, authority: 90 }, capacity: { rubles: 1920, authority: 720 } },
  ],
};

/** Какие ресурсы производит здание (по утверждённой таблице) */
export const PRODUCER_RESOURCES: Record<string, ResourceId[]> = {
  kiosk: ['rubles'],
  garage: ['materials'],
  hq: ['authority'],
  bench: [],
  sportground: ['authority'],
  gym: ['authority'],
  market: ['rubles'],
  club: ['rubles', 'authority'],
};

export function productionLevel(def: BuildingDef, level: number): ProductionLevel | undefined {
  return PRODUCTION[def.id]?.[level - 1];
}

/** Производство в час на данном уровне */
export function productionPerHour(def: BuildingDef, level: number): Cost {
  return { ...(productionLevel(def, level)?.perHour ?? {}) };
}

/** Лимит накопления на данном уровне (с учётом множителя штаба) */
export function storageCapacity(def: BuildingDef, level: number, storageMult = 1): Cost {
  const cap = productionLevel(def, level)?.capacity ?? {};
  const out: Cost = {};
  for (const r of RESOURCES) {
    const v = Math.floor((cap[r] ?? 0) * storageMult);
    if (v > 0) out[r] = v;
  }
  return out;
}

/**
 * Накопленное зданием к моменту now. ЕДИНАЯ формула для сервера и клиента:
 * по каждому ресурсу min(производство × прошедшее время, лимит). Время не может быть отрицательным.
 */
export function pendingProduction(
  def: BuildingDef,
  level: number,
  lastCollectMs: number,
  nowMs: number,
  storageMult = 1,
): Cost {
  if (level < 1) return {};
  const sec = Math.max(0, (nowMs - lastCollectMs) / 1000);
  const prod = productionPerHour(def, level);
  const cap = storageCapacity(def, level, storageMult);
  const out: Cost = {};
  for (const r of RESOURCES) {
    const rate = prod[r] ?? 0;
    if (rate <= 0) continue;
    const v = Math.min(Math.floor((rate * sec) / 3600), cap[r] ?? 0);
    if (v > 0) out[r] = v;
  }
  return out;
}

/** Через сколько миллисекунд после last_collect_at закончится место под данный ресурс; null — не производится */
export function msUntilFull(
  def: BuildingDef,
  level: number,
  resource: ResourceId,
  storageMult = 1,
): number | null {
  const rate = productionPerHour(def, level)[resource] ?? 0;
  const cap = storageCapacity(def, level, storageMult)[resource] ?? 0;
  if (rate <= 0 || cap <= 0) return null;
  return Math.ceil((cap / rate) * 3600_000);
}

/** Когда хранилище здания заполнится (первым закончится место хотя бы под один ресурс); null — не производит */
export function fullAtMs(
  def: BuildingDef,
  level: number,
  lastCollectMs: number,
  storageMult = 1,
): number | null {
  let best: number | null = null;
  for (const r of RESOURCES) {
    const t = msUntilFull(def, level, r, storageMult);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best === null ? null : lastCollectMs + best;
}

/** Заполненность хранилища 0..1: по самому заполненному ресурсу. 0 — если здание не производит */
export function fillRatio(def: BuildingDef, level: number, pending: Cost, storageMult = 1): number {
  const cap = storageCapacity(def, level, storageMult);
  let best = 0;
  for (const r of RESOURCES) {
    if (!cap[r]) continue;
    best = Math.max(best, Math.min(1, (pending[r] ?? 0) / (cap[r] as number)));
  }
  return best;
}

export const isProducer = (def: BuildingDef) => PRODUCER_RESOURCES[def.id]?.length > 0;

/** Проверка конфигурации производства. Пустой список = всё в порядке. Вызывается при старте сервера и в тестах. */
export function validateProductionConfig(): string[] {
  const errs: string[] = [];
  for (const id of Object.keys(PRODUCTION)) {
    if (!BUILDING_BY_ID[id]) errs.push(`Производство задано для неизвестного здания ${id}`);
  }
  for (const b of BUILDINGS) {
    const levels = PRODUCTION[b.id];
    if (!levels) {
      errs.push(`${b.id}: нет конфигурации производства`);
      continue;
    }
    if (levels.length !== maxLevelOf(b))
      errs.push(`${b.id}: строк производства ${levels.length}, уровней здания ${maxLevelOf(b)}`);
    const expected = [...(PRODUCER_RESOURCES[b.id] ?? [])].sort();
    levels.forEach((l, i) => {
      const t = `${b.id} ур.${i + 1}`;
      const prev = levels[i - 1];
      const produced = RESOURCES.filter((r) => (l.perHour[r] ?? 0) !== 0).sort();
      if (JSON.stringify(produced) !== JSON.stringify(expected))
        errs.push(`${t}: производит [${produced}], должно быть [${expected}]`);
      for (const r of RESOURCES) {
        const rate = l.perHour[r] ?? 0;
        const cap = l.capacity[r] ?? 0;
        if (!Number.isInteger(rate) || rate < 0)
          errs.push(`${t}: производство ${r} должно быть целым >= 0`);
        if (!Number.isInteger(cap) || cap < 0) errs.push(`${t}: лимит ${r} должен быть целым >= 0`);
        if (rate > 0 && cap < rate) errs.push(`${t}: лимит ${r} меньше часовой выработки`);
        if (rate === 0 && cap > 0) errs.push(`${t}: лимит ${r} без производства`);
        if (prev) {
          if (rate < (prev.perHour[r] ?? 0))
            errs.push(`${t}: производство ${r} падает при улучшении`);
          if (cap < (prev.capacity[r] ?? 0)) errs.push(`${t}: лимит ${r} падает при улучшении`);
        }
      }
    });
  }
  return errs;
}
