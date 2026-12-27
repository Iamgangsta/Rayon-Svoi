import Phaser from 'phaser';
import {
  BUILDING_BY_ID,
  LIMITS,
  buildTime,
  BUILDABLE_CELLS,
  YARD_BG,
  YARD_GRID,
  canBuyCell,
  canPlaceBuildingAt,
  buildingFootprintCells,
  isBuildableCell,
  maxLevelOf,
  unlockedCellSet,
} from '@rayon/shared';
import {
  BUILDING_SPRITES,
  SPRITE_ANCHOR,
  SPRITE_H,
  SPRITE_TILE_W,
  SPRITE_W,
} from './art/buildingSprites';

const N = LIMITS.GRID_SIZE;

/** Всё, что нужно сцене для рисования двора (свой район и чужой выглядят одинаково) */
export interface YardBuilding {
  cell: number;
  type: string;
  level: number;
  /** ISO — когда закончится стройка/улучшение */
  finishAt: string | null;
  targetLevel: number | null;
  hasPending: boolean;
  /** заполненность хранилища 0..1 (undefined — здание не производит) */
  fill?: number;
  /** чужая стройка: показываем «идёт стройка» без точного таймера */
  hideTimer?: boolean;
}
export interface YardView {
  name: string;
  emblem: string;
  color: string;
  districtLevel: number;
  /** Купленные клетки (стартовый центр 4x4 открыт всегда) */
  purchasedCells: number[];
  /** Цена следующей клетки в рублях; null — купить нельзя (всё открыто или чужой двор) */
  cellPrice: number | null;
  buildings: YardBuilding[];
}
export interface YardInspect {
  tw: number;
  ox: number;
  oy: number;
  zoom: number;
  dpr: number;
  canvas: { w: number; h: number };
  /** масштаб «cover» (px экрана на px фона) и прямоугольник фона на экране, CSS px холста */
  fit: number;
  bgCss: { x0: number; y0: number; x1: number; y1: number };
  /** центры всех клеток: мировые координаты и CSS-пиксели относительно холста */
  cells: {
    cell: number;
    world: { x: number; y: number };
    css: { x: number; y: number };
    /** что показано на клетке: открытая / доступна к покупке / закрытая / исключена (объект двора) */
    kind: 'open' | 'buyable' | 'locked' | 'excluded';
    occupied: boolean;
    lock: boolean;
    highlight: boolean;
    contour: boolean;
  }[];
  buildings: {
    cell: number;
    type: string;
    state: 'foundation' | 'building' | 'upgrading' | 'ready' | 'max';
    visible: boolean;
    anchor: { x: number; y: number };
    anchorCss: { x: number; y: number };
    width: number;
    height: number;
    depth: number;
    alpha: number;
    cropped: boolean;
  }[];
}
export interface YardHandlers {
  getView: () => YardView | null;
  now: () => number;
  onCell: (cell: number | null) => void;
}

type Pt = { x: number; y: number };

function mix(hex: string, f: number): number {
  const c = Phaser.Display.Color.HexStringToColor(hex);
  const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return Phaser.Display.Color.GetColor(cl(c.red * f), cl(c.green * f), cl(c.blue * f));
}
function rgb(n: number, f: number): number {
  const c = Phaser.Display.Color.IntegerToColor(n);
  const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return Phaser.Display.Color.GetColor(cl(c.red * f), cl(c.green * f), cl(c.blue * f));
}

/** Слои сцены: земля (0) < здания (DEPTH_BASE + экранный y) < полосы/значки (1400) < подписи (1500) < монеты (2000) */
const DEPTH_BASE = 100;
const DEPTH_FX = 1400;
/** До этой доли прогресса стройка с нуля — только фундамент и колья (здание ещё не появилось) */
const FOUNDATION_ONLY = 0.14;
/** Прозрачность пикселя спрайта, начиная с которой он считается «телом здания» при клике */
const HIT_ALPHA = 140;

export function fmtTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

class YardScene extends Phaser.Scene {
  private gfx!: Phaser.GameObjects.Graphics; // земля, плитки, декор, тени выделения (под зданиями)
  private fx!: Phaser.GameObjects.Graphics; // полосы, значки уровня, рамки (поверх зданий)
  private ambient!: Phaser.GameObjects.Graphics; // лёгкая атмосферная анимация: пылинки и пролетающие птицы
  private ambientLastDraw = 0; // ограничиваем частоту перерисовки атмосферного слоя ~8 FPS
  private reducedMotion = false; // системная настройка доступности: отключаем декоративное движение
  private sprites: Phaser.GameObjects.Image[] = []; // по одному на клетку: единственный источник картинки здания
  private scaf: Phaser.GameObjects.Graphics[] = []; // леса: стоят вровень со зданием своей клетки
  private coins: Phaser.GameObjects.Text[] = [];
  private tags: Phaser.GameObjects.Text[] = [];
  /** Короткие локальные эффекты перехода стройка/улучшение → готово; не сохраняются и не повторяются при перезаходе. */
  private buildingStates = new Map<number, { type: string; level: number; finishAt: string | null }>();
  private completionFx = new Map<number, number>(); // cell → время запуска эффекта (Phaser clock ms)
  /** Отслеживание доступного сбора и короткие локальные эффекты после сбора. */
  private pendingStates = new Map<number, boolean>();
  private collectFx = new Map<number, number>(); // cell → время сбора (Phaser clock ms)
  private coinBase: (Pt | null)[] = [];
  private openSet = new Set<number>(); // открытые строительные клетки
  private buyableSet = new Set<number>(); // закрытые строительные клетки, которые можно купить
  private occupiedSet = new Set<number>(); // клетки со зданием
  private tw: number = YARD_GRID.tileWidth;
  private fit = 1; // масштаб «cover»: логических px экрана на один px фона
  private ox = 0;
  private oy = 0;
  private selected: number | null = null;
  private acc = 0;
  private view: YardView | null = null;
  public h!: YardHandlers;

  constructor() {
    super('yard');
  }

  preload() {
    this.load.on('progress', (value: number) => window.dispatchEvent(new CustomEvent('yard-load-progress', { detail: value })));
    this.load.once('complete', () => window.dispatchEvent(new CustomEvent('yard-load-progress', { detail: 1 })));
    // Фон, сетка и здания находятся в одной Phaser-сцене и двигаются камерой синхронно.
    this.load.image('yard_background', `${import.meta.env.BASE_URL}art/assets/courtyard-background.png`);
    // На первом входе загружаем только базовые спрайты. Изображения апгрейдов
    // подтягиваются по запросу, когда игрок впервые видит здание нужного уровня.
    const base = `${import.meta.env.BASE_URL}art/assets/buildings/`;
    for (const [type, art] of Object.entries(BUILDING_SPRITES)) {
      this.load.image(`b_${type}`, base + art.file);
    }
  }

