import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { BUILDINGS } from '@rayon/shared';

/** Задача №9: графика восьми зданий — отдельные PNG с прозрачным фоном, общий масштаб и точка привязки */
const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = `${root}client/public/art/assets/buildings/`;
const manifest = JSON.parse(readFileSync(`${dir}manifest.json`, 'utf8')) as {
  tile: { width: number; height: number };
  canvas: { width: number; height: number };
  anchor: { x: number; y: number };
  sprites: Record<string, { file: string; bounds: { x0: number; y0: number; x1: number; y1: number } }>;
};

/** Минимальный разбор PNG (8 бит, RGB или RGBA, без чересстрочности): достаточно, чтобы проверить пиксели */
function decodePng(buf: Buffer) {
  expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  let pos = 8;
  let w = 0;
  let h = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  expect([bitDepth, interlace]).toEqual([8, 0]);
  expect([2, 6]).toContain(colorType); // RGB (фон) или RGBA (спрайты)
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  return {
    w,
    h,
    colorType,
    alpha: (x: number, y: number) => (bpp === 4 ? px[y * stride + x * 4 + 3] : 255),
    rgb: (x: number, y: number): [number, number, number] => [px[y * stride + x * bpp], px[y * stride + x * bpp + 1], px[y * stride + x * bpp + 2]],
  };
}

describe('графика восьми зданий', () => {
  it('ровно восемь файлов — по одному на каждое здание игры, никаких лишних и недостающих', () => {
    const ids = BUILDINGS.map((b) => b.id).sort();
    expect(ids.length).toBe(8);
    expect(Object.keys(manifest.sprites).sort()).toEqual(ids);
    for (const id of ids) expect(existsSync(`${dir}${manifest.sprites[id].file}`), id).toBe(true);
  });

  it('у всех спрайтов один размер холста, масштаб и точка привязки (центр плитки)', () => {
    expect(manifest.tile).toEqual({ width: 192, height: 96 });
    expect(manifest.anchor.x).toBe(manifest.canvas.width / 2); // привязка по центру холста
    for (const [id, s] of Object.entries(manifest.sprites)) {
      const png = decodePng(readFileSync(`${dir}${s.file}`));
      expect(png.colorType, id).toBe(6); // RGBA: прозрачный фон
      expect([png.w, png.h], id).toEqual([manifest.canvas.width, manifest.canvas.height]);
      // здание стоит на плитке: основание не ниже нижней вершины ромба, верх внутри холста
      expect(s.bounds.y1, id).toBeLessThanOrEqual(manifest.anchor.y + manifest.tile.height / 2 + 12);
      expect(s.bounds.y0, id).toBeGreaterThan(0);
    }
  });

  it('фон прозрачный: углы и все края холста полностью прозрачны (ничего не обрезано), у здания есть плотные пиксели', () => {
    for (const [id, s] of Object.entries(manifest.sprites)) {
      const { w, h, alpha } = decodePng(readFileSync(`${dir}${s.file}`));
      let edge = 0;
      for (let x = 0; x < w; x++) edge = Math.max(edge, alpha(x, 0), alpha(x, h - 1));
      for (let y = 0; y < h; y++) edge = Math.max(edge, alpha(0, y), alpha(w - 1, y));
      expect(edge, `${id}: на краю холста есть непрозрачные пиксели (картинка обрезана)`).toBe(0);
      let solid = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (alpha(x, y) > 150) solid++;
      expect(solid, id).toBeGreaterThan(4000); // это здание, а не пустая картинка
      expect(solid / (w * h), id).toBeLessThan(0.6); // и не залитый квадрат
    }
  });

  it('границы в манифесте совпадают с настоящими пикселями файлов', () => {
    for (const [id, s] of Object.entries(manifest.sprites)) {
      const { w, h, alpha } = decodePng(readFileSync(`${dir}${s.file}`));
      let x0 = w;
      let y0 = h;
      let x1 = 0;
      let y1 = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (alpha(x, y) > 150) {
            x0 = Math.min(x0, x);
            y0 = Math.min(y0, y);
            x1 = Math.max(x1, x + 1);
            y1 = Math.max(y1, y + 1);
          }
      expect(s.bounds, id).toEqual({ x0, y0, x1, y1 });
    }
  });

  it('модуль клиента сгенерирован из того же манифеста (размеры не разъезжаются)', () => {
    const ts = readFileSync(`${root}client/src/art/buildingSprites.ts`, 'utf8');
    expect(ts).toContain(`SPRITE_W = ${manifest.canvas.width}`);
    expect(ts).toContain(`SPRITE_H = ${manifest.canvas.height}`);
    expect(ts).toContain(`SPRITE_TILE_W = ${manifest.tile.width}`);
    expect(ts).toContain(`SPRITE_ANCHOR = { x: ${manifest.anchor.x}, y: ${manifest.anchor.y} }`);
    for (const [id, s] of Object.entries(manifest.sprites)) {
      const b = s.bounds;
      expect(ts, id).toContain(`${id}: { file: '${s.file}', bounds: { x0: ${b.x0}, y0: ${b.y0}, x1: ${b.x1}, y1: ${b.y1} } }`);
    }
  });

  it('на картинках нет текста: файлы не содержат текстовых блоков PNG с надписями', () => {
    for (const s of Object.values(manifest.sprites)) {
      const buf = readFileSync(`${dir}${s.file}`);
      expect(buf.includes(Buffer.from('tEXt')) || buf.includes(Buffer.from('iTXt'))).toBe(false);
    }
  });
});

