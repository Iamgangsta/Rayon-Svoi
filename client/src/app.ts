import {
  ACHIEVEMENTS,
  BUILDINGS,
  BUILDING_BY_ID,
  COLORS,
  EMBLEMS,
  LIMITS,
  RESOURCES,
  RESOURCE_NAMES,
  buildCost,
  buildTime,
  BUILDABLE_CELLS,
  canPlaceBuildingAt,
  isBuildableCell,
  TUTORIAL_STAGES,
  canBuyCell,
  tutorialAllowsBuild,
  cellUnlocked,
  buildingPrestige,
  maxLevelOf,
  requiredDistrictLevel,
  pendingProduction,
  storageMultiplier,
  productionPerHour,
  storageCapacity,
  fillRatio,
  fullAtMs,
  isProducer,
  type BuildingDTO,
  type BuildingDef,
  type ChatMessageDTO,
  type LeaderboardRow,
  type RivalDTO,
  type Cost,
  type QuestDef,
  type QuestStateDTO,
  type ResourceId,
  type StateDTO,
} from '@rayon/shared';
import { ApiFail, api, chatSocketUrl, setToken, uid } from './api';
import { clear, h } from './dom';
import { createYard, fmtTime, type YardApi, type YardView } from './yard';
import { createConceptScreen, type ConceptAction } from './concept-screen';

const RES_ICON: Record<ResourceId, string> = { rubles: '💰', materials: '🧱', authority: '⭐' };
type Tab = 'yard' | 'gang' | 'events' | 'market' | 'profile';

let state: StateDTO;
let skew = 0; // serverTime - Date.now()
const now = () => Date.now() + skew;
const root = document.getElementById('app')!;
const conceptQaMode = new URLSearchParams(location.search).has('qa');

// ---------- утилиты ----------
function toast(msg: string, kind: 'bad' | 'ok' = 'bad') {
  const t = h('div', { class: `toast ${kind}` }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

const costText = (c: Cost) =>
  RESOURCES.filter((r) => c[r])
    .map((r) => `${RES_ICON[r]}${c[r]}`)
    .join(' ') || '—';

const canAfford = (c: Cost) => RESOURCES.every((r) => (state.resources[r] ?? 0) >= (c[r] ?? 0));

function hqMult(): number {
  const hq = state.district?.buildings.find((x) => x.type === 'hq');
  return storageMultiplier(hq?.level ?? 0);
}

/** Та же формула, что на сервере (shared), включая бонус штаба */
function calcPending(b: BuildingDTO): Cost {
  const def = BUILDING_BY_ID[b.type];
  if (!def || b.level < 1 || b.buildFinishAt) return {};
  return pendingProduction(def, b.level, Date.parse(b.lastCollectAt), now(), hqMult());
}

const buildingDef = (b: BuildingDTO) => BUILDING_BY_ID[b.type];
const lastCollectMs = (b: BuildingDTO) => Date.parse(b.lastCollectAt);

/** Заполненность 0..1 (undefined — не производит или строится) */
function calcFill(b: BuildingDTO): number | undefined {
  const def = buildingDef(b);
  if (!def || b.level < 1 || b.buildFinishAt || !isProducer(def)) return undefined;
  return fillRatio(def, b.level, calcPending(b), hqMult());
}

/** Миллисекунд до заполнения хранилища (0 — уже полно, null — не производит) */
function msToFull(b: BuildingDTO): number | null {
  const def = buildingDef(b);
  if (!def || b.level < 1 || b.buildFinishAt) return null;
  const at = fullAtMs(def, b.level, lastCollectMs(b), hqMult());
  return at === null ? null : Math.max(0, at - now());
}

function totalPending(): Cost {
  const out: Cost = {};
  for (const b of state.district?.buildings ?? []) {
    const p = calcPending(b);
    for (const r of RESOURCES) if (p[r]) out[r] = (out[r] ?? 0) + (p[r] as number);
  }
  return out;
}

const hoursText = (ms: number) =>
  ms <= 0 ? 'полно' : `полно через ${fmtTime(Math.ceil(ms / 1000))}`;

function requirementReason(def: BuildingDef, targetLevel: number): string | null {
  const dl = state.district?.level ?? 1;
  const need = requiredDistrictLevel(def, targetLevel);
  if (dl < need) return `Нужен уровень района ${need}`;
  if (targetLevel === 1 && def.maxCount) {
    const have = state.district?.buildings.filter((b) => b.type === def.id).length ?? 0;
    if (have >= def.maxCount) return `Уже построено (максимум ${def.maxCount})`;
  }
  for (const r of def.requiresBuildings) {
    const ok = state.district?.buildings.some((b) => b.type === r && b.level >= 1);
    if (!ok) return `Сначала: ${BUILDING_BY_ID[r].name}`;
  }
  return null;
}

let busy = false;
async function act<T>(fn: () => Promise<T>): Promise<T | null> {
  if (busy) return null;
  busy = true;
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiFail && e.status === 401) {
      toast('Сессия истекла, перезапускаем…');
      setTimeout(() => location.reload(), 1200);
    } else {
      toast(e instanceof Error ? e.message : 'Ошибка');
    }
    return null;
  } finally {
    busy = false;
  }
}

function setState(s: StateDTO) {
  const prev = state?.tutorial?.stage;
  const previousDistrictLevel = state?.district?.level;
  const previousBuildings = state?.district?.buildings ?? [];
  state = s;
  // Task 32-33: announce construction/upgrade completion only on confirmed state transitions.
  let buildingCompleted = false;
  if (previousBuildings.length && s.district) {
    for (const next of s.district.buildings) {
      const prevBuilding = previousBuildings.find((b) => b.id === next.id);
      if (prevBuilding?.buildFinishAt && !next.buildFinishAt && next.level > prevBuilding.level) {
        buildingCompleted = true;
        showBuildingReady(next.type, next.level, next.level > 1);
      }
    }
  }
  // Запускаем открытие возможностей только при локальном подтверждённом росте уровня,
  // не при первичной загрузке или повторном получении того же состояния.
  if (previousDistrictLevel !== undefined && s.district && s.district.level > previousDistrictLevel) {
    showDistrictUnlocks(s.district.level);
  }
  // этап обучения засчитывает сервер; игроку показываем короткое уведомление, следующий этап откроется сам
  if (prev !== undefined && s.tutorial && s.tutorial.stage > prev && !buildingCompleted) {
    const done = TUTORIAL_STAGES[prev - 1];
    if (done) {
      // престиж берём из настоящей механики здания, а не из текста
      const prestige =
        done.kind === 'build'
          ? ` Престиж района +${buildingPrestige(BUILDING_BY_ID[done.building], 1)}.`
          : '';
      toast(
        s.tutorial.done
          ? `✅ ${done.after}${prestige} Обучение пройдено — дальше строй что хочешь!`
          : `✅ Этап ${prev} выполнен. ${done.after}${prestige}`,
        'ok',
      );
    }
  }
  skew = Date.parse(s.serverTime) - Date.now();
}

// ---------- Telegram ----------
const tg = (window as any).Telegram?.WebApp;
function initTelegram() {
  const syncViewport = () => {
    const height = tg?.viewportHeight || window.visualViewport?.height || window.innerHeight;
    document.documentElement.style.setProperty('--app-height', `${Math.round(height)}px`);
  };
  syncViewport();
  window.addEventListener('resize', syncViewport);
  window.visualViewport?.addEventListener('resize', syncViewport);
  try {
    tg?.ready();
    tg?.expand();
    tg?.onEvent?.('viewportChanged', syncViewport);
    tg?.setHeaderColor?.('#1d2029');
    tg?.setBackgroundColor?.('#10131a');
    tg?.disableVerticalSwipes?.();
    syncViewport();
  } catch {
    /* вне Telegram */
  }
}

// ---------- старт ----------
function showLoadingSplash() {
  const overlay = document.createElement('div');
  overlay.id = 'game-loading';
  overlay.innerHTML = '<div class="loading-mark"><span>РАЙОН</span><b>СВОИ</b></div><p class="loading-caption">Подключение к району…</p><div class="loading-track"><i id="loading-progress" style="width:8%"></i></div><small id="loading-percent">Подключение…</small>';
  document.body.append(overlay);
  window.addEventListener('yard-load-progress', (event) => {
    const progress = Math.max(0, Math.min(100, Math.round((event as CustomEvent<number>).detail * 100)));
    const bar = document.getElementById('loading-progress');
    const label = document.getElementById('loading-percent');
    if (bar) bar.style.width = `${progress}%`;
    if (label) label.textContent = `${progress}%`;
  });
  window.addEventListener('yard-load-ready', () => {
    const bar = document.getElementById('loading-progress');
    const label = document.getElementById('loading-percent');
    if (bar) bar.style.width = '100%';
    if (label) label.textContent = '100%';
    overlay.classList.add('loading-done');
    window.setTimeout(() => overlay.remove(), 260);
  }, { once: true });
  return overlay;
}

