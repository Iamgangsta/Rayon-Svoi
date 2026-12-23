from iso import *
from common import *
from buildings_a import BRICK, CONCRETE, RUST, WOOD, TAR


def garage(cv: Canvas):
    u0, u1, v0, v1, z1 = -0.40, 0.34, -0.34, 0.32, 86
    cv.ground_shadow(u0, v0, u1, v1, z1)
    # масляное пятно у ворот
    x, y = cv.pt(0.46, -0.02)
    from PIL import ImageDraw
    ImageDraw.Draw(cv.shadow, "RGBA").ellipse([x - 70 * SS, y - 20 * SS, x + 70 * SS, y + 20 * SS], fill=(30, 20, 30, 120))
    wall = (140, 146, 150)
    L, R, T = box(cv, u0, v0, u1, v1, 0, z1, wall, top=TAR)
    # левая грань: блоки, окошко с решёткой, граффити
    for k in range(1, 5):
        L.line(0, k / 5, 1, k / 5, (96, 100, 104), 0.9, 0.7)
    for k in range(1, 8):
        L.line(k / 8 + (0.06 if k % 2 else 0), (k % 2) / 5 * 0 + 0, k / 8 + (0.06 if k % 2 else 0), 1, (96, 100, 104), 0.7, 0.35)
    window(cv, L, 0.58, 0.86, 0.46, 0.78, lit=False, bars=True, frame=(120, 120, 120))
    g = L.sub(0.08, 0.46, 0.14, 0.62)
    g.draw((176, 60, 120), None, alpha=0.7)
    g.line(0.1, 0.2, 0.5, 0.85, (255, 226, 110), 2.2)
    g.line(0.5, 0.85, 0.9, 0.2, (80, 200, 230), 2.2)
    # правая грань: два бокса. Левый закрыт, правый поднят наполовину
    R.sub(0, 1, 0, 0.08).draw((100, 104, 108), None)
    d1 = R.sub(0.06, 0.47, 0.05, 0.86)
    d1.draw(cv.vgrad((120, 150, 168), (84, 108, 126), d1.P(0, 1)[1], d1.P(0, 0)[1]), OUTLINE, 1.4)
    corrugated(cv, d1, 10, (210, 226, 236), (70, 90, 108))
    d1.line(0.08, 0.5, 0.92, 0.5, (60, 76, 90), 1.2)
    d1.disc(0.88, 0.42, 2.2, (230, 196, 80), OUTLINE)
    d2 = R.sub(0.53, 0.94, 0.05, 0.86)
    d2.draw(cv.vgrad((18, 16, 22), (58, 50, 52), d2.P(0, 1)[1], d2.P(0, 0)[1]), OUTLINE, 1.4)   # тёмное нутро
    cv.glow(*(c / SS for c in d2.P(0.5, 0.35)), 36, (255, 190, 90), 0.28)
    # стопка покрышек внутри и канистра
    inner = R.sub(0.53, 0.94, 0.05, 0.50)
    inner.sub(0.08, 0.40, 0.0, 0.5).draw((36, 34, 38), OUTLINE, 1.0)
    inner.sub(0.08, 0.40, 0.5, 1.0).draw((46, 44, 48), OUTLINE, 1.0)
    inner.sub(0.55, 0.85, 0.0, 0.7).draw((196, 70, 52), OUTLINE, 1.0)
    d3 = R.sub(0.53, 0.94, 0.52, 0.86)    # приподнятая ворота-створка
    d3.draw(cv.vgrad((140, 168, 184), (96, 120, 138), d3.P(0, 1)[1], d3.P(0, 0)[1]), OUTLINE, 1.4)
    corrugated(cv, d3, 10, (210, 226, 236), (70, 90, 108))
    for k in range(1, 4):
        d3.line(0, k / 4, 1, k / 4, (60, 76, 90), 1.0)
    # лампочка над воротами
    lx, ly = cv.pt(u1 + 0.04, 0.0, z1 - 8)
    lamp_glow(cv, lx / SS, ly / SS + 6, 30, (255, 214, 130), 0.55)
    cv.stroke([cv.pt(u1, 0.0, z1), cv.pt(u1 + 0.04, 0.0, z1 - 8)], (40, 34, 36), 1.4)
    # крыша: рубероид со скатом, вытяжка, ржавая бочка
    cv.poly([cv.pt(u0 + 0.05, v0 + 0.05, z1 + 1), cv.pt(u1 - 0.05, v0 + 0.05, z1 + 1), cv.pt(u1 - 0.05, v1 - 0.05, z1 + 1),
             cv.pt(u0 + 0.05, v1 - 0.05, z1 + 1)], shade(TAR, 1.4, 0.1), 0.8)
    cv.stroke([cv.pt(u0 + 0.08, 0.1, z1), cv.pt(u0 + 0.08, 0.1, z1 + 8)], (40, 34, 36), 1.4)
    cylinder(cv, -0.22, -0.10, 0.07, z1, z1 + 34, (90, 96, 104))
    cylinder(cv, -0.22, -0.10, 0.09, z1 + 34, z1 + 40, (70, 76, 84))
    cylinder(cv, 0.0, 0.18, 0.08, z1, z1 + 24, RUST, band=(0.3, 0.7))
    # спереди: бочка, покрышки, поддон
    cylinder(cv, 0.50, 0.34, 0.075, 0, 34, (60, 100, 150), band=(0.25, 0.75))
    tire(cv, 0.44, -0.30, 0, 0.09, 10)
    tire(cv, 0.44, -0.30, 10, 0.09, 10)
    tire(cv, 0.52, -0.22, 0, 0.09, 10)
    box(cv, 0.34, 0.40, 0.56, 0.52, 0, 6, (150, 110, 70), outline=OUTLINE, ow=1.1)
    cv.ellipse_shadow(0.50, 0.36, 0.12, 0.3)
    return cv


