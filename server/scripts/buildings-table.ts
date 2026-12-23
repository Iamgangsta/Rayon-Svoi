/* Генерирует docs/BUILDINGS.md из shared/src/buildings.ts. Запуск: pnpm --filter @rayon/server buildings:doc */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BUILDINGS,
  validateProductionConfig,
  BUILDING_BY_ID,
  DISTRICT_LEVEL_THRESHOLDS,
  RESOURCES,
  buildCost,
  buildTime,
  buildingPrestige,
  maxLevelOf,
  productionPerHour,
  storageCapacity,
  isProducer,
  requiredDistrictLevel,
  validateBuildingConfig,
} from '@rayon/shared';

const problems = [...validateBuildingConfig(), ...validateProductionConfig()];
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}

const NAME: Record<string, string> = { rubles: '₽', materials: 'мат.', authority: 'автор.' };
const fmt = (c: Record<string, number | undefined>) =>
  RESOURCES.filter((r) => c[r])
    .map((r) => `${c[r]} ${NAME[r]}`)
    .join(' + ') || '—';
const dur = (s: number) => (s >= 60 ? `${Math.round((s / 60) * 10) / 10} мин` : `${s} с`);

const out: string[] = [
  '# Здания «РАЙОН: СВОИ»',
  '',
  'Файл создан автоматически из `shared/src/buildings.ts` (`pnpm --filter @rayon/server buildings:doc`). Не правьте его вручную.',
  '',
  'Утверждённый список — ровно восемь зданий. Других в коде нет, и проверка при запуске сервера не даст добавить лишнее.',
  '',
  `Уровни района (по престижу): ${DISTRICT_LEVEL_THRESHOLDS.map((t, i) => `${i + 1} — от ${t}`).join(', ')}.`,
  '',
  '| Здание | Нужно для постройки | Лимит зданий | Макс. уровень | Производит |',
  '|---|---|---|---|---|',
  ...BUILDINGS.map(
    (b) =>
      `| ${b.icon} ${b.name} | район ${requiredDistrictLevel(b, 1)}+${
        b.requiresBuildings.length
          ? `, нужны: ${b.requiresBuildings.map((r) => BUILDING_BY_ID[r].name).join(' и ')}`
          : ''
      } | ${b.maxCount ?? 'без лимита'} | ${maxLevelOf(b)} | ${
        isProducer(b)
          ? RESOURCES.filter((r) => productionPerHour(b, 1)[r])
              .map((r) => NAME[r])
              .join(' и ')
          : 'не производит'
      } |`,
  ),
  '',
];

for (const b of BUILDINGS) {
  out.push(`## ${b.icon} ${b.name}`, '', b.description, '');
  out.push(
    '| Уровень | Постройка / улучшение | Время | Производит в час | Лимит накопления | Бонус району (престиж) | Бонус банде | Район не ниже |',
    '|---|---|---|---|---|---|---|---|',
  );
  b.levels.forEach((l, i) => {
    const prod = productionPerHour(b, i + 1);
    const gang = prod.authority ? `+${prod.authority} авторитета/ч` : '—';
    const extra = l.storagePct ? `, +${l.storagePct}% к запасу всех зданий` : '';
    out.push(
      `| ${i + 1} | ${fmt(buildCost(b, i + 1))} | ${dur(buildTime(b, i + 1))} | ${fmt(prod)} | ${fmt(storageCapacity(b, i + 1))} | +${buildingPrestige(b, i + 1)} | ${gang}${extra} | ${requiredDistrictLevel(b, i + 1)} |`,
    );
  });
  out.push('');
}
out.push(
  'Производство и лимиты накопления — в `shared/src/production.ts`. Когда лимит достигнут, производство этого ресурса стоит до сбора. Штаб увеличивает лимит всех зданий на свой %.',
  '',
  'Примечания: авторитет — только производится, за постройку и улучшение им не платят. Бонус району — престиж здания (суммируется по всем зданиям, остальное считает сервер). Улучшение забирает накопленное автоматически.',
  '',
);
writeFileSync(resolve(process.cwd(), '../docs/BUILDINGS.md'), out.join('\n'));
console.log('docs/BUILDINGS.md обновлён');