export async function startApp() {
  const loadingSplash = showLoadingSplash();
  initTelegram();
  try {
    const initData: string = tg?.initData ?? '';
    let res;
    if (initData) {
      res = await api.auth(initData, null);
    } else if (import.meta.env.DEV || new URLSearchParams(location.search).has('dev')) {
      let id = localStorage.getItem('devId');
      if (!id) localStorage.setItem('devId', (id = String(Math.floor(Math.random() * 1e9))));
      res = await api.auth(null, { id, name: `Тестер ${id.slice(-3)}` });
    } else {
      throw new ApiFail('no_tg', 'Откройте игру через Telegram-бота');
    }
    setToken(res.token);
    setState(res.state);
    route();
    if (!res.state.district) { loadingSplash.classList.add('loading-done'); window.setTimeout(() => loadingSplash.remove(), 260); }
  } catch (e) {
    loadingSplash.classList.add('loading-done');
    window.setTimeout(() => loadingSplash.remove(), 260);
    clear(root);
    root.append(
      h(
        'div',
        { class: 'splash' },
        'Район: Свои',
        h('br'),
        h('small', null, e instanceof Error ? e.message : 'Ошибка запуска'),
        h('br'),
        h('br'),
        h('button', { class: 'btn', onclick: () => location.reload() }, 'Повторить'),
      ),
    );
  }
}

function route() {
  if (!state.district) return renderWelcome();
  renderShell();
}

// Первый вход: отдельная заставка перед созданием района. Игровое состояние не меняется.
function renderWelcome() {
  clear(root);
  const begin = h('button', { class: 'btn welcome-start', onclick: renderOnboardingDistrict }, 'НАЧАТЬ ИГРУ  →');
  root.append(h('section', { class: 'welcome-screen' },
    h('div', { class: 'welcome-shade' }),
    h('div', { class: 'welcome-content' },
      h('div', { class: 'welcome-kicker' }, 'ТВОЙ ДВОР · ТВОИ ПРАВИЛА · ТВОЯ ИСТОРИЯ'),
      h('h1', null, h('span', null, 'РАЙОН'), h('strong', null, 'СВОИ')),
      h('p', null, 'Построй район. Собери банду. Докажи, кто здесь главный.'),
      begin,
      h('small', null, 'Каждый район начинается с пустого двора.')
    )
  ));
}

// ---------- онбординг ----------
function picker(items: string[], initial: string, onPick: (v: string) => void, colors = false) {
  const box = h('div', { class: `picker ${colors ? 'colors' : ''}` });
  const btns: HTMLButtonElement[] = [];
  items.forEach((it) => {
    const b = h(
      'button',
      {
        class: it === initial ? 'sel' : '',
        style: colors ? { background: it } : {},
        onclick: () => {
          btns.forEach((x) => x.classList.remove('sel'));
          b.classList.add('sel');
          onPick(it);
        },
      },
      colors ? '' : it,
    );
    btns.push(b);
    box.append(b);
  });
  return box;
}

function renderOnboardingDistrict() {
  clear(root);
  let emblem = EMBLEMS[0];
  let color = COLORS[0];
  const name = h('input', {
    placeholder: 'Например: Заречный',
    maxLength: LIMITS.DISTRICT_NAME_MAX,
  });
  const err = h('div', { class: 'err' });
  const btn = h(
    'button',
    {
      class: 'btn',
      style: { width: '100%' },
      onclick: async () => {
        err.textContent = '';
        const s = await act(() => api.createDistrict(name.value, emblem, color));
        if (s) {
          setState(s);
          toast('Район создан!', 'ok');
          route();
        } else err.textContent = 'Не получилось — проверьте название';
      },
    },
    'Дальше →',
  );
  root.append(
    h(
      'div',
      { class: 'view', style: { position: 'static', flex: 1 } },
      h(
        'div',
        { class: 'onb onb-district' },
        h('div', { class: 'onb-banner', 'aria-hidden': 'true' }),
        h('div', { class: 'onb-kicker' }, 'ТВОЯ ТЕРРИТОРИЯ · ТВОИ ПРАВИЛА'),
        h('h2', null, '🏚️ Создай свой район'),
        h(
          'p',
          { class: 'muted' },
          'Назови его, выбери эмблему и цвет. Это твоя территория — с неё всё начнётся.',
        ),
        h('label', { class: 'f' }, 'Название'),
        name,
        h('label', { class: 'f' }, 'Эмблема'),
        picker(EMBLEMS, emblem, (v) => (emblem = v)),
        h('label', { class: 'f' }, 'Цвет'),
        picker(COLORS, color, (v) => (color = v), true),
        err,
        btn,
      ),
    ),
  );
}

function renderOnboardingGang() {
  clear(root);
  let emblem = EMBLEMS[1];
  const name = h('input', { placeholder: 'Например: Тени двора', maxLength: LIMITS.GANG_NAME_MAX });
  const motto = h('input', { placeholder: 'Девиз (необязательно)', maxLength: LIMITS.MOTTO_MAX });
  const err = h('div', { class: 'err' });
  const btn = h(
    'button',
    {
      class: 'btn',
      style: { width: '100%' },
      onclick: async () => {
        err.textContent = '';
        const s = await act(() => api.createGang(name.value, emblem, motto.value));
        if (s) {
          setState(s);
          toast('Банда собрана!', 'ok');
          route();
        } else err.textContent = 'Не получилось — проверьте название';
      },
    },
    'В район!',
  );
  root.append(
    h(
      'div',
      { class: 'view', style: { position: 'static', flex: 1 } },
      h(
        'div',
        { class: 'onb onb-gang' },
        h('div', { class: 'onb-banner', 'aria-hidden': 'true' }),
        h('div', { class: 'onb-kicker' }, 'РАЙОН СОЗДАН · НАБИРАЕМ СВОИХ'),
        h('h2', null, '🤝 Собери свою банду'),
        h(
          'p',
          { class: 'muted' },
          `Район «${state.district!.name}» готов. Теперь собери свою банду.`,
        ),
        h('label', { class: 'f' }, 'Название банды'),
        name,
        h('label', { class: 'f' }, 'Эмблема'),
        picker(EMBLEMS, emblem, (v) => (emblem = v)),
        h('label', { class: 'f' }, 'Девиз'),
        motto,
        err,
        btn,
      ),
    ),
  );
}

// ---------- оболочка ----------
let tab: Tab = 'yard';
let topbar: HTMLElement;
let yardEl: HTMLElement;
let yardTitle: HTMLElement;
let viewEl: HTMLElement;
let navEl: HTMLElement;
let sheetEl: HTMLElement | null = null;
let yard: YardApi;
let selectedCell: number | null = null;
let questStates: QuestStateDTO[] = [];
let questDefs: QuestDef[] = [];
let ticker: number | undefined;
let collectAllBtn: HTMLButtonElement | null = null;

const NAV: [Tab, string, string][] = [
  ['yard', '🏘️', 'Двор'],
  ['gang', '🤝', 'Банда'],
  ['events', '📅', 'События'],
  ['market', '🛒', 'Рынок'],
  ['profile', '👤', 'Профиль'],
];