def hq(cv: Canvas):
    u0, u1, v0, v1, z1 = -0.38, 0.34, -0.36, 0.32, 168
    cv.ground_shadow(u0, v0, u1, v1, z1, 0.38)
    wall = BRICK
    L, R, T = box(cv, u0, v0, u1, v1, 0, z1, wall, top=(110, 108, 112))
    for q in (L, R):
        bricks(cv, q, 24, 12, (112, 46, 36), 0.55)
        q.sub(0, 1, 0, 0.1).draw((128, 126, 128), None)                 # бетонный цоколь
        q.sub(0, 1, 0.47, 0.5).draw((190, 188, 184), None, alpha=0.9)   # пояс этажей
        q.sub(0, 1, 0.97, 1.0).draw((190, 188, 184), None, alpha=0.9)
    # окна: нижний ряд одно заколочено, верхний горит
    for s in (0.10, 0.42, 0.72):
        window(cv, L, s, s + 0.17, 0.60, 0.88, lit=(s != 0.42))
    window(cv, L, 0.10, 0.27, 0.16, 0.40, lit=True, bars=True)
    window(cv, L, 0.42, 0.59, 0.16, 0.40, boarded=True)
    window(cv, L, 0.72, 0.89, 0.16, 0.40, lit=True, bars=True)
    for s in (0.10, 0.72):
        window(cv, R, s, s + 0.17, 0.60, 0.88, lit=True)
    window(cv, R, 0.10, 0.27, 0.16, 0.40, lit=False, bars=True)
    # крыльцо с козырьком и дверью на правой грани
    door = R.sub(0.40, 0.58, 0.10, 0.40)
    door.draw((54, 44, 44), OUTLINE, 1.4)
    cv.glow(*(c / SS for c in door.P(0.5, 0.7)), 26, (255, 190, 90), 0.4)
    door.sub(0.16, 0.84, 0.50, 0.9).draw((255, 214, 120), None, alpha=0.9)
    box(cv, u1, -0.12, u1 + 0.20, 0.10, 0, 7, (160, 158, 158), outline=OUTLINE, ow=1.2)
    box(cv, u1 + 0.20, -0.12, u1 + 0.30, 0.10, 0, 3.5, (150, 148, 148), outline=OUTLINE, ow=1.1)
    cv_c = Quad(cv, (u1, 0.14, 62), (u1, -0.16, 62), (u1 + 0.26, -0.16, 54), (u1 + 0.26, 0.14, 54))
    cv_c.draw((74, 72, 80), OUTLINE, 1.3)
    for p in ((u1 + 0.24, 0.12), (u1 + 0.24, -0.14)):
        cv.stroke([cv.pt(p[0], p[1], 7), cv.pt(p[0], p[1], 54)], (50, 46, 50), 1.6)
    # крыша: парапет, антенна-тарелка, флагшток с красным флагом и звездой
    T.sub(0.03, 0.97, 0.03, 0.97).draw((92, 90, 96), OUTLINE, 1.0)
    box(cv, -0.24, -0.20, -0.04, -0.04, z1, z1 + 22, (150, 152, 158))      # вентшахта
    # тарелка
    cx_, cy_ = cv.pt(0.18, 0.12, z1 + 14)
    from PIL import ImageDraw
    d = ImageDraw.Draw(cv.img, "RGBA")
    d.ellipse([cx_ - 15 * SS, cy_ - 11 * SS, cx_ + 15 * SS, cy_ + 11 * SS], fill=(214, 216, 220, 255), outline=(*OUTLINE, 255), width=int(1.4 * SS))
    d.ellipse([cx_ - 5 * SS, cy_ - 4 * SS, cx_ + 5 * SS, cy_ + 4 * SS], fill=(120, 124, 130, 255))
    cv.stroke([cv.pt(0.18, 0.12, z1), (cx_, cy_)], (60, 56, 58), 2)
    # флагшток
    bx_, by_ = cv.pt(-0.30, 0.22, z1)
    tx_, ty_ = cv.pt(-0.30, 0.22, z1 + 92)
    cv.stroke([(bx_, by_), (tx_, ty_)], (70, 64, 66), 2.2)
    fl = [(tx_, ty_ + 3 * SS), (tx_ + 34 * SS, ty_ + 7 * SS), (tx_ + 28 * SS, ty_ + 19 * SS), (tx_ + 36 * SS, ty_ + 30 * SS), (tx_, ty_ + 27 * SS)]
    cv.poly(fl, cv.hgrad((200, 36, 40), (150, 22, 30), tx_, tx_ + 38 * SS), 1.0, OUTLINE, 1.3)
    star(cv, tx_ + 13 * SS, ty_ + 16 * SS, 6.5, (250, 214, 90))
    cv.ellipse_shadow(0.3, 0.2, 0.3, 0.22)
    return cv


