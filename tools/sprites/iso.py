"""
Мини-движок изометрической 2D-графики для спрайтов «РАЙОН: СВОИ».

Все спрайты рисуются в ОДНОЙ системе координат — той же, что и плитка двора в игре:
  u растёт вправо-вниз, v растёт влево-вниз (как индексы i и j клетки), z — высота в пикселях.
  Плитка 192x96 px; центр плитки всегда в точке (CX, CY) холста — это и есть «точка привязки».
Свет — сверху справа (как у кубиков в yard.ts: правые грани светлее, левые темнее),
тень падает влево-вниз. Рисуем в 3-кратном разрешении и сжимаем: так края получаются гладкими.
"""
from __future__ import annotations
import math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops

SS = 3                      # суперсэмплинг
W, H = 288, 360             # итоговый размер холста спрайта, px
CX, CY = 144, 282           # центр плитки (точка привязки) на холсте
HW, HH = 96, 48             # полуширина / полувысота плитки
OUTLINE = (34, 24, 26)      # цвет контура (тёплый почти-чёрный)
ZK = 0.78                   # сжатие по высоте: здания приземистее, чтобы соседние ряды не сливались в пятно


def clamp(v, a=0, b=255):
    return max(a, min(b, v))


def shade(c, k, warm=0.0):
    """Умножить яркость; warm>0 — сдвиг к тёплому (закат), warm<0 — к холодному (тень)."""
    r, g, b = c
    r, g, b = r * k, g * k, b * k
    if warm > 0:
        r, g, b = r + 22 * warm, g + 8 * warm, b - 14 * warm
    elif warm < 0:
        r, g, b = r - 10 * -warm, g - 4 * -warm, b + 22 * -warm
    return (int(clamp(r)), int(clamp(g)), int(clamp(b)))


def lerp(a, b, t):
    return a + (b - a) * t