function renderShell() {
  clear(root);
  topbar = h('div', { class: 'topbar' });
  yardEl = h('div', { id: 'yard' });
  viewEl = h('div', { class: 'view hidden' });
  yardTitle = h('div', { class: 'yardtitle' });
  collectAllBtn = h('button', { class: 'btn collect-all', title: 'Собрать все накопленные ресурсы', 'aria-label': 'Собрать все накопленные ресурсы', onclick: () => void doCollectAll() }, 'Собрать всё') as HTMLButtonElement;
  const playerPanel = h('section', { class: 'hud-player', id: 'hud-player' });
  const questPanel = h('section', { class: 'hud-quests', id: 'hud-quests' });
  const prestigePanel = h('section', { class: 'hud-prestige', id: 'hud-prestige' });
  const freePanel = h('section', { class: 'hud-free', id: 'hud-free' });
  const gangPanel = h('button', { class: 'hud-gang-cta', onclick: () => state.gang ? switchTab('gang') : renderGangCreator() });
  const main = h('div', { class: 'main' }, yardEl, yardTitle, collectAllBtn, playerPanel, questPanel, prestigePanel, freePanel, gangPanel, viewEl);
  const conceptScreen = createConceptScreen((action: ConceptAction, label: string) => {
    if (action === 'unavailable') {
      toast(`${label}: этот раздел ещё не подключён к текущей версии игры.`);
      return;
    }
    if (action === 'chat') {
      eventsSub = 'chat';
      switchTab('events');
      return;
    }
    switchTab(action);
  });
  main.append(conceptScreen);
  root.classList.add('concept-main-enabled');
  if (!conceptQaMode) root.classList.add('concept-screen-active');
  navEl = h('div', { class: 'nav' });
  root.append(topbar, main, navEl);
  yard = createYard(yardEl, { getView: currentView, now, onCell: (cell) => { selectedCell = cell; renderSheet(); } });
  if (import.meta.env.DEV) {
    // только в режиме разработки: проверка расположения зданий и выбора клеток
    Object.assign(window, { __yard: yard, __selected: () => selectedCell, __closeSheet: () => closeSheet(true) });
  }
  renderTopbar(); renderHudPanels(); renderNav(); switchTab('yard');
  api.quests().then((q) => { questDefs = q.defs; questStates = q.states; renderNav(); renderHudPanels(); }).catch(() => {});
  clearInterval(ticker); ticker = window.setInterval(onTick, 1000);
}

function renderGangCreator() {
  let emblem = EMBLEMS[1];
  const name = h('input', { placeholder: 'Например: Тени двора', maxLength: LIMITS.GANG_NAME_MAX });
  const motto = h('input', { placeholder: 'Девиз (необязательно)', maxLength: LIMITS.MOTTO_MAX });
  const err = h('div', { class: 'err' });
  let modal: HTMLElement;
  modal = h('div', { class: 'hud-modal-backdrop' }, h('div', { class: 'hud-modal' },
    h('button', { class: 'close', onclick: () => modal.remove() }, '✕'),
    h('h2', null, '🤝 Создание банды'),
    h('p', { class: 'muted' }, `Район «${state.district!.name}» уже готов. Собери свою банду.`),
    h('label', { class: 'f' }, 'Название банды'), name,
    h('label', { class: 'f' }, 'Эмблема'), picker(EMBLEMS, emblem, (v) => (emblem = v)),
    h('label', { class: 'f' }, 'Девиз'), motto, err,
    h('button', { class: 'btn', style: { width: '100%' }, onclick: async () => {
      const result = await act(() => api.createGang(name.value, emblem, motto.value));
      if (result) { setState(result); modal.remove(); renderHudPanels(); toast('Банда собрана!', 'ok'); }
      else err.textContent = 'Не получилось — проверьте название';
    }}, 'Создать банду')
  ));
  root.append(modal);
}

function renderHudPanels() {
  const player = document.getElementById('hud-player');
  const quests = document.getElementById('hud-quests');
  const prestige = document.getElementById('hud-prestige');
  const free = document.getElementById('hud-free');
  const gang = document.querySelector<HTMLButtonElement>('.hud-gang-cta');
  if (!player || !quests || !prestige || !free || !gang || !state.district) return;
  const xpTarget = 100;
  const xpPct = Math.min(100, Math.round((state.player.xp / xpTarget) * 100));
  player.replaceChildren(h('div', { class: 'hud-avatar' }, '👤'), h('div', { class: 'hud-player-info' },
    h('b', null, `${state.district.emblem} Район: ${state.district.name}`),
    h('span', null, `Уровень: ${state.player.level}`),
    h('div', { class: 'hud-xp' }, h('i', { style: { width: `${xpPct}%` } }), h('small', null, `${state.player.xp} / ${xpTarget}`))
  ));
  const tut = state.tutorial;
  quests.classList.toggle('tutorial', !!tut && !tut.done);
  if (tut && !tut.done) {
    const def = TUTORIAL_STAGES[tut.stage - 1];
    quests.replaceChildren(
      h('small', { class: 'tut-step' }, `ЭТАП ${tut.stage} ИЗ ${tut.total}`),
      h('b', { class: 'tut-title' }, def.title),
      h('div', { class: 'tut-hint' }, def.hint),
      h('div', { class: 'tut-bar', title: `Выполнено этапов: ${tut.stage - 1} из ${tut.total}` },
        ...TUTORIAL_STAGES.map((t) => h('i', { class: t.stage < tut.stage ? 'done' : t.stage === tut.stage ? 'now' : '' }))),
      h('button', { class: 'btn small tut-go', onclick: () => tutorialGo() }, def.action),
    );
  } else {
  const active = questDefs.filter((def) => def.metric !== 'tutorial').map((def) => ({ def, st: questStates.find((x) => x.id === def.id) })).filter((x) => x.st && !x.st.claimed).slice(0, 2);
  quests.replaceChildren(h('h3', null, '❗ Задания'), ...(active.length ? active.map(({def,st}) => h('button', { class: 'hud-quest-row', onclick: () => switchTab('events') }, h('span', { class: 'hud-quest-icon' }, '🎁'), h('span', null, h('b', null, def.title), h('small', null, `${st!.progress} / ${def.target}`)))) : [h('div', { class: 'hud-quest-empty' }, 'Новых заданий нет')]));
  }
  const districtThresholds = [0, 12, 40, 90, 160];
  const districtLevel = state.district.level;
  const districtPrestige = state.district.prestige;
  const districtFrom = districtThresholds[Math.max(0, districtLevel - 1)] ?? 0;
  const districtTo = state.district.nextLevelAt;
  const districtProgress = districtTo === null
    ? 100
    : Math.max(0, Math.min(100, ((districtPrestige - districtFrom) / (districtTo - districtFrom)) * 100));
  prestige.replaceChildren(
    h('div', { class: 'hud-prestige-icon' }, '👑'),
    h('div', { class: 'hud-prestige-info' },
      h('b', null, `Престиж района · уровень ${districtLevel}`),
      h('strong', null, String(districtPrestige)),
      h('div', { class: 'hud-district-progress' }, h('i', { style: { width: `${districtProgress}%` } })),
      h('small', null, districtTo === null ? 'Максимальный уровень района' : `До уровня ${districtLevel + 1}: ${districtTo - districtPrestige} престижа`)
    ),
    h('button', { title: 'О престиже', onclick: () => toast('Престиж растёт от построенных и улучшенных зданий. Уровни района открывают новые возможности развития.', 'ok') }, 'i')
  );
  // считаем только строительные клетки (клетки на объектах двора в сетку не входят)
  const openCells = BUILDABLE_CELLS.length;
  const freeCount = Math.max(0, openCells - state.district.buildings.length * 4);
  free.replaceChildren(h('span', { class: 'hud-free-icon' }, '🏘️'), h('div', null, h('b', null, 'Свободных клеток'), h('strong', null, `${freeCount} из ${openCells}`)));
  gang.replaceChildren(h('span', { class: 'hud-gang-people' }, '👥'), h('b', null, state.gang ? `${state.gang.emblem} ${state.gang.name}` : 'Создайте свою банду!'), h('span', { class: 'hud-gang-arrow' }, '❯'));
  gang.classList.toggle('has-gang', !!state.gang);
}

