"""
Привязка игровой сетки 8x8 к фону двора и список клеток, которые лежат на объектах окружения.

    python3 tools/background/compute_yard_layout.py

Сетка стоит в координатах самого фона (1672x941), поэтому одна и та же клетка всегда лежит на одном и том же месте картинки
на любом экране. Клетка ИСКЛЮЧАЕТСЯ из строительной сетки, если её ромб заходит на объект окружения больше, чем на EXCLUDE_AT
своей площади: объекты ищутся по цвету (трава, кусты, деревья, лавочки, мелкие предметы — всё, что не похоже на плитку двора)
и по явным контурам крупных объектов из yard_objects.json (каменный дом, ограда корта, тренажёры, рынок и т. п.).
Скрипт пишет shared/src/yardLayout.ts (единый источник для клиента и сервера) и картинку проверки tools/background/yard_layout_check.png.
"""
import json, os, sys
import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
BG = os.path.join(ROOT, 'client', 'public', 'assets', 'courtyard-background.png')
N = 8
GRID = {'centerX': 796, 'centerY': 516, 'tileWidth': 96}   # центр поля 8x8 и ширина ромба клетки, px фона
EXCLUDE_AT = 0.06                                           # доля площади клетки, занятая объектами
START_SIDE = 4                                              # стартовые клетки — центральные 4x4


def cell_center(i, j):
    tw, th = GRID['tileWidth'], GRID['tileWidth'] / 2
    return GRID['centerX'] + (i - j) * tw / 2, GRID['centerY'] + (i + j - (N - 1)) * th / 2


def diamond(c):
    tw, th = GRID['tileWidth'], GRID['tileWidth'] / 2
    return np.array([(c[0], c[1] - th / 2), (c[0] + tw / 2, c[1]), (c[0], c[1] + th / 2), (c[0] - tw / 2, c[1])], np.int32)


def main():
    im = cv2.imread(BG)
    H, W = im.shape[:2]
    # 1) «плитка двора» по цвету центральной чистой части; всё остальное с размером пятна от 11 px — объекты окружения
    lab = cv2.cvtColor(cv2.GaussianBlur(im, (0, 0), 1.2), cv2.COLOR_BGR2LAB).astype(np.float32)
    ref = lab[470:640, 680:920].reshape(-1, 3)
    mu, ic = ref.mean(0), np.linalg.inv(np.cov(ref.T) + np.eye(3) * 4)
    d = lab - mu
    ground = cv2.morphologyEx((np.einsum('...i,ij,...j->...', d, ic, d) < 45).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    by_color = cv2.morphologyEx(1 - ground, cv2.MORPH_OPEN, np.ones((11, 11), np.uint8))
    # 2) явные контуры крупных объектов
    named = json.load(open(os.path.join(HERE, 'yard_objects.json'), encoding='utf-8'))['objects']
    polys = {}
    for name, pts in named.items():
        m = np.zeros((H, W), np.uint8)
        cv2.fillPoly(m, [np.array(pts, np.int32)], 1)
        polys[name] = m
    manual = np.zeros((H, W), np.uint8)
    for m in polys.values():
        manual |= m
    objmask = cv2.dilate(((by_color > 0) | (manual > 0)).astype(np.uint8), np.ones((5, 5), np.uint8))

    rows, excluded_raw = [], []
    for i in range(N):
        for j in range(N):
            cell = i * N + j
            m = np.zeros((H, W), np.uint8)
            cv2.fillPoly(m, [diamond(cell_center(i, j))], 1)
            area = float(m.sum())
            frac = float((objmask & m).sum()) / area
            why = [n for n, pm in polys.items() if float((pm & m).sum()) / area > 0.04]
            if frac > EXCLUDE_AT:
                excluded_raw.append(cell)
            rows.append((cell, frac, why or ['кусты, деревья, лавочки и другие объекты окружения']))
    start = [i * N + j for i in range(2, 2 + START_SIDE) for j in range(2, 2 + START_SIDE)]
    bad = [c for c in start if c in excluded_raw]
    if bad:
        sys.exit(f'Стартовые клетки не должны лежать на объектах: {bad}')
    # 3) строительные клетки: стартовые + все, до которых можно дойти покупкой по соседству через неисключённые
    ok = set(range(N * N)) - set(excluded_raw)
    seen, queue = set(start), list(start)
    while queue:
        c = queue.pop()
        i, j = divmod(c, N)
        for ni, nj in ((i - 1, j), (i + 1, j), (i, j - 1), (i, j + 1)):
            n = ni * N + nj
            if 0 <= ni < N and 0 <= nj < N and n in ok and n not in seen:
                seen.add(n)
                queue.append(n)
    excluded = sorted(set(range(N * N)) - seen)
    reasons = {c: w for c, f, w in rows if c in excluded}
    for c in excluded:
        if c not in excluded_raw:
            reasons[c] = ['отрезана от двора объектами окружения: до неё нельзя дойти покупкой']
    lines = ',\n'.join(f"  {c}: {json.dumps('; '.join(reasons[c]), ensure_ascii=False)}" for c in excluded)
    ts = f"""// СОЗДАНО АВТОМАТИЧЕСКИ: tools/background/compute_yard_layout.py. Не править руками — перегенерировать.
// Привязка сетки 8x8 к фону двора и клетки, лежащие на объектах окружения.

/** Размер фона двора, px: сетка стоит в этих координатах, поэтому клетка всегда лежит на одном и том же месте картинки */
export const YARD_BG = {{ width: {W}, height: {H} }};
/** Центр поля 8x8 и ширина ромба клетки в координатах фона (высота ромба — вдвое меньше) */
export const YARD_GRID = {{ centerX: {GRID['centerX']}, centerY: {GRID['centerY']}, tileWidth: {GRID['tileWidth']} }};
/** Клетки на объектах окружения (дом, кусты, ограда корта, лавочки, тренажёры): без замков и подсветки, нельзя купить и строить */
export const EXCLUDED_CELL_REASONS: Readonly<Record<number, string>> = {{
{lines},
}};
"""
    open(os.path.join(ROOT, 'shared', 'src', 'yardLayout.ts'), 'w', encoding='utf-8').write(ts)
    # картинка проверки
    ov = im.copy()
    for i in range(N):
        for j in range(N):
            cell = i * N + j
            c = cell_center(i, j)
            pts = diamond(c)
            if cell in excluded:
                t = ov.copy()
                cv2.fillPoly(t, [pts], (0, 0, 255))
                ov = cv2.addWeighted(t, 0.35, ov, 0.65, 0)
            cv2.polylines(ov, [pts], True, (0, 0, 255) if cell in excluded else ((0, 255, 255) if cell in start else (255, 255, 255)), 2)
            cv2.putText(ov, str(cell), (int(c[0] - 12), int(c[1] + 5)), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (255, 255, 255), 1, cv2.LINE_AA)
    cv2.imwrite(os.path.join(HERE, 'yard_layout_check.png'), ov[180:900, 150:1550])
    print('исключено', len(excluded), excluded)
    print('строительных клеток', N * N - len(excluded), '(стартовых 16, к покупке', N * N - len(excluded) - 16, ')')


if __name__ == '__main__':
    main()