class Canvas:
    def __init__(self):
        self.img = Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
        self.shadow = Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
        self.rng = random.Random(7)

    # ---------- проекция ----------
    def pt(self, u, v, z=0.0):
        return ((CX + (u - v) * HW) * SS, (CY + (u + v) * HH - z * ZK) * SS)

    # ---------- заливка многоугольников ----------
    def _fill(self, layer, pts, paint, alpha=1.0):
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        x0, y0 = max(0, int(min(xs)) - 2), max(0, int(min(ys)) - 2)
        x1, y1 = min(W * SS, int(max(xs)) + 3), min(H * SS, int(max(ys)) + 3)
        if x1 <= x0 or y1 <= y0:
            return
        m = Image.new("L", (x1 - x0, y1 - y0), 0)
        ImageDraw.Draw(m).polygon([(x - x0, y - y0) for x, y in pts], fill=int(255 * alpha))
        if callable(paint):
            arr = paint(x0, y0, x1, y1)
        else:
            arr = np.empty((y1 - y0, x1 - x0, 3), np.uint8)
            arr[:, :] = paint
        rgba = np.dstack([arr, np.array(m)])
        layer.alpha_composite(Image.fromarray(rgba, "RGBA"), (x0, y0))

    def poly(self, pts, paint, alpha=1.0, outline=None, ow=1.4):
        self._fill(self.img, pts, paint, alpha)
        if outline is not None:
            self.stroke(pts, outline, ow, closed=True)

    def stroke(self, pts, color, width=1.4, closed=False, alpha=1.0):
        d = ImageDraw.Draw(self.img, "RGBA")
        seq = list(pts) + ([pts[0]] if closed else [])
        col = (*color, int(255 * alpha))
        d.line(seq, fill=col, width=max(1, int(width * SS)), joint="curve")

    # ---------- градиенты ----------
    def vgrad(self, top, bot, ytop, ybot):
        """Вертикальный градиент в координатах холста (ss-пиксели)."""
        def paint(x0, y0, x1, y1):
            ys = np.arange(y0, y1, dtype=np.float32)
            t = np.clip((ys - ytop) / max(1.0, ybot - ytop), 0, 1)[:, None, None]
            a = np.array(top, np.float32)[None, None, :]
            b = np.array(bot, np.float32)[None, None, :]
            col = a + (b - a) * t
            return np.broadcast_to(col, (y1 - y0, x1 - x0, 3)).astype(np.uint8)
        return paint

    def hgrad(self, left, right, xl, xr):
        def paint(x0, y0, x1, y1):
            xs = np.arange(x0, x1, dtype=np.float32)
            t = np.clip((xs - xl) / max(1.0, xr - xl), 0, 1)[None, :, None]
            a = np.array(left, np.float32)[None, None, :]
            b = np.array(right, np.float32)[None, None, :]
            col = a + (b - a) * t
            return np.broadcast_to(col, (y1 - y0, x1 - x0, 3)).astype(np.uint8)
        return paint

    # ---------- свечение ----------
    def glow(self, x, y, r, color, alpha=0.8):
        """x,y,r — в итоговых px холста."""
        R = int(r * SS)
        yy, xx = np.mgrid[-R:R + 1, -R:R + 1].astype(np.float32)
        d = np.sqrt(xx * xx + yy * yy) / R
        a = np.clip(1 - d, 0, 1) ** 2 * alpha
        arr = np.zeros((2 * R + 1, 2 * R + 1, 4), np.uint8)
        arr[..., 0], arr[..., 1], arr[..., 2] = color
        arr[..., 3] = (a * 255).astype(np.uint8)
        px, py = int(x * SS) - R, int(y * SS) - R
        self._paste_clipped(Image.fromarray(arr, "RGBA"), px, py)

    def _paste_clipped(self, im, px, py, layer=None):
        layer = layer or self.img
        big = Image.new("RGBA", layer.size, (0, 0, 0, 0))
        big.paste(im, (px, py))
        layer.alpha_composite(big)

    # ---------- тени ----------
    def ground_shadow(self, u0, v0, u1, v1, height, alpha=0.34):
        """Тень падает влево-вниз (свет справа-сверху): сдвигаем основание по -u,+v пропорционально высоте."""
        k = min(height / 120.0, 0.95)
        du, dv = -0.30 * k, 0.30 * k
        pts = [self.pt(u0, v0), self.pt(u1, v0), self.pt(u1 + du, v0 + dv * 0.2 + 0.0), self.pt(u1 + du, v1 + dv),
               self.pt(u0 + du, v1 + dv), self.pt(u0, v1)]
        self._fill(self.shadow, pts, (20, 12, 30), alpha)

    def ellipse_shadow(self, u, v, r, alpha=0.4):
        x, y = self.pt(u, v)
        rx, ry = r * HW * 1.414 * SS, r * HH * 1.414 * SS
        d = ImageDraw.Draw(self.shadow, "RGBA")
        d.ellipse([x - rx, y - ry, x + rx, y + ry], fill=(20, 12, 30, int(255 * alpha)))

    # ---------- результат ----------
    def finish(self):
        sh = self.shadow.filter(ImageFilter.GaussianBlur(3 * SS))
        obj = self.img.resize((W, H), Image.LANCZOS)
        # лёгкая зернистость краски — заливки не выглядят «пластиковыми»
        arr = np.array(obj).astype(np.int16)
        rng = np.random.default_rng(11)
        n = rng.integers(-6, 7, arr.shape[:2])[:, :, None]
        arr[..., :3] = np.clip(arr[..., :3] + n, 0, 255)
        obj = Image.fromarray(arr.astype(np.uint8), "RGBA")
        sh = sh.resize((W, H), Image.LANCZOS)
        # контур
        a = obj.split()[3]
        grown = a.filter(ImageFilter.MaxFilter(5))
        edge = ImageChops.subtract(grown, a)
        out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        out.alpha_composite(sh)
        outline = Image.new("RGBA", (W, H), (*OUTLINE, 0))
        outline.putalpha(edge.point(lambda v: min(255, int(v * 1.0))))
        out.alpha_composite(outline)
        out.alpha_composite(obj)
        return out