// Кнопка обучающей панели: ведёт к нужному действию (сервер всё равно проверяет факты сам)
function tutorialGo() {
  const t = state.tutorial;
  const d = state.district;
  if (!t || t.done || !d) return;
  const def = TUTORIAL_STAGES[t.stage - 1];
  closeSheet(false);
  if (def.kind === 'build') {
    const busy = new Set(d.buildings.map((b) => b.cell));
    const candidates = BUILDABLE_CELLS.filter((c) =>
      isBuildableCell(c) && canPlaceBuildingAt(c, d.purchasedCells, [...busy]),
    );
    // Авторазмещение не ставит новые здания вплотную: выбираем точку,
    // максимально удалённую от уже построенных. Первое здание — ближе к центру двора.
    const center = (LIMITS.GRID_SIZE - 1) / 2;
    const spreadScore = (cell: number) => {
      const row = Math.floor(cell / LIMITS.GRID_SIZE);
      const col = cell % LIMITS.GRID_SIZE;
      if (!d.buildings.length) return -((row + 0.5 - center) ** 2 + (col + 0.5 - center) ** 2);
      return Math.min(...d.buildings.map((b) => {
        const br = Math.floor(b.cell / LIMITS.GRID_SIZE);
        const bc = b.cell % LIMITS.GRID_SIZE;
        return (row - br) ** 2 + (col - bc) ** 2;
      }));
    };
    const cell = candidates.sort((a, b) => spreadScore(b) - spreadScore(a))[0];
    if (cell === undefined) {
      toast('На площадке пока нет свободного места для здания.');
      return;
    }
    selectedCell = cell;
    yard.select(cell);
    renderSheet();
    return;
  }
  const b = d.buildings.find((x) => x.type === def.building && x.level >= 1);
  if (!b) return;
  selectedCell = b.cell;
  yard.select(b.cell);
  if (Object.keys(b.pending).length) {
    void (async () => {
      const s = await act(() => api.collect(b.id, uid()));
      if (s) {
        setState(s);
        notifyCollected(s.collected ?? b.pending);
        refresh();
        refreshQuests();
      }
    })();
  } else {
    renderSheet();
    toast('Гараж ещё производит материалы — загляни через минуту.', 'ok');
  }
}

function renderTopbar() {
  clear(topbar);
  RESOURCES.forEach((r) => topbar.append(h('div', { class: 'res' }, h('span', { class: 'res-icon' }, RES_ICON[r]), h('b', null, state.resources[r].toLocaleString('ru-RU')), h('button', { class: 'res-plus', title: 'Открыть рынок', onclick: () => switchTab('market') }, '+'))));
  topbar.append(h('div', { class: 'hud-quick-actions' },
    h('button', { title: 'Почта', onclick: () => toast('Почта и уведомления будут подключены отдельным экраном.', 'ok') }, '✉'),
    h('button', { title: 'Настройки', onclick: () => toast('Настройки будут подключены отдельным экраном.', 'ok') }, '⚙'),
    h('button', { title: 'Меню', onclick: () => toast('Дополнительное меню пока не подключено.', 'ok') }, '☰')
  ));
}
function renderNav() {
  clear(navEl);
  const claimable = questStates.some((s) => s.completed && !s.claimed);
  NAV.forEach(([id, icon, label]) => navEl.append(h('button', { class: tab === id ? 'active' : '', onclick: () => switchTab(id) }, h('span', null, icon), label, id === 'events' && claimable ? h('i', { class: 'dot' }) : null)));
}

function switchTab(t: Tab) {
  if (rival && !(t === 'yard' && tab !== 'yard')) exitRival();
  tab = t;
  renderNav();
  const isYard = t === 'yard';
  root.classList.toggle('concept-screen-active', isYard && !conceptQaMode);
  // HUD двора не должен перекрывать самостоятельные экраны меню.
  root.querySelector('.main')?.classList.toggle('is-yard', isYard);
  // не display:none — иначе Phaser теряет размер холста (0x0) и двор пропадает после смены вкладки
  yardEl.classList.toggle('ghost', !isYard);
  updateTitle();
  viewEl.classList.toggle('hidden', isYard);
  if (isYard) {
    yard.resize();
    yard.redraw();
    renderSheet();
  } else {
    closeSheet(false);
    renderView();
  }
}

function updateTitle() {
  const v = currentView();
  yardTitle.textContent = v && !rival ? `${v.emblem} ${v.name} · ур.${v.districtLevel}` : '';
  yardTitle.classList.toggle('hidden', tab !== 'yard' || !!rival);
}

function refresh() {
  updateTitle();
  renderTopbar();
  renderHudPanels();
  renderNav();
  yard.redraw();
  if (tab === 'yard') renderSheet();
  else renderView();
  updateProductionUi();
}

/** Обновляет «Накоплено», полоску и таймер заполнения на открытой панели и кнопку «Собрать всё» */
function updateProductionUi() {
  const find = (id: string | undefined) =>
    state.district?.buildings.find((x) => x.id === Number(id));
  sheetEl?.querySelectorAll<HTMLElement>('[data-pending]').forEach((el) => {
    const b = find(el.dataset.pending);
    if (b) el.textContent = costText(calcPending(b));
  });
  sheetEl?.querySelectorAll<HTMLElement>('[data-fill]').forEach((el) => {
    const b = find(el.dataset.fill);
    const f = b ? (calcFill(b) ?? 0) : 0;
    el.style.width = `${Math.round(f * 100)}%`;
    el.style.background = f >= 1 ? 'var(--bad)' : f >= 0.75 ? '#ffb703' : 'var(--ok)';
  });
  sheetEl?.querySelectorAll<HTMLElement>('[data-full]').forEach((el) => {
    const b = find(el.dataset.full);
    const ms = b ? msToFull(b) : null;
    el.textContent =
      ms === null
        ? ''
        : ms <= 0
          ? '⛔ Хранилище полно — производство стоит, заберите ресурсы'
          : `⏱ ${hoursText(ms)}`;
  });
  if (collectAllBtn) {
    const total = totalPending();
    const any = Object.keys(total).length > 0;
    collectAllBtn.disabled = !any;
    collectAllBtn.textContent = any ? `Собрать всё: ${costText(total)}` : 'Собрать всё';
    const anyFull = (state.district?.buildings ?? []).some((b) => (calcFill(b) ?? 0) >= 1);
    collectAllBtn.classList.toggle('alert', anyFull);
    collectAllBtn.classList.toggle('hidden', tab !== 'yard' || !!rival || !state.district || !any);
  }
}

// ---------- уведомления ----------
function notifyCollected(c: Cost) {
  toast(Object.keys(c).length ? `Собрано: ${costText(c)}` : 'Нечего собирать', 'ok');
}

/** Уведомить один раз, когда хранилище здания заполнилось (пока игрок в игре — и сразу при входе) */
const notifiedFull = new Set<number>();
function watchFullStorages() {
  const fresh: BuildingDTO[] = [];
  for (const b of state.district?.buildings ?? []) {
    const full = (calcFill(b) ?? 0) >= 1;
    if (full && !notifiedFull.has(b.id)) {
      notifiedFull.add(b.id);
      fresh.push(b);
    } else if (!full) notifiedFull.delete(b.id);
  }
  if (!fresh.length) return;
  toast(
    fresh.length === 1
      ? `${BUILDING_BY_ID[fresh[0].type].name}: хранилище заполнено`
      : `Хранилища заполнены: ${fresh.length} зд. — пора собирать`,
  );
}

async function doCollectAll() {
  const s = await act(() => api.collectAll(uid()));
  if (s) {
    setState(s);
    notifyCollected(s.collected ?? {});
    refresh();
    refreshQuests();
  }
}

let lastFinishCheck = 0;
function onTick() {
  // счётчики таймеров на панели
  sheetEl?.querySelectorAll<HTMLElement>('[data-finish]').forEach((el) => {
    const left = Math.max(0, Math.ceil((Date.parse(el.dataset.finish!) - now()) / 1000));
    el.textContent = `⏳ ${fmtTime(left)}`;
  });
  updateProductionUi();
  watchFullStorages();
  // стройка завершилась → подтянуть состояние
  const due = state.district?.buildings.some(
    (b) => b.buildFinishAt && Date.parse(b.buildFinishAt) <= now(),
  );
  if (due && now() - lastFinishCheck > 3000) {
    lastFinishCheck = now();
    api
      .state()
      .then((s) => {
        setState(s);
        refresh();
      })
      .catch(() => {});
  }
}

// ---------- Двор: панель клетки ----------
function closeSheet(clearSel = true) {
  sheetEl?.remove();
  sheetEl = null;
  if (clearSel) {
    selectedCell = null;
    yard?.clearSelection();
  }
}

function renderSheet() {
  sheetEl?.remove();
  sheetEl = null;
  let content: HTMLElement | null = null;
  if (rival) {
    if (selectedCell !== null) content = rivalBuildingCard(selectedCell);
    else if (rivalInfoOpen) content = rivalInfoCard(rival);
  } else if (selectedCell !== null && state.district) {
    const cell = selectedCell;
    const b = state.district.buildings.find((x) => x.cell === cell);
    if (b) content = buildingCard(b);
    else if (!cellUnlocked(cell, state.district.purchasedCells)) content = lockedCellCard(cell);
    else content = buildMenu(cell);
  }
  if (!content) return;
  sheetEl = h(
    'div',
    { class: 'sheet' },
    h('button', { class: 'close', onclick: () => closeSheet() }, '✕'),
    content,
  );
  document.querySelector('.main')!.append(sheetEl);
}

