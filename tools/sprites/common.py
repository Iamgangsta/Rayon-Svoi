from iso import *
import math


def window(cv, q, s0, s1, t0, t1, lit=False, bars=False, boarded=False, frame=(210, 204, 190)):
    w = q.sub(s0, s1, t0, t1)
    if boarded:
        w.draw((120, 88, 58), OUTLINE, 1.2)
        for k in range(1, 4):
            w.line(0, k / 4, 1, k / 4, (70, 50, 36), 1.0)
        return w
    top, bot = ((255, 226, 140), (240, 170, 80)) if lit else ((52, 74, 98), (30, 44, 62))
    if lit:
        x, y = (c / SS for c in w.P(0.5, 0.5))
        cv.glow(x, y, 30, (255, 190, 90), 0.38)
    w.draw(cv.vgrad(top, bot, w.P(0, 1)[1], w.P(0, 0)[1]), OUTLINE, 1.3)
    w.sub(0.06, 0.94, 0.06, 0.94).draw(cv.vgrad(top, bot, w.P(0, 1)[1], w.P(0, 0)[1]), None)
    w.line(0.5, 0, 0.5, 1, frame, 1.5)
    w.line(0, 0.5, 1, 0.5, frame, 1.5)
    w.sub(0.0, 1.0, 0.0, 0.0).draw(frame, OUTLINE, 1.0)
    if not lit:
        w.line(0.1, 0.9, 0.45, 0.55, (140, 170, 200), 1.2, 0.5)   # блик
    if bars:
        for k in range(1, 5):
            w.line(k / 5, 0, k / 5, 1, (36, 30, 32), 1.5)
    return w


def bricks(cv, q, rows=12, cols=7, col=(120, 52, 40), alpha=0.5):
    for r in range(1, rows):
        q.line(0, r / rows, 1, r / rows, col, 0.8, alpha)
    for r in range(rows):
        off = 0.5 if r % 2 else 0.0
        for c in range(cols + 1):
            s = (c + off) / cols
            if 0 < s < 1:
                q.line(s, r / rows, s, (r + 1) / rows, col, 0.8, alpha * 0.8)


def corrugated(cv, q, n=14, light=(210, 214, 220), dark=(90, 98, 110)):
    for k in range(n):
        a, b = k / n, (k + 1) / n
        q.sub(a, b, 0, 1).draw(light if k % 2 == 0 else dark, None, alpha=0.28)


def planks(cv, q, n=5, col=(70, 48, 32), alpha=0.7):
    for k in range(1, n):
        q.line(0, k / n, 1, k / n, col, 1.1, alpha)


def star(cv, x, y, r, color):
    pts = []
    for k in range(10):
        a = -math.pi / 2 + k * math.pi / 5
        rr = r if k % 2 == 0 else r * 0.42
        pts.append((x + rr * math.cos(a) * SS, y + rr * math.sin(a) * SS))
    cv.poly(pts, color, 1.0, None)


def mesh_fence(cv, q, step=0.07, col=(180, 188, 196), alpha=0.55):
    """Сетка-рабица: диагональные линии по четырёхугольнику."""
    n = int(1 / step)
    for k in range(-n, n + 1):
        s = k * step
        a, b = max(0, s), min(1, 1 + s)
        if a < b:
            q.line(a, a - s, b, b - s, col, 0.8, alpha)
            q.line(a, 1 - (a - s), b, 1 - (b - s), col, 0.8, alpha)


def tire(cv, u, v, z, r=0.07, h=10, col=(40, 38, 40)):
    cylinder(cv, u, v, r, z, z + h, col)
    x, y = cv.pt(u, v, z + h)
    from PIL import ImageDraw
    d = ImageDraw.Draw(cv.img, "RGBA")
    rx, ry = r * 0.5 * HW * 1.414 * SS, r * 0.5 * HH * 1.414 * SS
    d.ellipse([x - rx, y - ry, x + rx, y + ry], fill=(18, 16, 18, 255))


def lamp_glow(cv, x, y, r=26, col=(255, 210, 120), a=0.5):
    cv.glow(x, y, r, col, a)