  private requestedTextures = new Set<string>();

  /** Лениво подгружает только те уровни зданий, которые реально понадобились игроку. */
  private ensureUpgradeTexture(type: string, level: number) {
    if (level < 2 || level > 3) return;
    const key = `b_${type}_l${level}`;
    if (this.textures.exists(key) || this.requestedTextures.has(key)) return;
    const art = BUILDING_SPRITES[type];
    if (!art) return;
    this.requestedTextures.add(key);
    const file = art.file.replace('.png', `_l${level}.png`);
    this.load.image(key, `${import.meta.env.BASE_URL}art/assets/buildings/` + file);
    this.load.once(`filecomplete-image-${key}`, () => this.redraw());
    if (!this.load.isLoading()) this.load.start();
  }

  create() {
    // Учитываем системное предпочтение уменьшения движения в браузере/WebView.
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    // Фон — объект игрового мира, а не отдельный CSS-слой: камера двигает его вместе с сеткой.
    this.add.image(YARD_BG.width / 2, YARD_BG.height / 2, 'yard_background').setOrigin(0.5).setDepth(-100);
    this.gfx = this.add.graphics();
    this.ambient = this.add.graphics().setDepth(25);
    this.fx = this.add.graphics().setDepth(DEPTH_FX);
    for (let i = 0; i < N * N; i++) {
      this.sprites.push(
        this.add.image(0, 0, '__DEFAULT').setOrigin(SPRITE_ANCHOR.x / SPRITE_W, SPRITE_ANCHOR.y / SPRITE_H).setVisible(false),
      );
      this.scaf.push(this.add.graphics());
    }
    for (let i = 0; i < N * N; i++) {
      this.coins.push(
        this.add
          .text(0, 0, '💰', { fontSize: '20px', resolution: this.dpr })
          .setOrigin(0.5, 1)
          .setDepth(2000)
          .setVisible(false),
      );
      this.coinBase.push(null);
      this.tags.push(
        this.add
          .text(0, 0, '', {
            fontSize: '11px',
            color: '#ffffff',
            fontFamily: 'system-ui, sans-serif',
            backgroundColor: '#000000b0',
            padding: { x: 4, y: 1 },
            resolution: this.dpr,
          })
          .setOrigin(0.5, 0)
          .setDepth(1500),
      );
    }
    this.layout();
    this.scale.on('resize', () => {
      // Telegram/iOS can change the WebView height after the first frame.
      // Re-fit the playable yard to the *new* viewport instead of keeping
      // the zoom calculated for the old, shorter canvas (which leaves bars).
      this.autoFitted = false;
      this.layout();
      this.applyCamera();
      this.redraw();
    });
    this.setupGestures();
    this.applyCamera();
    this.redraw();
    window.dispatchEvent(new Event('yard-load-ready'));
  }

  // ---------- камера и жесты ----------
  /** Логические (CSS) размеры холста: сам холст рисуется в densité устройства, чтобы картинка была чёткой */
  private get L() {
    return this.scale.width / this.dpr;
  }
  private get Hh() {
    return this.scale.height / this.dpr;
  }
  public dpr = 1;
  private uz = 1; // стартовый масштаб задаётся в layout, далее управляется щипком
  private autoFitted = false; // стартовое приближение к открытой части двора делается один раз за сессию
  private offX = 0; // смещение центра обзора, логические px
  private offY = 0;

  private applyCamera() {
    const cam = this.cameras.main;
    // мир сцены = координаты фона; камера по умолчанию показывает фон как CSS «cover», uz — приближение щипком
    const halfW = this.L / 2 / (this.fit * this.uz);
    const halfH = this.Hh / 2 / (this.fit * this.uz);
    const mx = Math.max(0, YARD_BG.width / 2 - halfW);
    const my = Math.max(0, YARD_BG.height / 2 - halfH);
    this.offX = Phaser.Math.Clamp(this.offX, -mx, mx);
    this.offY = Phaser.Math.Clamp(this.offY, -my, my);
    cam.setZoom(this.dpr * this.fit * this.uz);
    // Центрируем камеру с учётом zoom. setScroll(width/2) ошибочно сдвигал
    // мир при DPR/cover и создавал ощущение, что сетка «уезжает» относительно фона.
    cam.centerOn(YARD_BG.width / 2 + this.offX, YARD_BG.height / 2 + this.offY);
  }