// Закрытая клетка двора: покупка за рубли (цену и допустимость заново проверяет сервер)
function lockedCellCard(cell: number) {
  const d = state.district!;
  const box = h('div', null, h('h3', null, '🔒 Участок закрыт'));
  const price = d.nextCellPrice;
  if (!canBuyCell(cell, d.purchasedCells) || !price) {
    box.append(
      h(
        'div',
        { class: 'muted' },
        'Двор расширяется от центра: сначала купите участок рядом с уже открытым.',
      ),
    );
    return box;
  }
  const afford = canAfford(price);
  box.append(
    h('div', { class: 'muted' }, 'Купите участок, чтобы строить на нём здания.'),
    h('div', { class: 'small', style: { margin: '8px 0' } }, `Цена: ${costText(price)}`),
    h(
      'button',
      {
        class: 'btn',
        disabled: !afford,
        onclick: async () => {
          const s = await act(() => api.unlockCell(cell, uid()));
          if (s) {
            setState(s);
            toast('Участок открыт — можно строить!', 'ok');
            refresh();
          }
        },
      },
      afford ? `Купить за ${costText(price)}` : 'Не хватает рублей',
    ),
  );
  return box;
}

// ---------- вид двора (свой или чужой) ----------
function currentView(): YardView | null {
  if (rival) {
    const d = rival.district;
    return {
      name: d.name,
      emblem: d.emblem,
      color: d.color,
      districtLevel: d.level,
      purchasedCells: d.purchasedCells,
      cellPrice: null, // чужой двор не покупаем
      buildings: d.buildings.map((b) => ({
        cell: b.cell,
        type: b.type,
        level: b.level,
        finishAt: null,
        targetLevel: b.targetLevel,
        hasPending: false,
        // чужая стройка: «идёт стройка» без точного таймера
        ...(b.underConstruction
          ? { finishAt: new Date(Date.now() + 3_600_000).toISOString(), hideTimer: true }
          : {}),
      })),
    };
  }
  const d = state?.district;
  if (!d) return null;
  return {
    name: d.name,
    emblem: d.emblem,
    color: d.color,
    districtLevel: d.level,
    purchasedCells: d.purchasedCells,
    cellPrice: d.nextCellPrice?.rubles ?? null,
    buildings: d.buildings.map((b) => ({
      cell: b.cell,
      type: b.type,
      level: b.level,
      finishAt: b.buildFinishAt,
      targetLevel: b.buildTargetLevel,
      hasPending: Object.keys(calcPending(b)).length > 0,
      fill: calcFill(b),
    })),
  };
}

// ---------- просмотр соперника ----------
let rival: RivalDTO | null = null;
let rivalBar: HTMLElement | null = null;
let rivalInfoOpen = false;

async function openRival(districtId: number) {
  const r = await act(() => api.rival(districtId));
  if (!r) return;
  rival = r;
  rivalInfoOpen = false; // сначала показываем карту, подробности — по кнопке «Инфо»
  selectedCell = null;
  switchTab('yard');
  renderRivalBar();
  renderSheet();
}

function exitRival() {
  if (!rival) return;
  rival = null;
  rivalBar?.remove();
  rivalBar = null;
  rivalInfoOpen = false;
  selectedCell = null;
  yard?.clearSelection();
}

function renderRivalBar() {
  rivalBar?.remove();
  if (!rival) return;
  rivalBar = h(
    'div',
    { class: 'rivalbar' },
    h(
      'button',
      {
        class: 'btn small secondary',
        onclick: () => {
          exitRival();
          switchTab('gang');
        },
      },
      '← Назад',
    ),
    h(
      'div',
      { class: 'grow small' },
      `👁 ${rival.district.emblem} ${rival.district.name} · #${rival.district.rank}`,
    ),
    h(
      'button',
      {
        class: 'btn small',
        onclick: () => {
          selectedCell = null;
          yard.clearSelection();
          rivalInfoOpen = !rivalInfoOpen;
          renderSheet();
        },
      },
      'ℹ️ Инфо',
    ),
  );
  document.querySelector('.main')!.append(rivalBar);
}

function rivalInfoCard(r: RivalDTO) {
  const d = r.district;
  const box = h('div');
  box.append(
    h(
      'div',
      { class: 'row', style: { marginBottom: '8px' } },
      h('div', { class: 'big-emblem' }, d.emblem),
      h(
        'div',
        { class: 'grow' },
        h('h3', { style: { margin: 0 } }, d.name),
        h('div', { class: 'small muted' }, `Игрок: ${r.player.name} · ур.${r.player.level}`),
      ),
    ),
    h(
      'div',
      { class: 'card' },
      h('b', null, `🏘 Район · место #${d.rank}`),
      h(
        'div',
        { class: 'small muted' },
        `Уровень ${d.level} · престиж ${d.prestige} · зданий: ${d.buildings.length}`,
      ),
    ),
  );
  if (r.gang) {
    box.append(
      h(
        'div',
        { class: 'card' },
        h('b', null, `${r.gang.emblem} ${r.gang.name} · место #${r.gang.rank}`),
        h('div', { class: 'small muted' }, r.gang.motto ? `«${r.gang.motto}»` : 'Без девиза'),
        h(
          'div',
          { class: 'small muted' },
          `Уровень банды ${r.gang.level} · авторитет ⭐ ${r.gang.authority}`,
        ),
      ),
    );
  }
  box.append(
    h(
      'div',
      { class: 'card' },
      h('b', null, 'Достижения'),
      h(
        'div',
        { style: { marginTop: '6px' } },
        ...ACHIEVEMENTS.map((a) =>
          h(
            'span',
            { class: `ach ${r.player.achievements.includes(a.id) ? '' : 'off'}` },
            `${a.icon} ${a.title}`,
          ),
        ),
      ),
    ),
    h('div', { class: 'small muted' }, 'Нажмите на здание на карте, чтобы посмотреть подробности.'),
  );
  return box;
}

function rivalBuildingCard(cell: number) {
  const b = rival?.district.buildings.find((x) => x.cell === cell);
  if (!b) return h('div', { class: 'muted' }, 'Здесь пока пусто.');
  const def = BUILDING_BY_ID[b.type];
  return h(
    'div',
    null,
    h(
      'div',
      { class: 'row' },
      h('div', { class: 'big-emblem' }, def.icon),
      h(
        'div',
        { class: 'grow' },
        h('h3', { style: { margin: 0 } }, def.name),
        h('div', { class: 'small muted' }, def.description),
      ),
    ),
    h(
      'div',
      { class: 'card', style: { marginTop: '8px' } },
      b.underConstruction
        ? `🚧 ${b.level < 1 ? 'Строится' : `Улучшается до ур.${b.targetLevel}`}`
        : `Уровень ${b.level} из ${maxLevelOf(def)}`,
      h(
        'div',
        { class: 'small muted' },
        `Даёт району престиж: ${buildingPrestige(def, Math.max(1, b.level))}`,
      ),
    ),
  );
}

function autoBuildCell(): number | undefined {
  const d = state.district;
  if (!d) return undefined;
  const occupied = d.buildings.map((b) => b.cell);
  const candidates = BUILDABLE_CELLS.filter((c) =>
    isBuildableCell(c) && canPlaceBuildingAt(c, d.purchasedCells, occupied),
  );
  const center = (LIMITS.GRID_SIZE - 1) / 2;
  const score = (cell: number) => {
    const row = Math.floor(cell / LIMITS.GRID_SIZE);
    const col = cell % LIMITS.GRID_SIZE;
    if (!d.buildings.length) return -((row + 0.5 - center) ** 2 + (col + 0.5 - center) ** 2);
    return Math.min(...d.buildings.map((b) => {
      const br = Math.floor(b.cell / LIMITS.GRID_SIZE);
      const bc = b.cell % LIMITS.GRID_SIZE;
      return (row - br) ** 2 + (col - bc) ** 2;
    }));
  };
  return candidates.sort((a, b) => score(b) - score(a))[0];
}

