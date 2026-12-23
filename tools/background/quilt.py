"""
Восстановление текстуры покрытия «лоскутным» методом (image quilting).

Берём маску области, которую нужно перерисовать (например, контуры строительных участков на асфальте),
и закрываем её кусками настоящей окружающей плитки: каждый кусок подбирается так, чтобы его края
совпадали с уже известными пикселями рядом, края сшиваются плавным переходом. Пиксели вне маски не меняются.
"""
import cv2
import numpy as np


def feather(h, w, ov, edges):
    """Окно весов: 1 в центре, плавный спад на ov px у тех краёв, где есть соседние известные пиксели."""
    wy = np.ones(h, np.float32)
    wx = np.ones(w, np.float32)
    ramp = (0.5 - 0.5 * np.cos(np.linspace(0, np.pi, ov, dtype=np.float32)))
    top, bottom, left, right = edges
    if top: wy[:ov] = np.minimum(wy[:ov], ramp)
    if bottom: wy[-ov:] = np.minimum(wy[-ov:], ramp[::-1])
    if left: wx[:ov] = np.minimum(wx[:ov], ramp)
    if right: wx[-ov:] = np.minimum(wx[-ov:], ramp[::-1])
    return wy[:, None] * wx[None, :]


def quilt(img, mask, src_ok, patch=56, ov=18, step=38, margin=260, seed=1, top_k=8, tol=1.18, min_frac=0.93, tone_fix=22, hard_bad=None, reuse=0.0, mirror=False):
    """img — BGR uint8; mask — 255 где перерисовать; src_ok — bool, откуда разрешено брать плитку."""
    rng = np.random.default_rng(seed)
    H, W = mask.shape
    out = img.astype(np.float32).copy()
    known = (mask == 0)
    # допустимые окна-источники: почти целиком «плитка», и не пересекают область перерисовки
    ok = src_ok & (cv2.dilate(mask, np.ones((patch, patch), np.uint8)) == 0)
    frac = cv2.boxFilter(src_ok.astype(np.float32), -1, (patch, patch), normalize=True, borderType=cv2.BORDER_CONSTANT)
    far_from_mask = cv2.erode((mask == 0).astype(np.uint8), np.ones((patch, patch), np.uint8)) > 0
    win_ok = (frac >= min_frac) & far_from_mask    # значение в центре окна
    if hard_bad is not None:                       # светлые линии и разметка: ни одного пикселя в куске
        hb = cv2.boxFilter(hard_bad.astype(np.float32), -1, (patch, patch), normalize=False, borderType=cv2.BORDER_CONSTANT)
        win_ok &= hb < 0.5
    n, lab, stats, _ = cv2.connectedComponentsWithStats((mask > 0).astype(np.uint8), 8)
    for ci in range(1, n):
        x, y, w, h, _a = stats[ci]
        comp = lab == ci
        x0, y0 = max(0, x - 24), max(0, y - 24)
        x1, y1 = min(W, x + w + 24), min(H, y + h + 24)
        sx0, sy0 = max(0, x0 - margin), max(0, y0 - margin)
        sx1, sy1 = min(W, x1 + margin), min(H, y1 + margin)
        search = img[sy0:sy1, sx0:sx1]
        search_f = cv2.flip(search, 1)
        used = None
        vh0, vw0 = search.shape[0] - patch + 1, search.shape[1] - patch + 1
        valid = np.zeros((vh0, vw0), bool)
        part = win_ok[sy0 + patch // 2: sy0 + patch // 2 + vh0, sx0 + patch // 2: sx0 + patch // 2 + vw0]
        valid[: part.shape[0], : part.shape[1]] = part
        for py in range(y0 - ov, y1, step):
            for px in range(x0 - ov, x1, step):
                ax0, ay0 = max(0, px), max(0, py)
                ax1, ay1 = min(W, px + patch), min(H, py + patch)
                if ax1 - ax0 < 8 or ay1 - ay0 < 8:
                    continue
                target = comp[ay0:ay1, ax0:ax1]
                if not target[ov // 2:, ov // 2:].any() and not target.any():
                    continue
                if not target.any():
                    continue
                th, tw = ay1 - ay0, ax1 - ax0
                templ = out[ay0:ay1, ax0:ax1].astype(np.uint8)
                kn = known[ay0:ay1, ax0:ax1].astype(np.uint8) * 255
                if th < patch or tw < patch:
                    pad_b, pad_r = patch - th, patch - tw
                    templ = cv2.copyMakeBorder(templ, 0, pad_b, 0, pad_r, cv2.BORDER_REFLECT)
                    kn = cv2.copyMakeBorder(kn, 0, pad_b, 0, pad_r, cv2.BORDER_CONSTANT, value=0)
                vh, vw = search.shape[0] - patch + 1, search.shape[1] - patch + 1
                if used is None:
                    used = np.zeros((2, vh, vw), np.float32)
                vmap = np.stack([valid[:vh, :vw], valid[:vh, :vw][:, ::-1] if mirror else np.zeros((vh, vw), bool)])
                if kn.sum() == 0:
                    errs = np.zeros((2, vh, vw), np.float32) + 1.0
                else:
                    e0 = cv2.matchTemplate(search, templ, cv2.TM_SQDIFF, mask=kn)[:vh, :vw]
                    e1 = cv2.matchTemplate(search_f, templ, cv2.TM_SQDIFF, mask=kn)[:vh, :vw]
                    errs = np.stack([e0, e1])
                errs = errs * (1.0 + reuse * used)              # штраф за повторное использование одного и того же места
                errs = np.where(vmap, errs, 1e18)
                flat = errs.ravel()
                idx = np.argpartition(flat, top_k)[:top_k]
                best = flat[idx].min()
                if best >= 1e17:
                    continue
                cand = idx[flat[idx] <= best * tol + 1.0]
                pick = int(rng.choice(cand))
                fl, sy, sx = np.unravel_index(pick, errs.shape)
                used[fl, max(0, sy - 9): sy + 10, max(0, sx - 9): sx + 10] += 1.0
                base = search_f if fl else search
                src = base[sy: sy + patch, sx: sx + patch].astype(np.float32)[:th, :tw]
                edges = None
                if tone_fix and kn.sum() > 0:
                    # выравниваем общий тон куска по уже известным соседним пикселям (освещение двора неровное)
                    km = kn[:th, :tw] > 0
                    if km.sum() > 50:
                        off = templ[:th, :tw][km].astype(np.float32).mean(0) - src[km].mean(0)
                        src = np.clip(src + np.clip(off, -tone_fix, tone_fix), 0, 255)
                wgt = feather(th, tw, ov, (True, True, True, True))
                kk = known[ay0:ay1, ax0:ax1]
                tg = target
                a = np.where(kk, wgt, 1.0) * tg                       # новые пиксели — целиком, уже заполненные — со сшивкой
                a = a[..., None]
                out[ay0:ay1, ax0:ax1] = out[ay0:ay1, ax0:ax1] * (1 - a) + src * a
                known[ay0:ay1, ax0:ax1] |= tg
    return np.clip(out, 0, 255).astype(np.uint8)