def bench(cv: Canvas):
    k, zk = 1.28, 1.2
    cv.ellipse_shadow(0.0, 0.05, 0.46, 0.30)
    # покрышка-клумба с цветами — позади скамьи, рисуем первой
    cylinder(cv, 0.12, -0.50, 0.10, 0, 11, (232, 232, 224))
    x, y = cv.pt(0.12, -0.50, 11)
    from PIL import ImageDraw
    d = ImageDraw.Draw(cv.img, "RGBA")
    d.ellipse([x - 12 * SS, y - 6 * SS, x + 12 * SS, y + 6 * SS], fill=(72, 52, 40, 255))
    for n, c in enumerate([(240, 90, 90), (250, 214, 80), (240, 120, 180), (250, 214, 80), (240, 90, 90)]):
        px, py = x + (n - 2) * 5 * SS, y - (5 + (n % 2) * 5) * SS
        cv.stroke([(px, y), (px, py)], (60, 140, 70), 1.2)
        d.ellipse([px - 2.6 * SS, py - 2.6 * SS, px + 2.6 * SS, py + 2.6 * SS], fill=(*c, 255), outline=(*OUTLINE, 255), width=SS)
    # бетонные опоры
    for v in (-0.20 * k, 0.22 * k):
        box(cv, -0.12 * k, v - 0.045, 0.12 * k, v + 0.045, 0, 26 * zk, (156, 156, 152))
    zs = 26 * zk
    for n in range(3):
        a, b = (-0.10 + 0.0667 * n) * k, (-0.10 + 0.0667 * (n + 1)) * k - 0.007
        Quad(cv, (b, 0.28 * k, zs), (b, -0.26 * k, zs), (a, -0.26 * k, zs), (a, 0.28 * k, zs)).draw(shade(WOOD, 1.1 - n * 0.04, 0.5), OUTLINE, 1.1)
        Quad(cv, (b, 0.28 * k, zs - 4), (b, -0.26 * k, zs - 4), (b, -0.26 * k, zs), (b, 0.28 * k, zs)).draw(shade(WOOD, 0.8, 0.4), OUTLINE, 1.0)
    bk = Quad(cv, (-0.12 * k, 0.28 * k, zs + 4), (-0.12 * k, -0.26 * k, zs + 4), (-0.12 * k, -0.26 * k, zs + 38), (-0.12 * k, 0.28 * k, zs + 38))
    for n in range(3):
        bk.sub(0, 1, n / 3 + 0.02, (n + 1) / 3 - 0.02).draw(shade(WOOD, 0.95, 0.3), OUTLINE, 1.1)
    for v in (-0.20 * k, 0.22 * k):
        cv.stroke([cv.pt(-0.12 * k, v, zs), cv.pt(-0.12 * k, v, zs + 38)], (60, 52, 50), 2.2)
    cylinder(cv, 0.02, 0.10 * k, 0.02, zs, zs + 13, (70, 150, 90))
    cylinder(cv, 0.02, 0.10 * k, 0.009, zs + 13, zs + 19, (70, 150, 90))
    # урна рядом
    cylinder(cv, 0.30, 0.46, 0.075, 0, 32, (60, 100, 140), band=(0.2, 0.8))
    cylinder(cv, 0.30, 0.46, 0.085, 32, 36, (50, 80, 120))
    return cv