function buildMenu(cell: number) {
  const box = h('div');
  box.append(h('h3', null, 'Построить'));
  box.append(h('div', { class: 'small muted' }, 'Место для здания выберется автоматически — вручную ставить его по клеткам не нужно.'));
  const tut = state.tutorial;
  const focus = tut && !tut.done ? TUTORIAL_STAGES[tut.stage - 1] : null;
  const focusId = focus?.kind === 'build' ? focus.building : null;
  // в обучении нужное здание — первым в списке
  [...BUILDINGS].sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId)).forEach((def) => {
    const cost = buildCost(def, 1);
    const tutLocked = !!tut && !tutorialAllowsBuild(def.id, tut.stage);
    const reason = tutLocked ? 'Откроется по ходу обучения' : requirementReason(def, 1);
    const afford = canAfford(cost);
    const disabled = !!reason || !afford;
    box.append(
      h(
        'div',
        { class: `opt ${reason ? 'locked' : ''} ${def.id === focusId ? 'tut' : ''}` },
        h('div', { class: 'ic' }, def.icon),
        h(
          'div',
          { class: 'grow' },
          h('b', null, def.name),
          def.id === focusId ? h('div', { class: 'small tut-flag' }, '👉 Нужно для текущего задания') : null,
          h('div', { class: 'small muted' }, def.description),
          h('div', { class: 'small' }, `${costText(cost)} · ⏳${fmtTime(buildTime(def, 1))}`),
          h(
            'div',
            { class: 'small muted' },
            `${isProducer(def) ? `Даёт: ${costText(productionPerHour(def, 1))}/ч, лимит ${costText(storageCapacity(def, 1))}` : 'Не производит'} · престиж района +${buildingPrestige(def, 1)} · макс. ур.${maxLevelOf(def)}`,
          ),
          reason ? h('div', { class: 'small', style: { color: 'var(--bad)' } }, reason) : null,
        ),
        h(
          'button',
          {
            class: 'btn small',
            disabled,
            onclick: async () => {
              const targetCell = autoBuildCell();
              if (targetCell === undefined) {
                toast('Во дворе пока нет свободного места для здания.');
                return;
              }
              selectedCell = targetCell;
              yard.select(targetCell);
              const s = await act(() => api.build(targetCell, def.id, uid()));
              if (s) {
                setState(s);
                showBuildStarted(def.name, false);
                refresh();
                refreshQuests();
              }
            },
          },
          'Построить',
        ),
      ),
    );
  });
  return box;
}

function buildingCard(b: BuildingDTO) {
  const def = BUILDING_BY_ID[b.type];
  const box = h('div');
  box.append(
    h(
      'div',
      { class: 'row', style: { marginBottom: '8px' } },
      h('div', { class: 'big-emblem' }, def.icon),
      h(
        'div',
        { class: 'grow' },
        h('h3', { style: { margin: 0 } }, def.name),
        h('div', { class: 'small muted' }, def.description),
      ),
    ),
  );

  if (b.buildFinishAt) {
    box.append(
      h(
        'div',
        { class: 'card' },
        h(
          'div',
          null,
          `🚧 ${b.buildTargetLevel && b.buildTargetLevel > 1 ? 'Улучшение до' : 'Строится, ур.'} ${b.buildTargetLevel}`,
        ),
        h('b', { 'data-finish': b.buildFinishAt }, '⏳'),
      ),
    );
    return box;
  }

  const pend = calcPending(b);
  const has = Object.keys(pend).length > 0;
  const producer = isProducer(def);
  box.append(
    h(
      'div',
      { class: 'card' },
      h(
        'div',
        { class: 'small muted' },
        producer
          ? `Уровень ${b.level} из ${maxLevelOf(def)} · производит ${costText(b.perHour)}/ч · лимит ${costText(b.capacity)}`
          : `Уровень ${b.level} из ${maxLevelOf(def)} · ресурсы не производит (даёт престиж району)`,
      ),
      producer
        ? h(
            'div',
            null,
            h(
              'div',
              { style: { margin: '6px 0' } },
              'Накоплено: ',
              h('b', { 'data-pending': b.id }, costText(pend)),
            ),
            h('div', { class: 'bar' }, h('i', { 'data-fill': b.id })),
            h(
              'div',
              { class: 'small muted', 'data-full': b.id, style: { margin: '4px 0 6px' } },
              '',
            ),
            h(
              'button',
              {
                class: 'btn',
                style: { width: '100%' },
                disabled: !has,
                onclick: async () => {
                  const s = await act(() => api.collect(b.id, uid()));
                  if (s) {
                    setState(s);
                    notifyCollected(s.collected ?? pend);
                    refresh();
                    refreshQuests();
                  }
                },
              },
              'Забрать',
            ),
          )
        : null,
    ),
  );
  updateProductionUi();

  if (b.level < maxLevelOf(def)) {
    const target = b.level + 1;
    const cost = buildCost(def, target);
    const reason = requirementReason(def, target);
    box.append(
      h(
        'div',
        { class: 'card' },
        h('div', null, `Улучшить до ур.${target}`),
        h('div', { class: 'small muted' }, target === 2 ? 'Внешний вид: обновлённая крыша и детали фасада' : 'Внешний вид: дополнительная надстройка, окна и отделка'),
        h(
          'div',
          { class: 'small muted' },
          `${costText(cost)} · ⏳${fmtTime(buildTime(def, target))}`,
        ),
        h(
          'div',
          { class: 'small muted' },
          `Станет: ${isProducer(def) ? `${costText(productionPerHour(def, target))}/ч, лимит ${costText(storageCapacity(def, target, hqMult()))}` : 'ресурсы не производит'} · престиж района ${buildingPrestige(def, b.level)} → ${buildingPrestige(def, target)}`,
        ),
        reason ? h('div', { class: 'small', style: { color: 'var(--bad)' } }, reason) : null,
        h(
          'button',
          {
            class: 'btn secondary',
            style: { width: '100%', marginTop: '6px' },
            disabled: !!reason || !canAfford(cost),
            onclick: async () => {
              const s = await act(() => api.upgrade(b.id, uid()));
              if (s) {
                setState(s);
                showBuildStarted(def.name, true);
                refresh();
                refreshQuests();
              }
            },
          },
          target === 2 ? 'Улучшить · внешний вид II' : 'Улучшить · внешний вид III',
        ),
      ),
    );
  } else {
    box.append(h('div', { class: 'muted small' }, 'Максимальный уровень'));
  }
  return box;
}


/** Tasks 32-40: lightweight, accessible feedback for core district actions. */
function showBuildStarted(name: string, upgrade: boolean) {
  const layer = h('div', { class: 'yard-action-fx yard-action-fx--build', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'yard-action-fx__icon' }, '🚧'),
    h('b', null, upgrade ? 'УЛУЧШЕНИЕ НАЧАЛОСЬ' : 'СТРОИТЕЛЬСТВО НАЧАЛОСЬ'),
    h('span', null, name),
  );
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 1700);
}
/** Keep reward/completion overlays from stacking over each other on small screens. */
function clearGameCelebrations() {
  document.querySelectorAll('.yard-action-fx--ready, .district-unlock, .reward-celebration').forEach((node) => node.remove());
}

function showBuildingReady(type: string, level: number, upgrade: boolean) {
  clearGameCelebrations();
  const def = BUILDING_BY_ID[type];
  const layer = h('div', { class: 'yard-action-fx yard-action-fx--ready', role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'yard-action-fx__icon' }, def?.icon ?? '🏠'),
    h('span', null, `${upgrade ? 'Улучшение завершено' : 'Построено'}: ${def?.name ?? 'Здание'} · ур. ${level}`),
  );
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 2300);
}

/** Task 31: highlight newly available district features after a confirmed level increase. */
function showDistrictUnlocks(level: number) {
  clearGameCelebrations();
  const detail = level === 2
    ? 'Территория района расширена до 6×6 клеток.'
    : level === 3
      ? 'Территория района расширена до 8×8 клеток.'
      : 'Район стал престижнее. Продолжай развитие и открывай новые возможности.';
  const overlay = h('div', { class: 'district-unlock', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'district-unlock__glow' }),
    h('div', { class: 'district-unlock__badge' }, '⭐'),
    h('div', { class: 'district-unlock__eyebrow' }, 'НОВЫЕ ВОЗМОЖНОСТИ'),
    h('div', { class: 'district-unlock__title' }, `УРОВЕНЬ РАЙОНА ${level}`),
    h('div', { class: 'district-unlock__detail' }, detail),
  );
  document.body.append(overlay);
  setTimeout(() => overlay.remove(), 2600);
}