describe('здания не рисуются дважды', () => {
  const yard = readFileSync(`${root}client/src/yard.ts`, 'utf8');

  it('сцена не рисует здания кодом: старая процедурная отрисовка удалена, здание — только спрайт клетки', () => {
    expect(yard).not.toMatch(/drawBuilding\s*\(/);
    expect(yard).not.toContain('PALETTE');
    expect(yard).toContain('this.sprites[cell]');
  });

  it('привязка к клетке и один масштаб на все здания; глубина по экранной координате', () => {
    expect(yard).toContain('.setPosition(c.x, c.y)'); // точка привязки спрайта = центр клетки
    expect(yard).toContain('(this.tw * 1.42) / SPRITE_TILE_W'); // масштаб зависит только от ширины клетки
    expect(yard).toContain('DEPTH_BASE + c.y'); // перекрытие по изометрии: ниже на экране — ближе
  });

  it('фоновая картинка двора — отдельный ресурс: здания в неё не рисуются, они всегда отдельные спрайты поверх', () => {
    expect(yard).toContain('assets/courtyard-background.png'); // фон — картинка сцены, а не нарисованные кодом здания
    expect(yard).toContain("this.load.image('yard_background'");
    expect(yard).toContain('this.sprites[cell]');
  });
});


/** Задача №10: на фоне двора нет строительных участков — единственная сетка рисуется игрой */
describe('фон двора без нарисованных участков', () => {
  const bg = decodePng(readFileSync(`${root}client/public/art/assets/courtyard-background.png`));
  const original = decodePng(readFileSync(`${root}tools/background/source/courtyard-background.original.png`));
  const plots = JSON.parse(readFileSync(`${root}tools/background/plots.json`, 'utf8')) as Record<string, [number, number][]>;

  /** Расстояние от точки до отрезка */
  const distSeg = (px: number, py: number, a: [number, number], b: [number, number]) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
  };
  /** Внутри участка или не дальше 14 px от его края */
  const nearPlot = (x: number, y: number) =>
    Object.values(plots).some((q) => {
      let inside = false;
      let near = false;
      for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
        const [xi, yi] = q[i];
        const [xj, yj] = q[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
        if (distSeg(x, y, q[i], q[j]) <= 14) near = true;
      }
      return inside || near;
    });
  /** Светлые кремовые пиксели (цвет нарисованных линий) в зоне бывших участков */
  const creamNearPlots = (img: ReturnType<typeof decodePng>) => {
    let n = 0;
    for (let y = 250; y < 800; y++)
      for (let x = 300; x < 1330; x++) {
        const [r, g, b] = img.rgb(x, y);
        if (r > 235 && g > 225 && b > 150 && r - b > 25 && nearPlot(x, y)) n++;
      }
    return n;
  };

  it('размер фона прежний (1672×941): раскладка и обрезка страницы не меняются', () => {
    expect([bg.w, bg.h]).toEqual([1672, 941]);
    expect([original.w, original.h]).toEqual([1672, 941]);
  });

  it('семь нарисованных участков с кремовыми контурами убраны с фона', () => {
    expect(Object.keys(plots).length).toBe(7);
    const before = creamNearPlots(original);
    const after = creamNearPlots(bg);
    expect(before, 'в исходной картинке контуры участков должны находиться').toBeGreaterThan(3000);
    expect(after, `было ${before}, стало ${after}`).toBeLessThan(before * 0.1);
  });

  it('вне зоны участков фон не изменён: дома, гаражи, деревья, машины, лавочки остались как были', () => {
    let changed = 0;
    for (let y = 0; y < bg.h; y += 3)
      for (let x = 0; x < bg.w; x += 3) {
        if (nearPlot(x, y) || (x > 300 && x < 1330 && y > 250 && y < 800 && Math.min(...Object.values(plots).flatMap((q) => q.map(([qx, qy]) => Math.hypot(qx - x, qy - y)))) < 40)) continue;
        const a = bg.rgb(x, y);
        const b = original.rgb(x, y);
        if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]) changed++;
      }
    expect(changed).toBeLessThan(40); // допуск на сглаженные края маски
  });
});

describe('сетка рисуется только игрой', () => {
  const yard = readFileSync(`${root}client/src/yard.ts`, 'utf8');

  it('нет второй «подложки»: ни искусственного фона, ни забора, ни деревьев и ящиков по краям поля', () => {
    for (const dead of ['drawBackground', 'drawFence', 'drawTree', 'drawDecor']) expect(yard, dead).not.toContain(dead);
  });

  it('сетка рисуется одним проходом: плитка и подсветка у каждой клетки, замки на обоих видах закрытых', () => {
    expect(yard).toContain('private drawGrid(');
    expect(yard).toContain('this.drawGrid();');
    expect(yard).not.toContain('this.drawPadlock('); // все строительные клетки открыты сразу
  });

  it('нет второй рамки: ни золотого кольца у зданий, ни контура поверх здания, ни золотых линий сетки', () => {
    expect(yard).not.toContain('strokeEllipse'); // золотое кольцо у основания здания максимального уровня
    expect(yard).toContain('if (this.selected === cell) this.diamond(c, 1.02'); // подсветка только выбранной клетки
    expect(yard).toContain('if (this.selected !== null && this.selected >= 0)'); // золотой контур появляется только у выбранной клетки
    expect(yard).toContain('this.fx.lineStyle(2.5, 0xffd166, 1)'); // нет общей золотой рамки вокруг всей сетки
  });

  it('линии сетки: каждое общее ребро двух клеток рисуется один раз (нет двойных контуров)', () => {
    // у клетки рисуются только два «верхних» ребра, нижние — лишь на краю поля
    expect(yard).toContain('верх-лево: общее с клеткой (i-1, j)');
    expect(yard).toContain('верх-право: общее с клеткой (i, j-1)');
    expect(yard).toContain('if (i === N - 1) seg(right, bottom, lv)');
    expect(yard).toContain('if (j === N - 1) seg(bottom, left, lv)');
  });
});
