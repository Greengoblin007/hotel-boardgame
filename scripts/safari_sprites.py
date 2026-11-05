#!/usr/bin/env python3
"""Edificios del Safari: de los dibujos de art/safari_kit/ al tablero.

- safari_2.png: la cabaña de las parcelas 1 y 2 (casi iguales: la misma imagen en las dos). La de
  tonos pastel de octubre, ya sin el fondo de cuadros que traía el JPEG (safari_2_original.jpeg: tal
  cual llegó; safari_2_antiguo.png: la marrón de antes).
- safari_3.png: la cabaña ancha de la parcela 3 (si aún no existe, sigue el bloque provisional).

Como en el Waikiki: quita el fondo blanco, recorta, ajusta el dibujo (escalera incluida) al ancho
de su parcela (pestaña incluida) y apoya su base en el borde de abajo de la parcela. Debajo va un
parche del color del suelo con la forma de la parcela: el dibujo no la cubre entera (la escalera no
cae en la pestaña y el tejado no llega al fondo) y así no asoma su contorno.
Uso: python3 scripts/safari_sprites.py
"""
import json
from pathlib import Path

from PIL import Image

from waikiki_sprites import cutout  # mismo recorte del fondo blanco

ROOT = Path(__file__).resolve().parent.parent
KIT = ROOT / 'art' / 'safari_kit'
SPRITES = ROOT / 'public' / 'sprites' / 'board'
LAYOUT = ROOT / 'src' / 'game' / 'layout.json'

# Parcelas en px del tablero de 2508 (x0, y0, x1, y1), pestañas incluidas.
PLOTS = {1: (26, 1803, 208, 2050), 2: (26, 2088, 208, 2328), 3: (96, 2352, 395, 2508)}
# Ancho del dibujo respecto a su parcela (un poco más, para tapar el contorno), estirado en
# vertical (el dibujo salió algo menos profundo que la parcela) y bajada de su base (px).
FIT = {1: (1.08, 1.12, 8), 2: (1.08, 1.12, 8), 3: (1.06, 1.0, 6)}
SOURCES = {1: 'safari_2.png', 2: 'safari_2.png', 3: 'safari_3.png'}
# Forma de cada parcela para el parche: rectángulos (x0, y0, x1, y1) del cuerpo y de la pestaña.
SHAPES = {1: [(26, 1803, 161, 2050), (161, 1906, 208, 1938)],
          2: [(26, 2088, 161, 2328), (161, 2185, 208, 2217)],
          3: [(96, 2352, 395, 2508), (237, 2318, 262, 2352)]}
# Resolución de los sprites respecto a la del tablero (2508 px), para que se vean nítidos al
# ampliarlo; nunca más que el dibujo original.
HD = 3
OUTLINE = 16  # franja (px de 2508) a cada lado del borde: la línea y su sombra


def ground_patch(k: int, board: Image.Image) -> tuple[Image.Image, tuple[int, int]]:
    """Lo que tapa el contorno de la parcela k: un trozo del tablero en el que las líneas del
    contorno (por su color, rosado o morado, en una franja a lo largo del borde) se rellenan con el
    suelo de alrededor; lo demás, transparente (los árboles que pisan el borde siguen igual).
    Devuelve el parche y su esquina en el tablero de 2508."""
    import numpy as np
    from scipy import ndimage
    m = OUTLINE + 6
    x0, y0 = min(r[0] for r in SHAPES[k]) - m, min(r[1] for r in SHAPES[k]) - m
    x1, y1 = max(r[2] for r in SHAPES[k]) + m, max(r[3] for r in SHAPES[k]) + m
    im = np.asarray(board.crop((x0, y0, x1, y1)).convert('RGB')).astype(np.float32)
    h, w = im.shape[:2]
    # Franja del borde: a menos de OUTLINE px de algún lado de los rectángulos (y no en su interior común).
    inside = np.zeros((h, w), bool)
    for a, b, c, d in SHAPES[k]:
        inside[b - y0:d - y0 + 1, a - x0:c - x0 + 1] = True
    band = ndimage.binary_dilation(inside, iterations=OUTLINE) & ~ndimage.binary_erosion(inside, iterations=OUTLINE)
    r, g, bl = im[..., 0], im[..., 1], im[..., 2]
    # El suelo de cada sitio (rosa o la hierba amarillenta de arriba): la mediana de una ventana
    # bastante más ancha que la línea, que así desaparece. La línea (y su filo claro) es lo que se
    # aparta de ese suelo, salvo lo verde (arbustos).
    local = np.dstack([ndimage.median_filter(im[..., c], size=25) for c in range(3)])
    far = np.abs(im - local).sum(axis=2) > 7
    green = (g > r + 12) | ((g > bl + 25) & (r < 215))
    line = band & far & ~green
    hole = ndimage.binary_dilation(line, iterations=2) & band  # y el borde suavizado de la línea
    # Relleno: ese suelo, suavizado (copiar el píxel más cercano dejaba vetas y trozos de arbusto).
    out = np.dstack([ndimage.gaussian_filter(local[..., c], 2) for c in range(3)])
    # Borde difuminado: un corte seco dejaba un hilo claro donde acaba la franja.
    alpha = np.maximum(ndimage.gaussian_filter(hole.astype(np.float32), 2.5) * 1.8, ndimage.binary_erosion(hole) * 1.0)
    rgba = np.dstack([out.clip(0, 255), (alpha.clip(0, 1) * 255)]).astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA'), (x0, y0)


def main():
    layout = json.loads(LAYOUT.read_text())
    boxes = layout['hotels']['safari']['buildings']
    board = Image.open(ROOT / 'public' / 'board.webp').convert('RGB')
    for k, (x0, _, x1, y1) in PLOTS.items():
        src = KIT / SOURCES[k]
        if not src.exists():
            print(f'parcela {k}: falta {src.name}, sigue el bloque provisional')
            continue
        im = cutout(src)
        fw, sy, drop = FIT[k]
        w = (x1 - x0) * fw
        h = im.height * w / im.width * sy
        hd = min(HD, im.width / w)
        bld = im.resize((round(w * hd), round(h * hd)), Image.LANCZOS)
        # Centrado y con la base sobre la parcela (px de 2508); el parche, en su sitio debajo.
        bx, by = round(((x0 + x1) / 2 - w / 2) * hd), round((y1 + drop - h) * hd)
        patch, (px, py) = ground_patch(k, board)
        patch = patch.resize((round(patch.width * hd), round(patch.height * hd)), Image.LANCZOS)
        px, py = round(px * hd), round(py * hd)
        left, top = min(bx, px), min(by, py)
        right, bottom = max(bx + bld.width, px + patch.width), max(by + bld.height, py + patch.height)
        sprite = Image.new('RGBA', (right - left, bottom - top), (0, 0, 0, 0))
        sprite.alpha_composite(patch, (px - left, py - top))
        sprite.alpha_composite(bld, (bx - left, by - top))
        name = f'building_safari_{k}.webp'
        sprite.save(SPRITES / name, quality=90)
        print('public/sprites/board/' + name)
        # En px del tablero de 1254 (los de layout.json).
        u = 2 * hd  # px del sprite por unidad de layout.json
        boxes[k - 1] = {'x': round(left / u, 1), 'y': round(top / u, 1), 'w': round(sprite.width / u, 1),
                        'img': '/sprites/board/' + name}
    LAYOUT.write_text(json.dumps(layout, indent=2, ensure_ascii=False) + '\n')
    print('src/game/layout.json: Safari colocado')


if __name__ == '__main__':
    main()