/** Task 30: short visual reward celebration after server-confirmed quest claim. */
function showRewardCelebration(reward: Cost, xp: number) {
  clearGameCelebrations();
  const layer = h('div', { class: 'reward-celebration', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'reward-celebration__halo' }),
    h('div', { class: 'reward-celebration__title' }, 'ЗАДАНИЕ ВЫПОЛНЕНО!'),
    h('div', { class: 'reward-celebration__items' }, `${costText(reward)}  ·  ⭐ +${xp} опыта`),
    ...Array.from({ length: 12 }, (_, i) => h('i', { class: 'reward-celebration__spark', style: { '--spark-angle': `${i * 30}deg`, '--spark-delay': `${(i % 4) * 35}ms` } })),
  );
  root.append(layer);
  window.setTimeout(() => layer.remove(), 1900);
}

function refreshQuests() {
  api
    .quests()
    .then((q) => {
      questDefs = q.defs;
      questStates = q.states;
      renderNav();
      renderHudPanels();
      if (tab === 'events') renderView();
    })
    .catch(() => {});
}

// ---------- прочие вкладки ----------
function renderView() {
  clear(viewEl);
  stopChat();
  viewEl.style.padding = '14px 12px 20px';
  if (tab === 'gang') return viewGang();
  if (tab === 'events') return viewEvents();
  if (tab === 'market') return viewMarket();
  if (tab === 'profile') return viewProfile();
}

let lbType: 'districts' | 'gangs' = 'districts';
const bar = (value: number, from: number, to: number | null) =>
  h(
    'div',
    null,
    h(
      'div',
      { class: 'bar', style: { marginTop: '6px' } },
      h('i', {
        style: {
          width: `${to === null ? 100 : Math.min(100, ((value - from) / (to - from)) * 100)}%`,
        },
      }),
    ),
    h(
      'div',
      { class: 'small muted' },
      to === null ? 'Максимальный уровень' : `До следующего уровня: ${to - value}`,
    ),
  );

function viewGang() {
  if (!state.gang) {
    viewEl.append(h('div', { class: 'card' }, h('h2', null, '🤝 Твоя банда'), h('p', { class: 'muted' }, 'У каждого района своя самостоятельная банда. Создай свою, чтобы участвовать в соревнованиях.'), h('button', { class: 'btn', style: { width: '100%' }, onclick: () => renderGangCreator() }, 'Создать банду')));
    return;
  }
  const g = state.gang;
  const d = state.district!;
  const prevGang = [0, 60, 200, 500, 1000].filter((t) => t <= g.authority).pop() ?? 0;
  const prevDist = [0, 12, 40, 90, 160].filter((t) => t <= d.prestige).pop() ?? 0;
  viewEl.append(
    h(
      'div',
      { class: 'card' },
      h(
        'div',
        { class: 'row' },
        h('div', { class: 'big-emblem' }, g.emblem),
        h(
          'div',
          { class: 'grow' },
          h('h2', { style: { margin: 0 } }, g.name),
          h('div', { class: 'muted' }, g.motto ? `«${g.motto}»` : 'Без девиза'),
        ),
      ),
      h(
        'div',
        { class: 'row', style: { marginTop: '10px' } },
        h(
          'div',
          { class: 'grow' },
          h('div', { class: 'small muted' }, 'Уровень банды'),
          h('b', null, g.level),
        ),
        h(
          'div',
          { class: 'grow' },
          h('div', { class: 'small muted' }, 'Авторитет банды'),
          h('b', null, `⭐ ${g.authority}`),
        ),
      ),
      bar(g.authority, prevGang, g.nextLevelAt),
      h(
        'div',
        { class: 'small muted', style: { marginTop: '4px' } },
        'Авторитет приносят штаб, лавочки, спортплощадки, качалки, клуб и задания.',
      ),
    ),
    h(
      'div',
      { class: 'card' },
      h(
        'div',
        { class: 'row' },
        h('div', { class: 'big-emblem' }, d.emblem),
        h(
          'div',
          { class: 'grow' },
          h('b', null, `Район «${d.name}»`),
          h(
            'div',
            { class: 'small muted' },
            `Уровень района ${d.level} · престиж 🏘 ${d.prestige} · зданий: ${d.buildings.length}`,
          ),
        ),
      ),
      bar(d.prestige, prevDist, d.nextLevelAt),
      h(
        'div',
        { class: 'small muted', style: { marginTop: '4px' } },
        'Престиж растёт от построенных и улучшенных зданий.',
      ),
    ),
  );

  const tabs = h('div', { class: 'tabs' });
  const list = h('div');
  const mk = (t: 'districts' | 'gangs', label: string) =>
    h(
      'button',
      {
        class: lbType === t ? 'active' : '',
        onclick: () => {
          lbType = t;
          renderView();
        },
      },
      label,
    );
  tabs.append(mk('districts', 'Районы (престиж)'), mk('gangs', 'Банды (авторитет)'));

  const search = h('input', { placeholder: '🔍 Найти район или банду', maxLength: 30 });
  let timer: number | undefined;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      const q = search.value.trim();
      if (q.length < 2) return loadBoard();
      api
        .searchRivals(q)
        .then((rows) => drawRows(rows, `Найдено: ${rows.length}`, true))
        .catch((e) => toast(e.message));
    }, 300);
  });

  viewEl.append(
    h('h3', null, '🏆 Рейтинг'),
    tabs,
    search,
    h('div', { style: { height: '8px' } }),
    list,
  );

  const unit = () => (lbType === 'gangs' ? '⭐' : '🏘');
  const row = (r: LeaderboardRow, showScoreOfDistrict = false) =>
    h(
      'div',
      {
        class: `lb ${r.isMe ? 'me' : ''}`,
        style: { cursor: r.isMe ? 'default' : 'pointer' },
        onclick: () => {
          if (!r.isMe) openRival(r.districtId);
        },
      },
      h('div', { class: 'rk' }, r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank),
      h('div', null, r.emblem),
      h('div', { class: 'grow' }, r.name),
      h('b', null, `${showScoreOfDistrict ? '🏘' : unit()} ${r.score}`),
      r.isMe ? null : h('span', { class: 'muted' }, '›'),
    );
  const drawRows = (rows: LeaderboardRow[], head: string, searchMode = false) => {
    clear(list);
    list.append(h('div', { class: 'small muted', style: { marginBottom: '6px' } }, head));
    if (!rows.length) list.append(h('div', { class: 'muted' }, 'Ничего не найдено'));
    rows.forEach((r) => list.append(row(r, searchMode)));
  };
  const loadBoard = () => {
    list.append(h('div', { class: 'muted' }, 'Загрузка…'));
    api
      .leaderboard(lbType)
      .then((lb) => {
        clear(list);
        if (lb.me)
          list.append(
            h(
              'div',
              { class: 'small muted', style: { marginBottom: '6px' } },
              `Ваша позиция: #${lb.me.rank} · нажмите на соперника, чтобы заглянуть к нему во двор`,
            ),
          );
        if (!lb.top.length) list.append(h('div', { class: 'muted' }, 'Пока пусто'));
        lb.top.forEach((r) => list.append(row(r)));
        if (lb.me && lb.me.rank > LIMITS.LEADERBOARD_SIZE)
          list.append(
            h('div', { class: 'muted small', style: { textAlign: 'center' } }, '…'),
            row(lb.me),
          );
      })
      .catch((e) => {
        clear(list);
        list.append(h('div', { class: 'err' }, e.message));
      });
  };
  loadBoard();
}