  private setupGestures() {
    // Камера двигает фон, сетку и здания вместе — все объекты находятся в Phaser world.
    const active = new Map<number, { x: number; y: number }>();
    let dragStart: { x: number; y: number; offX: number; offY: number } | null = null;
    let pinchStart: { distance: number; zoom: number; worldX: number; worldY: number } | null = null;
    let moved = false;
    const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
    const points = () => [...active.values()];

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const x = p.x / this.dpr, y = p.y / this.dpr;
      active.set(p.id, { x, y });
      moved = false;
      if (active.size === 1) {
        dragStart = { x, y, offX: this.offX, offY: this.offY };
        pinchStart = null;
      } else if (active.size === 2) {
        const [a, b] = points();
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        // Keep the world point beneath the pinch midpoint anchored as zoom changes.
        // This makes zoom feel natural instead of pulling the courtyard toward screen center.
        pinchStart = {
          distance: Math.max(1, distance(a, b)),
          zoom: this.uz,
          worldX: YARD_BG.width / 2 + this.offX + (midX - this.L / 2) / (this.fit * this.uz),
          worldY: YARD_BG.height / 2 + this.offY + (midY - this.Hh / 2) / (this.fit * this.uz),
        };
        dragStart = null;
      }
    });

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!active.has(p.id)) return;
      active.set(p.id, { x: p.x / this.dpr, y: p.y / this.dpr });
      if (active.size >= 2 && pinchStart) {
        const [a, b] = points();
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        const next = Phaser.Math.Clamp(pinchStart.zoom * distance(a, b) / pinchStart.distance, 0.48, 2.4);
        if (Math.abs(next - this.uz) > 0.002) {
          this.uz = next;
          this.offX = pinchStart.worldX - (midX - this.L / 2) / (this.fit * next) - YARD_BG.width / 2;
          this.offY = pinchStart.worldY - (midY - this.Hh / 2) / (this.fit * next) - YARD_BG.height / 2;
          moved = true;
          this.applyCamera();
          this.redraw();
        }
      } else if (active.size === 1 && dragStart) {
        const pt = points()[0], dx = pt.x - dragStart.x, dy = pt.y - dragStart.y;
        if (Math.hypot(dx, dy) > 6) moved = true;
        if (moved) {
          this.offX = dragStart.offX - dx / (this.fit * this.uz);
          this.offY = dragStart.offY - dy / (this.fit * this.uz);
          this.applyCamera(); this.redraw();
        }
      }
    });

    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      const wasTap = !moved && p.getDistance() <= 12 && active.size <= 1;
      active.delete(p.id); dragStart = null; pinchStart = null;
      if (active.size === 1) {
        const pt = points()[0];
        dragStart = { x: pt.x, y: pt.y, offX: this.offX, offY: this.offY };
      }
      if (!wasTap) return;
      const cell = this.pick(p.worldX, p.worldY);
      this.selected = cell; this.h.onCell(cell); this.redraw();
    });
  }

  // ---------- геометрия ----------
  private layout() {
    // сетка стоит в координатах фона и не зависит от размера экрана
    this.tw = YARD_GRID.tileWidth;
    this.ox = YARD_GRID.centerX;
    this.oy = YARD_GRID.centerY;
    // масштаб «cover»: фон закрывает весь экран, как раньше закрывала CSS-картинка
    this.fit = Math.max(this.L / YARD_BG.width, this.Hh / YARD_BG.height);
    // На телефоне фон исходно выглядит слишком узкой полосой внутри высокого игрового окна.
    // Стартуем чуть ближе, чтобы двор занимал большую часть экрана; при этом игрок
    // всё ещё может отдалить камеру жестом и увидеть территорию целиком.
    if (!this.autoFitted) {
      // До получения состояния игрока держим нейтральный масштаб.
      // Реальный стартовый zoom рассчитывается в fitToOpenArea() по открытым клеткам.
      this.uz = 1;
    }
  }

  private get th() {
    return this.tw / 2;
  }

  /** Центр плитки (i,j) в мировых координатах = координаты фона */
  private center(i: number, j: number): Pt {
    return { x: this.ox + ((i - j) * this.tw) / 2, y: this.oy + ((i + j - (N - 1)) * this.th) / 2 };
  }

  private inDiamond(px: number, py: number, c: Pt, scale = 1) {
    return (
      Math.abs(px - c.x) / ((this.tw / 2) * scale) + Math.abs(py - c.y) / ((this.th / 2) * scale) <=
      1
    );
  }

  /** Масштаб спрайтов: один на все здания, зависит только от ширины клетки (поэтому ничего не «плывёт» при ресайзе) */
  private get spriteScale() {
    // Картинка здания масштабируется под площадку 2×2 клетки (вместо старой 1×1).
    return (this.tw * 1.42) / SPRITE_TILE_W;
  }

  /** Геометрический центр 2×2 footprint; клетка хранится в БД как верхний/задний якорь. */
  private buildingCenter(cell: number): Pt {
    const row = Math.floor(cell / N);
    const col = cell % N;
    return { x: this.ox + ((row - col) * this.tw) / 2, y: this.oy + ((row + col - 7) * this.th) / 2 + this.tw / 4 };
  }

  /** Попал ли экранный пункт в непрозрачный пиксель спрайта (с запасом под палец) */
  private hitSprite(type: string, c: Pt, px: number, py: number): boolean {
    const key = `b_${type}`;
    if (!this.textures.exists(key)) return false;
    const k = this.spriteScale;
    const lx = (px - c.x) / k + SPRITE_ANCHOR.x;
    const ly = (py - c.y) / k + SPRITE_ANCHOR.y;
    // допуск под палец — 2,5 экранных пикселя при любом масштабе (щипком) и размере экрана
    const pad = Math.max(1.5, 2.5 / (this.fit * this.uz * k));
    for (const [dx, dy] of [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]]) {
      const x = Math.floor(lx + dx);
      const y = Math.floor(ly + dy);
      if (x < 0 || y < 0 || x >= SPRITE_W || y >= SPRITE_H) continue;
      // порог выше мягкой тени (она не больше ~100 из 255): клик по тени не должен выбирать соседнее здание
      if (this.textures.getPixelAlpha(x, y, key) > HIT_ALPHA) return true;
    }
    return false;
  }

  private pick(px: number, py: number): number | null {
    const bs = new Map(this.view?.buildings.map((b) => [b.cell, b]));
    // здания спереди назад (по i+j): клик по видимой части здания выбирает именно его клетку
    const order: [number, number][] = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) order.push([i, j]);
    order.sort((a, b) => b[0] + b[1] - (a[0] + a[1]) || b[0] - a[0]);
    for (const [i, j] of order) {
      const b = bs.get(i * N + j);
      if (!b || (b.finishAt !== null && b.level < 1)) continue;
      if (this.hitSprite(b.type, this.buildingCenter(b.cell), px, py)) return b.cell;
    }
    for (const [i, j] of order) {
      const cell = i * N + j;
      if (!buildingFootprintCells(cell)) continue; // для здания нужен полный footprint 2×2
      if (!canPlaceBuildingAt(cell, this.view?.purchasedCells ?? [], this.view?.buildings.map((b) => b.cell) ?? [])) continue;
      if (this.inDiamond(px, py, this.center(i, j))) return cell;
    }
    return null;
  }

  selectCell(cell: number) {
    this.selected = cell;
    this.redraw();
  }

  clearSelection() {
    this.selected = null;
    this.redraw();
  }

  update(time: number, dt: number) {
    this.acc += dt;
    if (this.acc > 500) {
      this.acc = 0;
      this.redraw();
    }
    // Атмосферный слой обновляем отдельно от игрового кадра: 8 раз/сек достаточно
    // для плавного движения пыли и птиц, а очистка/перерисовка Graphics каждый кадр
    // создаёт лишнюю нагрузку на мобильные устройства.
    if (!this.reducedMotion && this.ambient && time - this.ambientLastDraw >= 120) {
      this.ambientLastDraw = time;
      const g = this.ambient;
      g.clear();
      const w = YARD_BG.width;
      const h = YARD_BG.height;
      for (let i = 0; i < 22; i++) {
        const x = (i * 173 + time * (0.008 + (i % 4) * 0.002)) % w;
        const y = (i * 97 + Math.sin(time / 1700 + i) * 24) % h;
        const alpha = 0.12 + (Math.sin(time / 900 + i * 2) + 1) * 0.08;
        g.fillStyle(0xf3e2a0, alpha);
        g.fillCircle(x, y, 1.2 + (i % 3) * 0.35);
      }
      // Две маленькие птицы периодически пролетают над дальним краем двора.
      const birdPhase = (time / 75) % (w + 260);
      for (let b = 0; b < 2; b++) {
        const bx = birdPhase - 130 + b * 180;
        const by = 85 + b * 36 + Math.sin(time / 430 + b) * 9;
        g.lineStyle(1.5, 0x252a2d, 0.42);
        g.beginPath(); g.moveTo(bx - 5, by + 2); g.lineTo(bx, by - 2); g.lineTo(bx + 5, by + 2); g.strokePath();
      }
    }
    // парящие монетки над готовой прибылью
    for (let c = 0; c < N * N; c++) {
      const base = this.coinBase[c];
      if (base) this.coins[c].setPosition(base.x, base.y + Math.sin(time / 260 + c) * 3);
    }
  }

  // ---------- примитивы ----------
  private poly(pts: Pt[], color: number, alpha = 1, line?: number, lineAlpha = alpha, lineWidth = 1) {
    const g = this.gfx;
    g.fillStyle(color, alpha);
    g.fillPoints(pts as Phaser.Types.Math.Vector2Like[], true);
    if (line !== undefined) {
      g.lineStyle(lineWidth, line, lineAlpha);
      g.strokePoints(pts as Phaser.Types.Math.Vector2Like[], true);
    }
  }

  /** Параллелепипед на плитке c; sx,sy — доли плитки по осям, z — высота основания, h — высота (px) */
  private box(
    c: Pt,
    sx: number,
    sy: number,
    z: number,
    h: number,
    wall: number,
    roof: number,
    alpha = 1,
    ox = 0,
    oy = 0,
  ) {
    const A = { x: this.tw / 2, y: this.th / 2 };
    const B = { x: -this.tw / 2, y: this.th / 2 };
    const cx = c.x + ox * A.x + oy * B.x;
    const cy = c.y + ox * A.y + oy * B.y - z;
    const pt = (u: number, v: number): Pt => ({
      x: cx + A.x * u * sx + B.x * v * sy,
      y: cy + A.y * u * sx + B.y * v * sy,
    });
    const p00 = pt(-0.5, -0.5),
      p10 = pt(0.5, -0.5),
      p11 = pt(0.5, 0.5),
      p01 = pt(-0.5, 0.5);
    const up = (p: Pt): Pt => ({ x: p.x, y: p.y - h });
    this.poly([p01, p11, up(p11), up(p01)], rgb(wall, 0.72), alpha); // левая грань
    this.poly([p11, p10, up(p10), up(p11)], rgb(wall, 0.9), alpha); // правая грань
    this.poly([up(p00), up(p10), up(p11), up(p01)], roof, alpha); // крыша
    return { p00, p10, p11, p01, h, up };
  }

  private faceRect(
    p0: Pt,
    p1: Pt,
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    color: number,
    alpha = 1,
  ) {
    const P = (u: number, v: number): Pt => ({
      x: p0.x + (p1.x - p0.x) * u,
      y: p0.y + (p1.y - p0.y) * u - v,
    });
    this.poly([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], color, alpha);
  }

  /**
   * Сетка двора. ОДНА клетка = ОДИН самостоятельный изометрический ромб.
   * Никакой общей площадки, большой рамки вокруг стартовой зоны и двойных контуров:
   *  - вся площадка открыта для строительства;
   *  - тонкие линии помогают ориентировать здания, но не обозначают покупаемые участки.
   */
  private styleOf(cell: number) {
    const kind: 'open' | 'buyable' | 'locked' | 'excluded' = this.openSet.has(cell)
      ? 'open'
      : this.buyableSet.has(cell)
        ? 'buyable'
        : isBuildableCell(cell)
          ? 'locked'
          : 'excluded';
    const occupied = this.occupiedSet.has(cell);
    return {
      kind,
      occupied,
      /** замок: только на закрытых строительных клетках; на занятых и на исключённых замка нет */
      lock: !occupied && (kind === 'buyable' || kind === 'locked'),
      /** золотистая подсветка: только у клеток, доступных к покупке */
      highlight: kind === 'buyable' && !occupied,
      /** аккуратный контур у свободной открытой клетки */
      contour: false,
    };
  }

  private drawGrid() {
    const g = this.gfx;
    const tw = this.tw;
    const th = this.th;
    // 2 — открытая, 1 — доступна к покупке, 0 — закрытая строительная, -1 — не входит в сетку (объект двора)
    const level = (cell: number) => {
      const k = this.styleOf(cell).kind;
      return k === 'open' ? 2 : k === 'buyable' ? 1 : k === 'locked' ? 0 : -1;
    };
    const corners = (c: Pt): [Pt, Pt, Pt, Pt] => [
      { x: c.x, y: c.y - th / 2 }, // верх
      { x: c.x + tw / 2, y: c.y }, // право
      { x: c.x, y: c.y + th / 2 }, // низ
      { x: c.x - tw / 2, y: c.y }, // лево
    ];
    // 1–2) плитки и индивидуальная подсветка
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const cell = i * N + j;
        const c = this.center(i, j);
        const lv = level(cell);
        // Исключённое внешнее кольцо — фоновые объекты, не игровые клетки.
        // Не подсвечиваем его золотом и не рисуем на нём плитки: сетка должна совпадать
        // с внутренней рабочей площадкой, а не продолжаться поверх машины/краёв двора.
        if (lv < 0) continue;
        // Закрытые строительные клетки едва заметны, открытые светлые, покупка золотая.
        if (lv === 0) this.diamond(c, 0.94, 0x8c969e, 0.035, 0xd5dce2, 0, 0.08, 0.8);
        else if (lv === 2) this.diamond(c, 0.94, 0x7f8b91, 0.13, 0xeee5ce, 0, 0.22, 1.15);
        else this.diamond(c, 0.94, 0xb58a36, 0.20, 0xffd166, 0, 0.34, 1.15);
        // Ненавязчивая заливка выбранной клетки делает тап заметным даже на яркой
        // текстуре асфальта; золотой контур поверх зданий остаётся главным маркером.
        if (this.selected === cell) this.diamond(c, 1.02, 0xffc933, 0.16, 0xffe29a, 0, 0.34, 1.2);
        if (this.styleOf(cell).contour) this.diamond(c, 0.72, 0xfff4d6, 0.07);
        else if (this.styleOf(cell).highlight) this.diamond(c, 0.72, 0xffc933, 0.12);
      }
    }
    // Тонкая сетка только на открытых и доступных к покупке участках.
    const edgeStyle = (lv: number): [number, number] =>
      lv === 2 ? [0xfff0d1, 0.62] : lv === 1 ? [0xffd166, 0.72] : [0xe2e8ef, 0.22];
    const seg = (a: Pt, b: Pt, lv: number) => {
      if (lv < 0) return; // между двумя клетками, не входящими в сетку, линии нет
      const [col, al] = edgeStyle(lv);
      g.lineStyle(1.2, col, al);
      g.beginPath();
      g.moveTo(a.x, a.y);
      g.lineTo(b.x, b.y);
      g.strokePath();
    };
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const cell = i * N + j;
        const [top, right, bottom, left] = corners(this.center(i, j));
        const lv = level(cell);
        seg(top, left, i > 0 ? Math.max(lv, level(cell - N)) : lv); // верх-лево: общее с клеткой (i-1, j)
        seg(top, right, j > 0 ? Math.max(lv, level(cell - 1)) : lv); // верх-право: общее с клеткой (i, j-1)
        if (i === N - 1) seg(right, bottom, lv); // край поля
        if (j === N - 1) seg(bottom, left, lv);
      }
    }
    // Территория района визуально расширяется самими постройками и открытыми участками,
    // без большой декоративной рамки поверх игрового мира.

    // Закрытые участки не загромождаем замками — они остаются частью фонового мира.
    // 5) выбранная клетка: её собственные четыре ребра золотом (поверх зданий, чтобы было видно всегда)
    if (this.selected !== null && this.selected >= 0) {
      const [top, right, bottom, left] = corners(this.center(Math.floor(this.selected / N), this.selected % N));
      this.fx.lineStyle(2.5, 0xffd166, 1);
      this.fx.strokePoints([top, right, bottom, left] as Phaser.Types.Math.Vector2Like[], true);
    }
  }

  /** Замочек закрытой клетки, нарисованный графикой (без картинок и эмодзи) */
  private drawPadlock(c: Pt, alpha: number, k = 1, gray = false) {
    const g = this.gfx;
    const w = this.tw * 0.2 * k;
    const h = this.tw * 0.15 * k;
    const top = c.y - h * 0.5;
    g.lineStyle(Math.max(1.5, this.tw * 0.03), gray ? 0xc9c5b8 : 0xe0c06a, alpha);
    g.beginPath();
    g.arc(c.x, top, w * 0.32, Math.PI, Math.PI * 2, false);
    g.strokePath();
    g.fillStyle(gray ? 0x9d9a90 : 0xc9a24a, alpha);
    g.fillRoundedRect(c.x - w / 2, top, w, h, 2);
    g.fillStyle(0x2a2418, alpha);
    g.fillCircle(c.x, top + h * 0.45, Math.max(1, this.tw * 0.018));
  }

  private diamond(
    c: Pt,
    scale: number,
    color: number,
    alpha = 1,
    line?: number,
    z = 0,
    lineAlpha = alpha,
    lineWidth = 1,
  ) {
    const w = (this.tw / 2) * scale;
    const h = (this.th / 2) * scale;
    this.poly(
      [
        { x: c.x, y: c.y - h - z },
        { x: c.x + w, y: c.y - z },
        { x: c.x, y: c.y + h - z },
        { x: c.x - w, y: c.y - z },
      ],
      color,
      alpha,
      line,
      lineAlpha,
      lineWidth,
    );
  }

  /** Леса и колья вокруг клетки: высота растёт вместе с прогрессом. Рисуются на слое своей клетки */
  private drawScaffold(cell: number, c: Pt, height: number, alpha: number, withFoundation: boolean) {
    const g = this.scaf[cell];
    g.setDepth(DEPTH_BASE + c.y + 0.5);
    const tw = this.tw;
    if (withFoundation) {
      // кучка досок и мешков на фундаменте
      g.fillStyle(0x8a6a45, 1);
      g.fillRect(c.x - tw * 0.2, c.y - tw * 0.03, tw * 0.1, tw * 0.04);
      g.fillStyle(0xcdbb93, 1);
      g.fillEllipse(c.x + tw * 0.17, c.y + tw * 0.01, tw * 0.1, tw * 0.05);
    }
    const corner = (u: number, v: number): Pt => ({
      x: c.x + (tw / 2) * (u - v) * 0.5,
      y: c.y + (this.th / 2) * (u + v) * 0.5,
    });
    const posts = [corner(-0.8, -0.8), corner(0.8, -0.8), corner(0.8, 0.8), corner(-0.8, 0.8)];
    g.lineStyle(2, 0xd9a441, alpha);
    posts.forEach((p) => {
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x, p.y - height);
      g.strokePath();
    });
    g.lineStyle(1.5, 0xd9a441, alpha * 0.85);
    for (let k = 1; k <= 3; k++) {
      const y = (height * k) / 4;
      g.beginPath();
      g.moveTo(posts[3].x, posts[3].y - y);
      g.lineTo(posts[2].x, posts[2].y - y);
      g.lineTo(posts[1].x, posts[1].y - y);
      g.strokePath();
    }
  }

  /** Полоса прогресса над зданием (в слое «поверх зданий») */
  private drawProgress(c: Pt, topY: number, prog: number, color: number) {
    const bw = this.tw * 0.5;
    this.fx.fillStyle(0x000000, 0.75);
    this.fx.fillRect(c.x - bw / 2 - 1, topY - 12, bw + 2, 7);
    this.fx.fillStyle(color, 1);
    this.fx.fillRect(c.x - bw / 2, topY - 11, bw * prog, 5);
  }

  /** Значок максимального уровня: золотая звезда над зданием */
  private drawMaxStar(x: number, y: number, r: number) {
    const pts: Pt[] = [];
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 === 0 ? r : r * 0.45;
      pts.push({ x: x + rr * Math.cos(a), y: y + rr * Math.sin(a) });
    }
    this.fx.fillStyle(0xffc933, 1);
    this.fx.fillPoints(pts as Phaser.Types.Math.Vector2Like[], true);
    this.fx.lineStyle(1.2, 0x7a4a00, 1);
    this.fx.strokePoints(pts as Phaser.Types.Math.Vector2Like[], true);
  }

  // ---------- кадр ----------
  /**
   * Стартовый кадр показывает всю строительную площадку: все клетки доступны сразу, без покупки участков.
   */
  private fitToOpenArea(view: YardView) {
    const unlocked = unlockedCellSet(view.purchasedCells);
    const show = new Set<number>();
    for (const c of BUILDABLE_CELLS) if (unlocked.has(c)) show.add(c);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    show.forEach((cell) => {
      const c = this.center(Math.floor(cell / N), cell % N);
      minX = Math.min(minX, c.x - this.tw / 2);
      maxX = Math.max(maxX, c.x + this.tw / 2);
      minY = Math.min(minY, c.y - this.th / 2 - this.tw * 0.6); // запас сверху под высокие здания
      maxY = Math.max(maxY, c.y + this.th / 2);
    });
    // Заполняем игровую область плотнее, сохраняя небольшой безопасный отступ
    // вокруг открытой сетки и запас над ней для высоких зданий. Портретный экран
    // не должен принудительно приближаться до обрезания стартовых клеток.
    const z = Math.min((this.L * 0.98) / ((maxX - minX) * this.fit), (this.Hh * 0.96) / ((maxY - minY) * this.fit));
    this.uz = Phaser.Math.Clamp(z, 0.48, 2.2);
    this.offX = (minX + maxX) / 2 - YARD_BG.width / 2;
    this.offY = (minY + maxY) / 2 - YARD_BG.height / 2;
    this.applyCamera();
  }

  redraw() {
    if (!this.gfx) return;
    const view = (this.view = this.h.getView());
    if (view && !this.autoFitted && this.tw > 0) {
      this.autoFitted = true;
      this.fitToOpenArea(view);
    }
    const g = this.gfx;
    g.clear();
    this.fx.clear();
    this.scaf.forEach((sg) => sg.clear());
    this.sprites.forEach((sp) => sp.setVisible(false));
    const now = this.h.now();
    const byCell = new Map((view?.buildings ?? []).map((b) => [b.cell, b]));
    for (const [cell, startedAt] of this.completionFx) {
      if (this.time.now - startedAt > 1650 || !byCell.has(cell)) this.completionFx.delete(cell);
    }
    for (const [cell, startedAt] of this.collectFx) {
      if (this.time.now - startedAt > 1400 || !byCell.has(cell)) this.collectFx.delete(cell);
    }
    // Фон двора теперь отдельный иллюстративный ассет; Phaser рисует поверх него интерактивные клетки и игровые здания.
    const color = view?.color ?? '#3498db';
    // Эффект запускается только при наблюдаемом переходе активного таймера в готовое состояние.
    // Первичная загрузка/перезаход не создаёт ложного «завершения».
    const currentStates = new Map<number, { type: string; level: number; finishAt: string | null }>();
    for (const b of view?.buildings ?? []) {
      const previous = this.buildingStates.get(b.cell);
      if (previous && previous.type === b.type && previous.finishAt !== null && b.finishAt === null) {
        this.completionFx.set(b.cell, this.time.now);
      }
      currentStates.set(b.cell, { type: b.type, level: b.level, finishAt: b.finishAt });
    }
    this.buildingStates = currentStates;
    // Сбор распознаётся только как переход hasPending=true → false после уже известного состояния.
    // При первой загрузке/перезаходе анимация не запускается задним числом.
    const currentPending = new Map<number, boolean>();
    for (const b of view?.buildings ?? []) {
      const previousPending = this.pendingStates.get(b.cell);
      if (previousPending === true && b.hasPending === false) this.collectFx.set(b.cell, this.time.now);
      currentPending.set(b.cell, !!b.hasPending);
    }
    this.pendingStates = currentPending;
    // Единая строительная площадка: все клетки открыты, никаких замков и покупаемых участков.
    const purchased = view?.purchasedCells ?? [];
    const unlocked = unlockedCellSet(purchased);
    const open = (this.openSet = new Set<number>());
    const buyable = (this.buyableSet = new Set<number>());
    for (const cl of BUILDABLE_CELLS) {
      if (unlocked.has(cl)) open.add(cl);
      else if (canBuyCell(cl, purchased)) buyable.add(cl);
    }
    this.occupiedSet = new Set<number>();
    for (const anchor of byCell.keys()) {
      const footprint = buildingFootprintCells(anchor);
      if (footprint) footprint.forEach((c) => this.occupiedSet.add(c));
    }

    // сетка двора рисуется один раз, целиком: плитки, подсветка, линии, замки (здания — отдельные спрайты поверх)
    this.drawGrid();

    // здания в порядке «задний ряд → передний» — правильное перекрытие
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const cell = i * N + j;
        const gridCenter = this.center(i, j);
        const unlocked = open.has(cell);
        const canBuy = buyable.has(cell);
        const sel = this.selected === cell;
        this.coinBase[cell] = null;
        this.coins[cell].setVisible(false);
        this.tags[cell].setText('').setVisible(false);

        const b = byCell.get(cell);
        const c = b ? this.buildingCenter(cell) : gridCenter;
        if (!b) {
          if (!unlocked && sel)
            this.tags[cell]
              .setText(
                canBuy
                  ? view?.cellPrice != null
                    ? `🔒 ${view.cellPrice} ₽`
                    : '🔒 закрыто'
                  : '🔒 далеко',
              )
              .setVisible(true)
              .setPosition(c.x, c.y - this.th * 0.2)
              .setFontSize(Math.max(9, Math.round(this.tw * 0.2)));
          if (sel && unlocked) {
            this.gfx.lineStyle(2, 0xffd166, 1);
            this.gfx.strokeCircle(c.x, c.y, this.tw * 0.07);
            this.gfx.beginPath();
            this.gfx.moveTo(c.x - this.tw * 0.07, c.y);
            this.gfx.lineTo(c.x + this.tw * 0.07, c.y);
            this.gfx.moveTo(c.x, c.y - this.th * 0.14);
            this.gfx.lineTo(c.x, c.y + this.th * 0.14);
            this.gfx.strokePath();
          }
          continue;
        }

        // ---------- здание: footprint 2×2 клетки, состояние берётся из данных сервера ----------
        const def = BUILDING_BY_ID[b.type];
        const art = BUILDING_SPRITES[b.type];
        const visualLevel = Math.max(1, Math.min(3, b.level));
        const key = visualLevel >= 3 ? `b_${b.type}_l3` : visualLevel === 2 ? `b_${b.type}_l2` : `b_${b.type}`;
        this.ensureUpgradeTexture(b.type, visualLevel);
        const under = b.finishAt !== null; // идёт стройка или улучшение (таймер сервера)
        const isNew = under && b.level < 1; // стройка с нуля
        const upgrading = under && b.level >= 1; // улучшение стоящего здания
        const total = under && def ? buildTime(def, b.targetLevel ?? 1) * 1000 : 1;
        const left = under ? Math.max(0, Date.parse(b.finishAt!) - now) : 0;
        const prog = under ? Math.max(0.03, Math.min(1, 1 - left / total)) : 1;
        const maxed = !under && !!def && b.level >= maxLevelOf(def);
        const k = this.spriteScale;
        // верх здания на экране: от него считаем полосы, значки и монетки
        const sprH = art ? (art.bounds.y1 - art.bounds.y0) * k : this.tw * 0.5;
        const topY = art ? c.y - (SPRITE_ANCHOR.y - art.bounds.y0) * k : c.y - this.tw * 0.5;

        // Задача 46: отдельная тень-подложка под уже существующим зданием.
        // Это только декор Phaser Graphics: footprint, размещение и игровые данные прежние.
        if (!isNew) {
          // Задача 47: компактная контактная тень непосредственно под спрайтом
          // визуально связывает прозрачную картинку здания с изометрической землёй.
          // Это чистый декор: клетки, footprint и игровые данные не меняются.
          this.diamond(c, 1.22, 0x05070b, 0.48, 0x05070b, this.th * 0.045, 0.12, 1);
          this.diamond(c, 1.72, 0x080b10, 0.38, 0x080b10, this.th * 0.10, 0.22, 2);
          this.diamond(c, 1.48, 0x242b35, 0.26, 0x9aa5b5, this.th * 0.075, 0.18, 1);
        }
        if (isNew) this.diamond(c, 1.8, 0x4a4036, 1, 0x2b251e); // фундамент 2×2 клетки

        const spr = this.sprites[cell];
        const reveal = isNew ? Math.max(0, (prog - FOUNDATION_ONLY) / (1 - FOUNDATION_ONLY)) : 1;
        if (art && this.textures.exists(key) && !(isNew && prog < FOUNDATION_ONLY)) {
          spr
            .setTexture(key)
            .setScale(k * (this.completionFx.has(cell) ? 1 + 0.075 * Math.sin(Math.min(1, (this.time.now - this.completionFx.get(cell)!) / 420) * Math.PI) : 1))
            .setPosition(c.x, c.y) // точка привязки спрайта = центр клетки: здание не смещается при ресайзе
            .setDepth(DEPTH_BASE + c.y)
            .setAlpha(upgrading ? 0.86 + 0.14 * Math.sin(now / 280) : isNew ? 0.93 : 1)
            .setVisible(true);
          if (isNew) {
            // здание «вырастает» снизу вверх по прогрессу стройки
            const y0 = Math.max(0, art.bounds.y0 - 4);
            const cropTop = Math.round(y0 + (1 - reveal) * (SPRITE_H - y0));
            spr.setCrop(0, cropTop, SPRITE_W, SPRITE_H - cropTop);
          } else if (spr.isCropped) {
            spr.setCrop();
          }
        } else if (!isNew) {
          // файл картинки не загрузился: простая заглушка, чтобы клетка не выглядела пустой
          this.box(c, 0.5, 0.5, 0, this.tw * 0.3, 0x888888, 0xaaaaaa);
        }

        const completedAt = this.completionFx.get(cell);
        if (completedAt !== undefined) {
          const age = this.time.now - completedAt;
          const t = Math.max(0, Math.min(1, age / 1650));
          const radius = this.tw * (0.18 + t * 0.42);
          // Световой импульс у основания здания постепенно расширяется и растворяется.
          this.fx.lineStyle(3 - t * 2, 0xffd166, (1 - t) * 0.9);
          this.fx.strokeCircle(c.x, c.y + this.th * 0.16, radius);
          this.fx.fillStyle(0xffc94a, (1 - t) * 0.18);
          this.fx.fillCircle(c.x, c.y + this.th * 0.16, radius * 0.72);
          // Шесть искр разлетаются от здания; координаты стабильны между перерисовками.
          for (let spark = 0; spark < 6; spark++) {
            const angle = (spark / 6) * Math.PI * 2 - Math.PI / 2;
            const distance = this.tw * (0.12 + t * 0.34);
            const sx = c.x + Math.cos(angle) * distance;
            const sy = topY + sprH * 0.48 + Math.sin(angle) * distance * 0.65;
            this.fx.fillStyle(0xffe08a, (1 - t) * 0.95);
            this.fx.fillCircle(sx, sy, this.tw * (0.035 - t * 0.018));
          }
        }

        if (isNew) {
          this.drawScaffold(cell, c, Math.max(this.tw * 0.3, sprH * reveal) + this.tw * 0.1, 0.95, true);
          this.drawProgress(c, Math.min(topY, c.y - this.tw * 0.4), prog, mix(color, 1));
        } else if (upgrading) {
          // Визуально выделяем улучшение: пульсирующая тёплая аура у основания,
          // тонкий световой контур и строительные леса. Не меняет таймер/механику.
          const pulse = 0.16 + (Math.sin(now / 240) + 1) * 0.10;
          this.fx.fillStyle(0xffb703, pulse);
          this.fx.fillCircle(c.x, c.y + this.th * 0.16, this.tw * (0.25 + pulse * 0.18));
          this.fx.lineStyle(2, 0xffc94a, 0.38 + pulse);
          this.fx.strokeCircle(c.x, c.y + this.th * 0.16, this.tw * 0.30);
          // Четыре искры по краям здания мягко «поднимаются» во время апгрейда.
          for (let spark = 0; spark < 4; spark++) {
            const phase = now / 520 + spark * Math.PI / 2;
            const sx = c.x + Math.cos(phase) * this.tw * 0.34;
            const sy = topY + sprH * 0.35 + Math.sin(phase) * this.th * 0.24;
            this.fx.fillStyle(0xffd166, 0.35 + pulse * 0.5);
            this.fx.fillCircle(sx, sy, this.tw * 0.025);
          }
          this.drawScaffold(cell, c, sprH * 0.82, 0.6, false);
          this.drawProgress(c, topY - 4, prog, 0xffb703);
        }

        // подпись под зданием
        let label = `ур.${b.level}`;
        if (under) {
          const lt = Math.max(0, Math.ceil((Date.parse(b.finishAt!) - now) / 1000));
          label = b.hideTimer ? '🚧 стройка' : `⏳ ${fmtTime(lt)}`;
        }
        if (under || sel) {
          this.tags[cell]
            .setVisible(true)
            .setText(label)
            .setFontSize(Math.max(9, Math.round(this.tw * 0.17)))
            .setPosition(c.x, c.y + this.th * 0.45);
        } else if (!maxed) {
          // уровень — точками под зданием, чтобы подписи не загораживали соседей
          for (let n = 0; n < b.level; n++) {
            this.fx.fillStyle(0xffd166, 1);
            this.fx.fillCircle(
              c.x + (n - (b.level - 1) / 2) * this.tw * 0.09,
              c.y + this.th * 0.42,
              this.tw * 0.032,
            );
          }
        }
        if (maxed) this.drawMaxStar(c.x, topY - this.tw * 0.1, this.tw * 0.12);

        // полоска заполнения хранилища: зелёная → жёлтая → красная («полно, производство стоит»)
        if (b.fill !== undefined && !under && b.level >= 1) {
          const bw = this.tw * 0.46;
          const by = c.y + this.th * 0.3;
          const f = Math.max(0, Math.min(1, b.fill));
          this.fx.fillStyle(0x000000, 0.4);
          this.fx.fillRect(c.x - bw / 2 - 1, by - 1, bw + 2, 5);
          this.fx.fillStyle(f >= 1 ? 0xe5484d : f >= 0.75 ? 0xffb703 : 0x4cc38a, 1);
          this.fx.fillRect(c.x - bw / 2, by, Math.max(1, bw * f), 3);
        }

        if (b.hasPending && !under) {
          const base = { x: c.x, y: topY - this.tw * (maxed ? 0.26 : 0.04) };
          this.coinBase[cell] = base;
          this.coins[cell]
            .setVisible(true)
            .setFontSize(Math.round(this.tw * 0.26))
            .setPosition(base.x, base.y);
        }
        // Короткий эффект сбора: золотые монетки/искры поднимаются от здания и растворяются.
        // Событие определяется только изменением серверного hasPending, клиент не начисляет ресурсы.
        const collectedAt = this.collectFx.get(cell);
        if (collectedAt !== undefined) {
          const age = this.time.now - collectedAt;
          const t = Math.max(0, Math.min(1, age / 1400));
          const originY = c.y + this.th * 0.12;
          this.fx.lineStyle(2, 0xffd166, (1 - t) * 0.75);
          this.fx.strokeCircle(c.x, originY, this.tw * (0.10 + t * 0.24));
          for (let particle = 0; particle < 8; particle++) {
            const angle = particle * Math.PI * 2 / 8 - Math.PI / 2;
            const distance = this.tw * (0.08 + t * (0.20 + (particle % 3) * 0.035));
            const px = c.x + Math.cos(angle) * distance;
            const py = originY + Math.sin(angle) * distance * 0.7 - t * this.th * 0.28;
            const size = this.tw * (0.018 + (particle % 3) * 0.006) * (1 - t * 0.5);
            this.fx.fillStyle(particle % 2 ? 0xffd166 : 0xfff0a6, (1 - t) * 0.9);
            this.fx.fillCircle(px, py, size);
          }
          this.fx.fillStyle(0xffc94a, (1 - t) * 0.9);
          this.fx.fillCircle(c.x, originY - t * this.th * 0.32, this.tw * 0.035 * (1 - t * 0.45));
        }
      }
    }
  }

  /** Мировая точка → CSS-пиксели холста (с учётом масштаба щипком и сдвига) */
  private worldToCss(p: Pt): Pt {
    const cam = this.cameras.main;
    const W = this.scale.width;
    const Hh = this.scale.height;
    const z = cam.zoom;
    return {
      x: ((p.x - cam.scrollX - W / 2) * z + W / 2) / this.dpr,
      y: ((p.y - cam.scrollY - Hh / 2) * z + Hh / 2) / this.dpr,
    };
  }

  inspect(): YardInspect {
    const cells = [];
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        const w = this.center(i, j);
        cells.push({ cell: i * N + j, world: w, css: this.worldToCss(w), ...this.styleOf(i * N + j) });
      }
    const now = this.h.now();
    const byCell = new Map((this.view?.buildings ?? []).map((b) => [b.cell, b]));
    for (const [cell, startedAt] of this.completionFx) {
      if (this.time.now - startedAt > 1650 || !byCell.has(cell)) this.completionFx.delete(cell);
    }
    for (const [cell, startedAt] of this.collectFx) {
      if (this.time.now - startedAt > 1400 || !byCell.has(cell)) this.collectFx.delete(cell);
    }
    const buildings = (this.view?.buildings ?? []).map((b) => {
      const sp = this.sprites[b.cell];
      const def = BUILDING_BY_ID[b.type];
      const under = b.finishAt !== null;
      const total = under && def ? buildTime(def, b.targetLevel ?? 1) * 1000 : 1;
      const prog = under ? 1 - Math.max(0, Date.parse(b.finishAt!) - now) / total : 1;
      const state: YardInspect['buildings'][number]['state'] =
        under && b.level < 1
          ? prog < FOUNDATION_ONLY
            ? 'foundation'
            : 'building'
          : under
            ? 'upgrading'
            : def && b.level >= maxLevelOf(def)
              ? 'max'
              : 'ready';
      return {
        cell: b.cell,
        type: b.type,
        state,
        visible: sp.visible,
        anchor: { x: sp.x, y: sp.y },
        anchorCss: this.worldToCss({ x: sp.x, y: sp.y }),
        width: sp.displayWidth,
        height: sp.displayHeight,
        depth: sp.depth,
        alpha: sp.alpha,
        cropped: sp.isCropped,
      };
    });
    return {
      tw: this.tw,
      ox: this.ox,
      oy: this.oy,
      zoom: this.uz,
      dpr: this.dpr,
      canvas: { w: this.L, h: this.Hh },
      fit: this.fit,
      bgCss: (() => {
        const a = this.worldToCss({ x: 0, y: 0 });
        const b = this.worldToCss({ x: YARD_BG.width, y: YARD_BG.height });
        return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
      })(),
      cells,
      buildings,
    };
  }

}