class Quad:
    """Четырёхугольник в 3D: углы p00 (лев-низ), p10 (прав-низ), p11 (прав-верх), p01 (лев-верх)."""

    def __init__(self, cv: Canvas, p00, p10, p11, p01):
        self.cv, self.c = cv, (p00, p10, p11, p01)

    def at(self, s, t):
        p00, p10, p11, p01 = self.c
        def bil(i):
            return lerp(lerp(p00[i], p10[i], s), lerp(p01[i], p11[i], s), t)
        return (bil(0), bil(1), bil(2))

    def P(self, s, t):
        return self.cv.pt(*self.at(s, t))

    def sub(self, s0, s1, t0, t1):
        return Quad(self.cv, self.at(s0, t0), self.at(s1, t0), self.at(s1, t1), self.at(s0, t1))

    def pts(self):
        return [self.P(0, 0), self.P(1, 0), self.P(1, 1), self.P(0, 1)]

    def draw(self, paint, outline=None, ow=1.4, alpha=1.0):
        self.cv.poly(self.pts(), paint, alpha, outline, ow)
        return self

    def line(self, s0, t0, s1, t1, color, w=1.2, alpha=1.0):
        self.cv.stroke([self.P(s0, t0), self.P(s1, t1)], color, w, alpha=alpha)

    def disc(self, s, t, r_px, color, outline=None):
        x, y = self.P(s, t)
        d = ImageDraw.Draw(self.cv.img, "RGBA")
        r = r_px * SS
        d.ellipse([x - r, y - r, x + r, y + r], fill=(*color, 255), outline=(*outline, 255) if outline else None,
                  width=int(1.2 * SS))


def box(cv: Canvas, u0, v0, u1, v1, z0, z1, wall, top=None, outline=OUTLINE, ow=1.5, ao=True):
    """Параллелепипед. Возвращает (левая грань, правая грань, крыша)."""
    top = top or shade(wall, 1.15, 0.6)
    L = Quad(cv, (u0, v1, z0), (u1, v1, z0), (u1, v1, z1), (u0, v1, z1))
    R = Quad(cv, (u1, v1, z0), (u1, v0, z0), (u1, v0, z1), (u1, v1, z1))
    T = Quad(cv, (u0, v1, z1), (u1, v1, z1), (u1, v0, z1), (u0, v0, z1))
    lc, rc = shade(wall, 0.64, -0.8), shade(wall, 1.02, 0.9)
    ytop, ybot = cv.pt(0, 0, z1)[1], cv.pt(1, 1, z0)[1]
    for face, col in ((L, lc), (R, rc)):
        bot = shade(col, 0.78) if ao else col     # затемнение у земли — объём
        face.draw(cv.vgrad(shade(col, 1.06), bot, ytop, ybot), outline, ow)
    T.draw(top, outline, ow)
    return L, R, T


def flat_top(cv: Canvas, u0, v0, u1, v1, z, paint, outline=OUTLINE, ow=1.4):
    Quad(cv, (u0, v1, z), (u1, v1, z), (u1, v0, z), (u0, v0, z)).draw(paint, outline, ow)


def cylinder(cv: Canvas, u, v, r, z0, z1, color, outline=OUTLINE, band=None):
    x, y0 = cv.pt(u, v, z0)
    _, y1 = cv.pt(u, v, z1)
    rx, ry = r * HW * 1.414 * SS, r * HH * 1.414 * SS
    d = ImageDraw.Draw(cv.img, "RGBA")
    dark, light = shade(color, 0.7, -0.5), shade(color, 1.1, 0.7)
    d.ellipse([x - rx, y0 - ry, x + rx, y0 + ry], fill=(*dark, 255))
    cv.poly([(x - rx, y0), (x - rx, y1), (x + rx, y1), (x + rx, y0)],
            cv.hgrad(dark, light, x - rx, x + rx))
    d.ellipse([x - rx, y0 - ry, x + rx, y0 + ry], fill=(*shade(color, 0.85, 0), 255))
    cv.poly([(x - rx, y0), (x - rx, y1), (x + rx, y1), (x + rx, y0)], cv.hgrad(dark, light, x - rx, x + rx))
    if band:
        for t in band:
            yb = lerp(y0, y1, t)
            d.ellipse([x - rx, yb - ry, x + rx, yb + ry], outline=(*shade(color, 0.55), 255), width=SS)
    d.ellipse([x - rx, y1 - ry, x + rx, y1 + ry], fill=(*shade(color, 1.18, 0.5), 255), outline=(*outline, 255),
              width=int(1.3 * SS))
    d.line([(x - rx, y0), (x - rx, y1)], fill=(*outline, 255), width=int(1.3 * SS))
    d.line([(x + rx, y0), (x + rx, y1)], fill=(*outline, 255), width=int(1.3 * SS))


def noise_paint(base, amp=10, seed=3):
    rng = np.random.default_rng(seed)

    def paint(x0, y0, x1, y1):
        n = rng.integers(-amp, amp + 1, (y1 - y0, x1 - x0, 1))
        arr = np.clip(np.array(base, np.int16)[None, None, :] + n, 0, 255)
        return arr.astype(np.uint8)
    return paint
