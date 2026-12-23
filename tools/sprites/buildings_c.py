from iso import *
from common import *
from buildings_a import BRICK, CONCRETE, RUST, WOOD, TAR
from PIL import ImageDraw


def sportground(cv: Canvas):
    a = 0.46
    cv.ground_shadow(-a, -a, a, a, 40, 0.22)
    # бордюр и покрытие корта
    box(cv, -a, -a, a, a, 0, 4, (176, 172, 164), top=(184, 180, 170))
    c0 = 0.40
    ct = Quad(cv, (-c0, c0, 4), (c0, c0, 4), (c0, -c0, 4), (-c0, -c0, 4))
    ct.draw(cv.vgrad((196, 84, 60), (168, 64, 48), cv.pt(0, 0, 4)[1] - 40 * SS, cv.pt(0.4, 0.4, 4)[1]), OUTLINE, 1.2)
    # разметка
    W_ = (240, 236, 224)
    for (p, q) in (((-0.34, -0.34), (0.34, -0.34)), ((0.34, -0.34), (0.34, 0.34)), ((0.34, 0.34), (-0.34, 0.34)),
                   ((-0.34, 0.34), (-0.34, -0.34)), ((0.0, -0.34), (0.0, 0.34))):
        cv.stroke([cv.pt(*p, 4.5), cv.pt(*q, 4.5)], W_, 1.6, alpha=0.9)
    x, y = cv.pt(0, 0, 4.5)
    ImageDraw.Draw(cv.img, "RGBA").ellipse([x - 17 * SS, y - 8.5 * SS, x + 17 * SS, y + 8.5 * SS], outline=(*W_, 230), width=int(1.6 * SS))
    # сетка-рабица по двум дальним сторонам
    fh = 74
    back1 = Quad(cv, (-a, a, 4), (-a, -a, 4), (-a, -a, fh), (-a, a, fh))      # дальняя левая сторона (u=-a)
    back2 = Quad(cv, (-a, -a, 4), (a, -a, 4), (a, -a, fh), (-a, -a, fh))      # дальняя правая сторона (v=-a)
    for fq, k in ((back1, 0.75), (back2, 0.95)):
        fq.draw((120, 130, 140), None, alpha=0.16)
        mesh_fence(cv, fq, 0.055, (200, 208, 216), 0.5)
        fq.line(0, 1, 1, 1, (70, 78, 90), 2.0)
    for (u, v) in ((-a, a), (-a, 0.0), (-a, -a), (0.0, -a), (a, -a)):
        cv.stroke([cv.pt(u, v, 4), cv.pt(u, v, fh + 2)], (66, 80, 104), 2.4)
    # баскетбольный щит на дальней стороне
    bu, bv = -0.40, -0.02
    cv.stroke([cv.pt(bu, bv, 4), cv.pt(bu, bv, 66)], (60, 70, 96), 2.6)
    bb = Quad(cv, (bu + 0.03, bv + 0.12, 54), (bu + 0.03, bv - 0.12, 54), (bu + 0.03, bv - 0.12, 80), (bu + 0.03, bv + 0.12, 80))
    bb.draw((236, 236, 232), OUTLINE, 1.4)
    bb.sub(0.3, 0.7, 0.18, 0.5).draw((220, 70, 56), None, alpha=0.0)
    bb.line(0.3, 0.2, 0.7, 0.2, (210, 70, 56), 1.8)
    bb.line(0.3, 0.2, 0.3, 0.55, (210, 70, 56), 1.8)
    bb.line(0.7, 0.2, 0.7, 0.55, (210, 70, 56), 1.8)
    bb.line(0.3, 0.55, 0.7, 0.55, (210, 70, 56), 1.8)
    hx, hy = cv.pt(bu + 0.11, bv, 56)
    ImageDraw.Draw(cv.img, "RGBA").ellipse([hx - 8 * SS, hy - 4 * SS, hx + 8 * SS, hy + 4 * SS], outline=(240, 120, 40, 255), width=int(2 * SS))
    for k in range(5):
        cv.stroke([(hx - 7 * SS + k * 3.5 * SS, hy + 1 * SS), (hx - 4 * SS + k * 2 * SS, hy + 12 * SS)], (240, 240, 236), 0.8, alpha=0.8)
    # турники справа-впереди (синие)
    for v in (0.12, 0.34):
        cv.stroke([cv.pt(0.26, v, 4), cv.pt(0.26, v, 62)], (56, 98, 190), 3.0)
    cv.stroke([cv.pt(0.26, 0.12, 60), cv.pt(0.26, 0.34, 60)], (70, 120, 210), 3.0)
    cv.stroke([cv.pt(0.26, 0.12, 44), cv.pt(0.26, 0.34, 44)], (70, 120, 210), 2.4)
    # мяч
    bx_, by_ = cv.pt(0.12, -0.14, 12)
    d = ImageDraw.Draw(cv.img, "RGBA")
    d.ellipse([bx_ - 7 * SS, by_ - 7 * SS, bx_ + 7 * SS, by_ + 7 * SS], fill=(232, 120, 40, 255), outline=(*OUTLINE, 255), width=int(1.3 * SS))
    d.arc([bx_ - 7 * SS, by_ - 7 * SS, bx_ + 7 * SS, by_ + 7 * SS], 200, 340, fill=(80, 40, 20, 255), width=SS)
    d.line([(bx_ - 7 * SS, by_), (bx_ + 7 * SS, by_)], fill=(80, 40, 20, 255), width=SS)
    cv.ellipse_shadow(0.12, -0.12, 0.05, 0.45)
    return cv


