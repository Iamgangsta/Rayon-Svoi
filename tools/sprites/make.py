import sys, json, importlib
sys.path.insert(0, '.')
from iso import *
import buildings_a
mods = {'kiosk': buildings_a.kiosk}
try:
    import buildings_b
    mods.update({'garage': buildings_b.garage, 'hq': buildings_b.hq, 'bench': buildings_b.bench})
except ImportError: pass
try:
    import buildings_c
    mods.update({'sportground': buildings_c.sportground, 'gym': buildings_c.gym, 'market': buildings_c.market, 'club': buildings_c.club})
except ImportError: pass

def render(name):
    cv = Canvas()
    mods[name](cv)
    return cv.finish()

ORDER = ['kiosk', 'garage', 'hq', 'bench', 'sportground', 'gym', 'market', 'club']

if __name__ == '__main__':
    import os
    out = sys.argv[1] if len(sys.argv) > 1 else '/tmp/sprites'
    os.makedirs(out, exist_ok=True)
    only = sys.argv[2:] or ORDER
    manifest = {'tile': {'width': 2 * HW, 'height': 2 * HH}, 'canvas': {'width': W, 'height': H},
                'anchor': {'x': CX, 'y': CY}, 'light': 'сверху справа', 'sprites': {}}
    for n in only:
        im = render(n)
        im.save(f'{out}/{n}.png', optimize=True)
        a = im.split()[3].point(lambda v: 255 if v > 150 else 0)   # только плотные пиксели здания, без тени
        x0, y0, x1, y1 = a.getbbox()
        manifest['sprites'][n] = {'file': f'{n}.png', 'bounds': {'x0': x0, 'y0': y0, 'x1': x1, 'y1': y1}, 'top': y0}
        print('ok', n, im.size, (x0, y0, x1, y1))
    if only == ORDER:
        json.dump(manifest, open(f'{out}/manifest.json', 'w'), indent=2, ensure_ascii=False)
        # то же самое — модулем для клиента (единственный источник размеров и точки привязки)
        ts = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'client', 'src', 'art', 'buildingSprites.ts')
        os.makedirs(os.path.dirname(ts), exist_ok=True)
        rows = ',\n'.join(
            f"  {n}: {{ file: '{n}.png', bounds: {{ x0: {d['bounds']['x0']}, y0: {d['bounds']['y0']}, x1: {d['bounds']['x1']}, y1: {d['bounds']['y1']} }} }}"
            for n, d in manifest['sprites'].items())
        open(ts, 'w', encoding='utf-8').write(
            "// СОЗДАНО АВТОМАТИЧЕСКИ: tools/sprites/make.py. Не править руками — перегенерировать.\n"
            f"export const SPRITE_W = {W};\nexport const SPRITE_H = {H};\n"
            f"/** ширина плитки на холсте спрайта: масштаб на экране = ширина клетки / SPRITE_TILE_W (одинаков у всех зданий) */\n"
            f"export const SPRITE_TILE_W = {2 * HW};\n"
            f"/** постоянная точка привязки: центр клетки на холсте спрайта */\n"
            f"export const SPRITE_ANCHOR = {{ x: {CX}, y: {CY} }};\n"
            "export interface SpriteArt {\n  file: string;\n  /** граница плотных пикселей здания (без тени), px холста */\n  bounds: { x0: number; y0: number; x1: number; y1: number };\n}\n"
            f"export const BUILDING_SPRITES: Record<string, SpriteArt> = {{\n{rows},\n}};\n")