let eventsSub: 'quests' | 'chat' = 'quests';
function viewEvents() {
  const tabs = h(
    'div',
    { class: 'tabs' },
    h(
      'button',
      {
        class: eventsSub === 'quests' ? 'active' : '',
        onclick: () => {
          eventsSub = 'quests';
          renderView();
        },
      },
      '🎯 Задания',
    ),
    h(
      'button',
      {
        class: eventsSub === 'chat' ? 'active' : '',
        onclick: () => {
          eventsSub = 'chat';
          renderView();
        },
      },
      '💬 Чат',
    ),
  );
  viewEl.append(tabs);
  if (eventsSub === 'chat') return viewChat();

  const wrap = h('div');
  viewEl.append(wrap);
  const draw = () => {
    clear(wrap);
    const section = (kind: 'tutorial' | 'daily', title: string) => {
      wrap.append(h('h3', null, title));
      questDefs
        .filter((q) => q.kind === kind && q.metric !== 'tutorial')
        .forEach((q) => {
          const s = questStates.find((x) => x.id === q.id);
          const p = s?.progress ?? 0;
          wrap.append(
            h(
              'div',
              { class: 'card' },
              h(
                'div',
                { class: 'row' },
                h(
                  'div',
                  { class: 'grow' },
                  h('b', null, q.title),
                  h(
                    'div',
                    { class: 'small muted' },
                    `Награда: ${costText(q.reward)} · ${q.xp} опыта`,
                  ),
                ),
                s?.claimed
                  ? h('span', { class: 'muted' }, '✅')
                  : h(
                      'button',
                      {
                        class: 'btn small',
                        disabled: !s?.completed,
                        onclick: async () => {
                          const r = await act(() => api.claim(q.id, uid()));
                          if (r) {
                            setState(r.state);
                            questStates = r.states;
                            refresh();
                            showRewardCelebration(q.reward, q.xp);
                            toast('Награда получена!', 'ok');
                          }
                        },
                      },
                      'Забрать',
                    ),
              ),
              h(
                'div',
                { class: 'bar', style: { marginTop: '8px' } },
                h('i', { style: { width: `${Math.min(100, (p / q.target) * 100)}%` } }),
              ),
              h('div', { class: 'small muted' }, `${p} / ${q.target}`),
            ),
          );
        });
    };
    section('tutorial', 'Обучение');
    section('daily', 'Ежедневные');
  };
  draw();
  api
    .quests()
    .then((q) => {
      questDefs = q.defs;
      questStates = q.states;
      renderNav();
      draw();
    })
    .catch(() => {});
}

// ---------- чат ----------
let ws: WebSocket | null = null;
let wsStop = false;
function stopChat() {
  wsStop = true;
  ws?.close();
  ws = null;
}

function viewChat() {
  viewEl.style.padding = '10px 12px 0';
  const msgs = h('div', { class: 'msgs' });
  const input = h('input', { placeholder: 'Сообщение…', maxLength: LIMITS.CHAT_MSG_MAX });
  const status = h('div', { class: 'small muted' }, 'Подключение…');
  const send = () => {
    const text = input.value.trim();
    if (!text || !ws || ws.readyState !== 1) return;
    ws.send(JSON.stringify({ text }));
    input.value = '';
  };
  input.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') send();
  });
  const chat = h(
    'div',
    { class: 'chat', style: { height: 'calc(100% - 52px)' } },
    status,
    msgs,
    h(
      'div',
      { class: 'row', style: { padding: '8px 0' } },
      input,
      h('button', { class: 'btn', onclick: send }, '➤'),
    ),
  );
  viewEl.append(chat);

  const add = (m: ChatMessageDTO) => {
    const time = new Date(m.ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    msgs.append(
      h(
        'div',
        { class: 'msg' },
        h('b', null, m.author),
        h('span', { class: 't' }, time),
        h('div', { class: 'x' }, m.text),
      ),
    );
    msgs.scrollTop = msgs.scrollHeight;
  };

  wsStop = false;
  const connect = async () => {
    if (wsStop) return;
    let url: string;
    try {
      url = await chatSocketUrl(); // одноразовый тикет, не токен сессии
    } catch {
      status.textContent = 'Переподключение…';
      if (!wsStop) setTimeout(connect, 3000);
      return;
    }
    if (wsStop) return;
    const sock = new WebSocket(url);
    ws = sock;
    sock.onopen = () => (status.textContent = 'В сети');
    sock.onmessage = (ev) => {
      const d = JSON.parse(ev.data);
      if (d.type === 'history') {
        clear(msgs);
        d.messages.forEach(add);
      } else if (d.type === 'message') add(d.message);
      else if (d.type === 'error') toast(d.message);
    };
    sock.onclose = () => {
      status.textContent = 'Переподключение…';
      if (!wsStop) setTimeout(connect, 2000);
    };
  };
  connect();
}

function viewMarket() {
  viewEl.append(
    h(
      'div',
      { class: 'card', style: { textAlign: 'center', padding: '30px 16px' } },
      h('div', { style: { fontSize: '48px' } }, '🛒'),
      h('h2', null, 'Рынок'),
      h(
        'div',
        { class: 'muted' },
        'Скоро здесь появится обмен ресурсами между игроками. Пока развивай район!',
      ),
    ),
  );
}

function viewProfile() {
  const p = state.player;
  const xpInto = p.xp % LIMITS.XP_PER_LEVEL;
  const nameBox = h('div', { class: 'row' });
  const showName = () => {
    clear(nameBox);
    nameBox.append(
      h('h2', { class: 'grow', style: { margin: 0 } }, p.name),
      h('button', { class: 'btn secondary small', onclick: editName }, '✏️'),
    );
  };
  const editName = () => {
    clear(nameBox);
    const inp = h('input', { value: p.name, maxLength: 24 });
    nameBox.append(
      inp,
      h(
        'button',
        {
          class: 'btn small',
          onclick: async () => {
            const s = await act(() => api.rename(inp.value));
            if (s) {
              setState(s);
              renderView();
            }
          },
        },
        'OK',
      ),
    );
  };
  showName();

  viewEl.append(
    h(
      'div',
      { class: 'card' },
      nameBox,
      h(
        'div',
        { class: 'row', style: { marginTop: '10px' } },
        h('b', null, `Уровень ${p.level}`),
        h('span', { class: 'muted small' }, `${xpInto} / ${LIMITS.XP_PER_LEVEL} опыта`),
      ),
      h(
        'div',
        { class: 'bar', style: { marginTop: '6px' } },
        h('i', { style: { width: `${(xpInto / LIMITS.XP_PER_LEVEL) * 100}%` } }),
      ),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', null, 'Достижения'),
      ...ACHIEVEMENTS.map((a) =>
        h(
          'span',
          { class: `ach ${p.achievements.includes(a.id) ? '' : 'off'}` },
          `${a.icon} ${a.title}`,
        ),
      ),
    ),
  );

  if (p.isAdmin) viewAdmin();
}

function viewAdmin() {
  const box = h('div', { class: 'card' }, h('h3', null, '🛠 Админка'));
  viewEl.append(box);
  const metrics = h('div', { class: 'small' }, 'Метрики…');
  const search = h('input', { placeholder: 'Поиск игрока (имя, район, tg id)' });
  const list = h('div');
  box.append(metrics, h('div', { style: { height: '8px' } }), search, list);

  api.admin
    .metrics()
    .then((m) => {
      clear(metrics);
      const fmt = (r: any) => (r.rate === null ? '—' : `${r.rate}% (${r.retained}/${r.cohort})`);
      metrics.append(
        h('div', null, `Игроков: ${m.users} · DAU: ${m.dau}`),
        h('div', null, `D1: ${fmt(m.d1)} · D7: ${fmt(m.d7)}`),
        h('div', { class: 'muted', style: { marginTop: '4px' } }, 'Воронка:'),
        ...m.funnel.map((f: any) => h('div', null, `${f.step}: ${f.users}`)),
      );
    })
    .catch((e) => (metrics.textContent = e.message));

  const load = () =>
    api.admin
      .players(search.value)
      .then((rows) => {
        clear(list);
        rows.forEach((r) =>
          list.append(
            h(
              'div',
              { class: 'opt', style: { flexWrap: 'wrap' } },
              h(
                'div',
                { class: 'grow' },
                h('b', null, `#${r.id} ${r.name}`),
                h(
                  'div',
                  { class: 'small muted' },
                  `${r.district ?? 'без района'} · ур.${r.level} · 💰${r.rubles} 🧱${r.materials} ⭐${r.authority}${r.banned ? ' · БАН' : ''}`,
                ),
              ),
              h(
                'button',
                {
                  class: 'btn small secondary',
                  onclick: async () => {
                    if (await act(() => api.admin.grant(r.id, 'rubles', 1000))) {
                      toast('+1000 💰', 'ok');
                      load();
                    }
                  },
                },
                '+1000💰',
              ),
              h(
                'button',
                {
                  class: `btn small ${r.banned ? 'secondary' : 'danger'}`,
                  onclick: async () => {
                    if (await act(() => api.admin.ban(r.id, !r.banned))) load();
                  },
                },
                r.banned ? 'Разбан' : 'Бан',
              ),
            ),
          ),
        );
      })
      .catch((e) => toast(e.message));
  search.addEventListener('input', () => {
    clearTimeout((search as any)._t);
    (search as any)._t = setTimeout(load, 300);
  });
  load();
}