def gym(cv: Canvas):
    u0, u1, v0, v1, z1 = -0.36, 0.22, -0.32, 0.26, 74
    cv.ground_shadow(u0, v0, u1, v1, z1)
    wall = (108, 112, 136)
    L, R, T = box(cv, u0, v0, u1, v1, 0, z1, wall, top=(92, 92, 104))
    for q in (L, R):
        q.sub(0, 1, 0, 0.14).draw((130, 124, 120), None)
        for k in range(1, 6):
            q.line(0, k / 6, 1, k / 6, (78, 80, 98), 0.8, 0.45)
    # левая грань: стеклоблоки с силуэтом штанги, граффити
    gb = L.sub(0.14, 0.58, 0.36, 0.78)
    gb.draw(cv.vgrad((160, 200, 210), (96, 138, 156), gb.P(0, 1)[1], gb.P(0, 0)[1]), OUTLINE, 1.4)
    for k in range(1, 4):
        gb.line(k / 4, 0, k / 4, 1, (210, 232, 236), 1.0, 0.8)
        gb.line(0, k / 3, 1, k / 3, (210, 232, 236), 1.0, 0.8)
    gb.line(0.15, 0.5, 0.85, 0.5, (40, 52, 66), 2.4)
    gb.sub(0.08, 0.2, 0.3, 0.7).draw((40, 52, 66), None)
    gb.sub(0.8, 0.92, 0.3, 0.7).draw((40, 52, 66), None)
    g = L.sub(0.66, 0.94, 0.18, 0.60)
    g.draw((232, 150, 50), None, alpha=0.85)
    g.line(0.2, 0.2, 0.8, 0.8, (60, 40, 120), 2.4)
    g.line(0.8, 0.2, 0.2, 0.8, (60, 40, 120), 2.4)
    # правая грань: железная дверь, баннер с гантелей (без текста)
    door = R.sub(0.12, 0.38, 0.04, 0.66)
    door.draw((70, 80, 70), OUTLINE, 1.4)
    for k in range(1, 4):
        door.line(0.1, k / 4, 0.9, k / 4, (50, 58, 50), 1.0)
    door.disc(0.82, 0.36, 2.0, (230, 196, 80), OUTLINE)
    ban = R.sub(0.46, 0.92, 0.30, 0.86)
    ban.draw(cv.vgrad((236, 150, 52), (200, 100, 38), ban.P(0, 1)[1], ban.P(0, 0)[1]), OUTLINE, 1.4)
    ban.line(0.2, 0.5, 0.8, 0.5, (40, 32, 40), 3.0)
    ban.sub(0.14, 0.26, 0.28, 0.72).draw((40, 32, 40), None)
    ban.sub(0.74, 0.86, 0.28, 0.72).draw((40, 32, 40), None)
    ban.sub(0.08, 0.14, 0.38, 0.62).draw((40, 32, 40), None)
    ban.sub(0.86, 0.92, 0.38, 0.62).draw((40, 32, 40), None)
    # крыша: вытяжные трубы, паутина ржавчины
    for (u, v) in ((-0.18, -0.12), (0.02, -0.18)):
        cylinder(cv, u, v, 0.05, z1, z1 + 26, (150, 154, 162))
        cylinder(cv, u, v, 0.065, z1 + 26, z1 + 31, (120, 124, 132))
    box(cv, 0.0, 0.0, 0.14, 0.14, z1, z1 + 14, (130, 134, 150))
    # спереди: стойка со штангой, скамья жима, гантели, покрышка
    rack_u = 0.42
    for v in (-0.22, 0.10):
        cv.stroke([cv.pt(rack_u, v, 0), cv.pt(rack_u, v, 52)], (70, 74, 88), 3.4)
        cv.stroke([cv.pt(rack_u - 0.05, v, 0), cv.pt(rack_u + 0.05, v, 0)], (70, 74, 88), 3.4)
        cv.stroke([cv.pt(rack_u, v, 52), cv.pt(rack_u + 0.04, v, 52)], (70, 74, 88), 3.0)
    cv.stroke([cv.pt(rack_u + 0.03, -0.32, 56), cv.pt(rack_u + 0.03, 0.20, 56)], (196, 200, 210), 3.0)
    def plate(v, r, col):
        pts = []
        for n in range(36):
            t = n / 36 * 2 * math.pi
            pts.append(cv.pt(rack_u + 0.03 + r * math.cos(t) / HW * 0.9, v, 56 + r * math.sin(t)))
        cv.poly(pts, col, 1.0, OUTLINE, 1.3)
        cv.poly([cv.pt(rack_u + 0.03 + 3 * math.cos(n / 12 * 6.283) / HW * 0.9, v, 56 + 3 * math.sin(n / 12 * 6.283)) for n in range(12)], (200, 204, 212), 1.0, None)
    for v, r, col in ((-0.30, 16, (50, 52, 60)), (-0.27, 12, (196, 70, 56)), (0.16, 12, (196, 70, 56)), (0.19, 16, (50, 52, 60))):
        plate(v, r, col)
    box(cv, 0.30, 0.18, 0.44, 0.40, 0, 14, (60, 62, 74))                      # скамья
    box(cv, 0.30, 0.18, 0.44, 0.40, 14, 20, (190, 70, 56))
    for (v, h) in ((0.46, 14), (0.52, 10)):
        cylinder(cv, 0.12, v, 0.035, 0, h, (50, 52, 60))
    tire(cv, 0.0, 0.46, 0, 0.09, 12, (44, 42, 46))
    cv.ellipse_shadow(0.34, 0.12, 0.30, 0.3)
    return cv


