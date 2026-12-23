"""
Убирает с фона двора нарисованные строительные участки (кремовые контуры и тёмная «подложка» внутри),
заменяя их настоящей плиткой окружения. Игровая сетка рисуется только в игре (Phaser).

    python3 tools/background/clean_background.py <исходный.png> <результат.png>

Положение участков (четыре угла каждого, в координатах исходного изображения 1672x941) задано ниже.
"""
import json, sys
import cv2
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from quilt import quilt

PLOTS = json.load(open(__file__.rsplit('/', 1)[0] + '/plots.json'))


def build_mask(im):
    """
    Маска перерисовки: многоугольник каждого участка (чуть шире) плюс кремовые пиксели линий, но только в узкой
    полосе вдоль его краёв. Траву, бордюры и блики вне этой полосы маска не трогает.
    """
    H, W = im.shape[:2]
    poly = np.zeros((H, W), np.uint8)
    for v in PLOTS.values():
        cv2.fillPoly(poly, [np.array(v, np.int32)], 255)
    gray = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    top = gray.astype(np.int16) - cv2.medianBlur(gray, 21).astype(np.int16)
    rgb = cv2.cvtColor(im, cv2.COLOR_BGR2RGB).astype(np.int16)
    # цвет линий: светлый кремовый (255, 248, 198) — синий канал заметно ниже красного, но не жёлтый и не оранжевый
    cream = (top > 25) & (rgb[..., 0] > 215) & (rgb[..., 1] > 200) & (rgb[..., 2] > 140) & ((rgb[..., 0] - rgb[..., 2]) > 14)
    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (29, 29))
    band = (cv2.dilate(poly, k) > 0) & (cv2.erode(poly, k) == 0)          # ±14 px вдоль краёв
    lines = cv2.dilate((cream & band).astype(np.uint8) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    inner = cv2.dilate(poly, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)))
    return cv2.bitwise_or(inner, lines)


def paving_sources(im, mask):
    """
    Источники плитки: кольцо вокруг участков. Возвращает (годные пиксели, запрещённые пиксели):
    запрещены светлые линии и разметка (в кусок не должно попасть ни одного такого пикселя), а трава, мох,
    синее и глубокие тени допускаются только в малом количестве (отсекаются долей годных пикселей в куске).
    """
    ring = (cv2.dilate(mask, np.ones((641, 641), np.uint8)) > 0) & (mask == 0)
    hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV).astype(np.float32)
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    hard = cv2.dilate((v > 205).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0          # светлые линии, разметка
    soft = ((h > 22) & (h < 105) & (s > 45)) | ((h >= 105) & (h < 150)) | (v < 55)          # трава, синее, глубокая тень
    soft = cv2.dilate(soft.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    return ring & ~soft & ~hard, hard


def main(src, dst):
    im = cv2.imread(src)
    mask = build_mask(im)
    ok, hard = paving_sources(im, mask)
    out = quilt(im, mask, ok, patch=32, ov=10, step=22, margin=420, seed=11, top_k=40, tol=1.5, min_frac=0.96, tone_fix=24, hard_bad=hard)
    cv2.imwrite(dst, out)
    cv2.imwrite(dst.replace('.png', '_mask.png'), mask)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