export interface YardApi {
  redraw: () => void;
  /** Подсветить клетку (например, из кнопки обучающего задания) */
  select: (cell: number) => void;
  clearSelection: () => void;
  /** Для проверки и отладки: где на самом деле стоят здания (мировые и экранные координаты) */
  inspect: () => YardInspect;
  resize: () => void;
}

export function createYard(parent: HTMLElement, handlers: YardHandlers): YardApi {
  const dpr = Math.min(window.devicePixelRatio || 1, 2); // 2x — потолок: чёткость без лишней нагрузки на слабых телефонах
  const scene = new YardScene();
  scene.h = handlers;
  scene.dpr = dpr;
  const size = () => ({
    w: Math.max(1, parent.clientWidth || 360),
    h: Math.max(1, parent.clientHeight || 400),
  });
  const s0 = size();
  const game = new Phaser.Game({
    type: Phaser.CANVAS,
    parent,
    transparent: true,
    scale: { mode: Phaser.Scale.NONE, width: s0.w * dpr, height: s0.h * dpr, zoom: 1 / dpr },
    scene,
    render: { antialias: true },
    fps: { target: 30, smoothStep: false },
    input: { activePointers: 2 },
  });
  const fit = () => {
    const s = size();
    if (s.w < 2 || s.h < 2) return;
    if (
      Math.round(game.scale.width) !== Math.round(s.w * dpr) ||
      Math.round(game.scale.height) !== Math.round(s.h * dpr)
    ) {
      game.scale.resize(s.w * dpr, s.h * dpr);
    }
  };
  new ResizeObserver(fit).observe(parent);
  return {
    redraw: () => scene.redraw(),
    select: (cell) => scene.selectCell(cell),
    clearSelection: () => scene.clearSelection(),
    inspect: () => scene.inspect(),
    resize: fit,
  };
}