def market(cv: Canvas):
    a = 0.44
    cv.ground_shadow(-a, -a, a, a, 80, 0.3)
    # деревянный настил
    box(cv, -a, -a, a, a, 0, 3, (138, 118, 92), top=(150, 128, 100))
    # задний стеллаж со стеной-ящиками
    box(cv, -a + 0.02, -a + 0.02, -0.28, a - 0.04, 0, 56, (150, 108, 70))
    # столы с товарами
    def table(u, v, w, d, items):
        box(cv, u - w, v - d, u + w, v + d, 22, 28, (176, 130, 80), outline=OUTLINE, ow=1.2)
        for (cu, cvv) in ((u - w + 0.03, v - d + 0.03), (u + w - 0.03, v - d + 0.03), (u - w + 0.03, v + d - 0.03), (u + w - 0.03, v + d - 0.03)):
            cv.stroke([cv.pt(cu, cvv, 0), cv.pt(cu, cvv, 22)], (96, 70, 46), 2.0)
        for (k, col) in enumerate(items):
            iu = u - w + 0.04 + (k % 3) * (2 * w - 0.08) / 2
            iv = v - d + 0.05 + (k // 3) * 0.12
            x, y = cv.pt(iu, iv, 30)
            dr = ImageDraw.Draw(cv.img, "RGBA")
            dr.ellipse([x - 7 * SS, y - 6 * SS, x + 7 * SS, y + 5 * SS], fill=(*col, 255), outline=(*OUTLINE, 255), width=int(1.1 * SS))
            dr.ellipse([x - 3.6 * SS, y - 4.4 * SS, x - 0.6 * SS, y - 1.8 * SS], fill=(255, 255, 255, 90))
    table(-0.02, -0.20, 0.17, 0.12, [(214, 62, 52), (230, 188, 60), (88, 160, 82), (214, 62, 52), (88, 160, 82), (230, 188, 60)])
    table(-0.02, 0.20, 0.17, 0.12, [(88, 160, 82), (230, 150, 50), (214, 62, 52), (230, 188, 60), (88, 160, 82), (230, 150, 50)])
    # арбузы в ящике
    box(cv, 0.26, -0.08, 0.40, 0.10, 0, 14, (170, 124, 78), outline=OUTLINE, ow=1.2)
    for (iu, iv) in ((0.30, -0.02), (0.36, 0.05)):
        x, y = cv.pt(iu, iv, 16)
        dr = ImageDraw.Draw(cv.img, "RGBA")
        dr.ellipse([x - 8 * SS, y - 7 * SS, x + 8 * SS, y + 6 * SS], fill=(56, 120, 70, 255), outline=(*OUTLINE, 255), width=int(1.1 * SS))
        for k in range(3):
            dr.arc([x - 8 * SS + k * 3 * SS, y - 7 * SS, x + 2 * SS + k * 3 * SS, y + 6 * SS], 100, 260, fill=(30, 80, 46, 255), width=SS)
    # навес: стойки + полосатая сине-белая крыша со скатом вперёд
    ph = 76
    for (u, v) in ((-a + 0.03, -a + 0.03), (a - 0.03, -a + 0.03), (-a + 0.03, a - 0.03), (a - 0.03, a - 0.03)):
        cv.stroke([cv.pt(u, v, 3), cv.pt(u, v, ph + (8 if u < 0 else 0))], (90, 70, 56), 2.8)
    n = 10
    hi, lo = ph + 12, ph - 2
    for k in range(n):
        v_a = -a - 0.02 + (2 * a + 0.04) * k / n
        v_b = -a - 0.02 + (2 * a + 0.04) * (k + 1) / n
        col = (60, 110, 190) if k % 2 == 0 else (240, 240, 232)
        Quad(cv, (-a - 0.02, v_b, hi), (a + 0.06, v_b, lo), (a + 0.06, v_a, lo), (-a - 0.02, v_a, hi)).draw(col, OUTLINE, 0.9)
        Quad(cv, (a + 0.06, v_b, lo), (a + 0.06, v_a, lo), (a + 0.06, v_a, lo - 7), (a + 0.06, v_b, lo - 7)).draw(shade(col, 0.82, -0.4), OUTLINE, 0.9)
    # висящие лампочки и гирлянда
    for k in range(4):
        x, y = cv.pt(a + 0.02, -0.30 + k * 0.2, lo - 10)
        cv.glow(x / SS, y / SS + 4, 14, (255, 220, 130), 0.55)
        ImageDraw.Draw(cv.img, "RGBA").ellipse([x - 2 * SS, y, x + 2 * SS, y + 4 * SS], fill=(255, 240, 180, 255))
    cv.ellipse_shadow(0.10, 0.0, 0.5, 0.2)
    return cv


def club(cv: Canvas):
    u0, u1, v0, v1, z1 = -0.38, 0.30, -0.34, 0.30, 124
    cv.ground_shadow(u0, v0, u1, v1, z1, 0.4)
    wall = (58, 48, 92)
    L, R, T = box(cv, u0, v0, u1, v1, 0, z1, wall, top=(40, 34, 60))
    for q in (L, R):
        q.sub(0, 1, 0, 0.1).draw((46, 40, 62), None)
        for k in range(1, 7):
            q.line(0, k / 7, 1, k / 7, (40, 32, 70), 0.8, 0.5)
    # левая грань: чёрные окна, неоновые трубки и граффити-диск
    for s in (0.10, 0.50):
        w = L.sub(s, s + 0.28, 0.52, 0.86)
        w.draw((20, 16, 30), OUTLINE, 1.3)
        w.sub(0.1, 0.9, 0.1, 0.9).draw((30, 24, 44), None)
        cv.glow(*(c / SS for c in w.P(0.5, 0.5)), 30, (230, 60, 180), 0.35)
        w.line(0.12, 0.2, 0.88, 0.2, (255, 90, 200), 2.0)
        w.line(0.12, 0.8, 0.88, 0.8, (80, 220, 255), 2.0)
    rec = L.sub(0.16, 0.50, 0.10, 0.40)
    x, y = rec.P(0.5, 0.5)
    d = ImageDraw.Draw(cv.img, "RGBA")
    cv.glow(x / SS, y / SS, 30, (90, 200, 255), 0.35)
    d.ellipse([x - 16 * SS, y - 8 * SS, x + 16 * SS, y + 8 * SS], outline=(110, 230, 255, 255), width=int(2.4 * SS))
    d.ellipse([x - 8 * SS, y - 4 * SS, x + 8 * SS, y + 4 * SS], outline=(255, 90, 200, 255), width=int(2 * SS))
    d.ellipse([x - 2 * SS, y - 1 * SS, x + 2 * SS, y + 1 * SS], fill=(255, 240, 160, 255))
    # правая грань: спуск в подвал — тёмная ниша со светящейся дверью
    nich = R.sub(0.30, 0.70, 0.0, 0.46)
    nich.draw(cv.vgrad((22, 14, 34), (60, 24, 80), nich.P(0, 1)[1], nich.P(0, 0)[1]), OUTLINE, 1.6)
    cv.glow(*(c / SS for c in nich.P(0.5, 0.35)), 52, (200, 60, 255), 0.55)
    door = nich.sub(0.18, 0.82, 0.0, 0.82)
    door.draw(cv.vgrad((250, 120, 255), (150, 50, 220), door.P(0, 1)[1], door.P(0, 0)[1]), OUTLINE, 1.4)
    door.line(0.5, 0, 0.5, 1, (90, 30, 140), 1.4)
    # неоновая рамка и стрелка
    for (p, q_) in (((0.28, 0.0), (0.28, 0.50)), ((0.28, 0.50), (0.72, 0.50)), ((0.72, 0.50), (0.72, 0.0))):
        R.line(p[0], p[1], q_[0], q_[1], (90, 230, 255), 2.4)
    arr = R.sub(0.12, 0.26, 0.56, 0.86)
    cv.glow(*(c / SS for c in arr.P(0.5, 0.5)), 26, (255, 90, 200), 0.5)
    arr.line(0.1, 0.5, 0.9, 0.5, (255, 100, 210), 2.6)
    arr.line(0.9, 0.5, 0.5, 0.9, (255, 100, 210), 2.6)
    arr.line(0.9, 0.5, 0.5, 0.1, (255, 100, 210), 2.6)
    # окошко-вентиляция справа и колонки
    for s in (0.76,):
        w = R.sub(s, s + 0.16, 0.56, 0.84)
        w.draw((20, 16, 30), OUTLINE, 1.2)
        w.line(0.1, 0.3, 0.9, 0.3, (80, 70, 110), 1.0)
        w.line(0.1, 0.6, 0.9, 0.6, (80, 70, 110), 1.0)
    # крыша: диско-шар и вытяжка
    box(cv, -0.24, -0.20, -0.04, -0.02, z1, z1 + 22, (70, 64, 96))
    bx_, by_ = cv.pt(0.12, 0.06, z1 + 52)
    cv.stroke([cv.pt(0.12, 0.06, z1), (bx_, by_)], (60, 54, 70), 2)
    cv.glow(bx_ / SS, by_ / SS, 40, (255, 120, 230), 0.5)
    cv.glow(bx_ / SS, by_ / SS, 28, (110, 220, 255), 0.4)
    d = ImageDraw.Draw(cv.img, "RGBA")
    r = 13 * SS
    d.ellipse([bx_ - r, by_ - r, bx_ + r, by_ + r], fill=(196, 200, 214, 255), outline=(*OUTLINE, 255), width=int(1.4 * SS))
    for k in range(-2, 3):
        for m in range(-2, 3):
            if k * k + m * m < 6:
                cx2, cy2 = bx_ + k * 5 * SS, by_ + m * 5 * SS
                d.rectangle([cx2 - 2 * SS, cy2 - 2 * SS, cx2 + 2 * SS, cy2 + 2 * SS], fill=((255, 250, 255, 255) if (k + m) % 2 else (120, 200, 255, 255)))
    # спереди: стойки с красным канатом, колонка, фонарь
    for v in (-0.20, 0.12):
        cylinder(cv, 0.48, v, 0.025, 0, 26, (200, 180, 90))
    cv.stroke([cv.pt(0.48, -0.20, 24), cv.pt(0.48, 0.12, 20), ], (210, 40, 56), 2.2)
    box(cv, 0.36, 0.28, 0.48, 0.42, 0, 30, (36, 32, 46))
    cylinder(cv, 0.42, 0.35, 0.03, 18, 26, (70, 64, 80))
    cv.ellipse_shadow(0.4, 0.2, 0.3, 0.28)
    return cv
