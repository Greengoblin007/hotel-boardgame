#!/usr/bin/env python3
"""Edificios del Taj Mahal: de los dibujos de art/tajmahal_kit/ al tablero.

- tajmahal_centro.png: el palacio principal (parcela 1, la del centro) en el estilo nuevo, rosa
  y pastel como el fondo del tablero: el conjunto entero (palacio, minaretes y jardín) en una pieza,
  ya sin fondo. Si no está, sigue el de antes (tajmahal_1.png).
- tajmahal_1.png: el palacio principal anterior (marfil).
- tajmahal_ala.png: el ala nueva de las parcelas 2 y 3 (el mismo dibujo en las dos), en el estilo
  del palacio nuevo (provisional: salió cortada por abajo y con las cúpulas grandes). Si no está,
  sigue la de antes (tajmahal_2.png). tajmahal_ala_v1.png: la primera prueba, más cargada.
- tajmahal_2.png: el ala anterior (marfil).

Las parcelas están giradas en diagonal y el dibujo es una vista isométrica: se escala, se apoya
por su esquina de abajo en la de la parcela y se inclina un poco (TILT) para cubrirla. Se pintan
de atrás adelante (`z`).
Uso: python3 scripts/tajmahal_sprites.py
"""
import json
from pathlib import Path

from PIL import Image

from waikiki_sprites import cutout  # mismo recorte del fondo blanco

ROOT = Path(__file__).resolve().parent.parent
KIT = ROOT / 'art' / 'tajmahal_kit'
SPRITES = ROOT / 'public' / 'sprites' / 'board'
LAYOUT = ROOT / 'src' / 'game' / 'layout.json'

# Interior de cada parcela en px del tablero de 2508 (esquinas: arriba, derecha, abajo, izquierda).
PLOTS = {
    1: [(1606, 2272), (1726, 2427), (1608, 2519), (1487, 2363)],
    2: [(1614, 2107), (1749, 2278), (1677, 2334), (1543, 2164)],
    3: [(1397, 2289), (1534, 2463), (1466, 2516), (1330, 2343)],
}
OUTLINE = 9  # grosor del contorno de la parcela (se tapa también)
# Ancho del dibujo respecto al de la parcela, y bajada de su base (px de 2508).
FIT = {1: (1.05, 12), 2: (1.12, 10), 3: (1.18, 16)}
# Giro de los tres dibujos (grados, en el sentido de las agujas del reloj): el dibujo es una vista
# isométrica y la parcela está girada; así la tapa entera sin deformarlo.
TILT = 9
# Lados de la base de cada dibujo (desde su esquina de abajo, px del dibujo recortado), medidos a
# mano: el palacio salió simétrico (34° y 34°) y el ala no (44° y 28°). El palacio se cizalla en
# vertical (las paredes siguen verticales) para que sus lados vayan paralelos a los del ala: así
# queda perpendicular a las alas, como las parcelas.
BASE_MAIN = ((-408, -274), (416, -284))
BASE_WING = ((-630, -604), (228, -120))


def align_main(im: Image.Image) -> Image.Image:
    """Cizallado vertical (x' = x, y' = c·x + d·y) que pone los lados de la base del palacio
    paralelos a los del ala."""
    (lx, ly), (rx, ry) = BASE_MAIN
    tl, tr = BASE_WING[0][1] / BASE_WING[0][0], BASE_WING[1][1] / BASE_WING[1][0]
    # Pendientes después: (c·x + d·y) / x para cada lado.
    import numpy as np
    c, d = np.linalg.solve([[lx, ly], [rx, ry]], [tl * lx, tr * rx])
    w, h = im.size
    top = min(0, c * w)
    out_h = round(max(d * h, d * h + c * w) - top)
    return im.transform((w, out_h), Image.AFFINE, (1, 0, 0, -c / d, 1 / d, top / d), resample=Image.BICUBIC)


# El palacio nuevo (tajmahal_centro.png): sin giro ni cizallado (ya va en la perspectiva de la
# parcela), el ancho de la parcela por este factor y su base, esta bajada (px de 2508).
CENTRO = KIT / 'tajmahal_centro.png'
CENTRO_FIT = (1.12, 6)
# Resolución del palacio y las alas nuevos respecto a la del tablero (2508 px): así se ven
# nítidos al ampliar el tablero.
HD = 3


def ground_patch(k: int) -> tuple[Image.Image, tuple[int, int]]:
    """Lo que tapa el contorno de la parcela k (el palacio nuevo no la cubre entera): un trozo del
    tablero en el que el borde verde (y su línea clara) se rellena con el suelo de al lado y el tono
    algo más rosado del interior se lleva al del suelo. No toca las otras parcelas ni su contorno.
    Devuelve el parche y su esquina en el tablero de 2508."""
    import numpy as np
    from PIL import ImageDraw
    from scipy import ndimage
    poly = PLOTS[k]
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    x0, y0, x1, y1 = min(xs) - 30, min(ys) - 30, max(xs) + 30, max(ys) + 30
    board = Image.open(ROOT / 'public' / 'board.webp').convert('RGB')
    im = np.asarray(board.crop((x0, y0, x1, y1))).astype(np.float32)
    h, w = im.shape[:2]

    def mask(polys):
        m = Image.new('L', (w, h), 0)
        for q in polys:
            ImageDraw.Draw(m).polygon([(x - x0, y - y0) for x, y in q], fill=1)
        return np.asarray(m) > 0
    plot = mask([poly])
    area = ndimage.binary_dilation(plot, iterations=OUTLINE + 4)
    area &= ~ndimage.binary_dilation(mask([q for j, q in PLOTS.items() if j != k]), iterations=12)
    ring = ndimage.binary_dilation(plot, iterations=2 * OUTLINE + 8) & ~ndimage.binary_dilation(plot, iterations=OUTLINE + 4)
    ground = np.median(im[ring], axis=0)
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    line = area & ((g > r + 4) | (b > r + 4) | (im.mean(axis=2) > ground.mean() + 7)
                   | ((np.abs(im - ground).sum(axis=2) > 40) & (g >= r - 10)))
    hole = ndimage.binary_dilation(line, iterations=2) & area
    _, (iy, ix) = ndimage.distance_transform_edt(hole, return_indices=True)
    out = im[iy, ix]
    inside = area & ~hole
    out[inside] = im[inside] + (ground - np.median(im[plot & ~hole], axis=0))
    alpha = ndimage.gaussian_filter(area.astype(np.float32), 1.2) * 255
    return Image.fromarray(np.dstack([out.clip(0, 255), alpha]).astype(np.uint8), 'RGBA'), (x0, y0)


def place_centro(poly) -> dict:
    """El palacio nuevo en la parcela 1: su punto más bajo sobre la esquina de abajo de la parcela,
    con el parche que tapa el contorno de la parcela debajo (en el mismo sprite)."""
    im = Image.open(CENTRO).convert('RGBA')
    im = im.crop(im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox())
    xs = [p[0] for p in poly]
    w = (max(xs) - min(xs)) * CENTRO_FIT[0] * HD
    bld = im.resize((round(w), round(im.height * w / im.width)), Image.LANCZOS)
    alpha = bld.getchannel('A').load()
    by = next(y for y in range(bld.height - 1, -1, -1) if any(alpha[x, y] > 128 for x in range(bld.width)))
    row = [x for x in range(bld.width) if alpha[x, by] > 128]
    bx = (row[0] + row[-1]) / 2
    bx0, by0 = round(poly[2][0] * HD - bx), round((poly[2][1] + CENTRO_FIT[1]) * HD - by)
    patch, (px, py) = ground_patch(1)
    patch = patch.resize((patch.width * HD, patch.height * HD), Image.LANCZOS)
    px, py = px * HD, py * HD
    left, top = min(bx0, px), min(by0, py)
    right, bottom = max(bx0 + bld.width, px + patch.width), max(by0 + bld.height, py + patch.height)
    sprite = Image.new('RGBA', (right - left, bottom - top), (0, 0, 0, 0))
    sprite.alpha_composite(patch, (px - left, py - top))
    sprite.alpha_composite(bld, (bx0 - left, by0 - top))
    name = 'building_tajmahal_1.webp'
    sprite.save(SPRITES / name, quality=90)
    print('public/sprites/board/' + name, f'(palacio nuevo, {sprite.width} px)')
    u = 2 * HD  # px del sprite por unidad de layout.json
    return {'x': round(left / u, 1), 'y': round(top / u, 1), 'w': round(sprite.width / u, 1),
            'img': '/sprites/board/' + name, 'z': Z[1]}


# El ala nueva (tajmahal_ala.png): ya va casi en la perspectiva de las parcelas, así que solo se
# escala y se aplasta un poco en vertical (las paredes siguen verticales) para que los dos lados de
# su base vayan sobre los de la parcela, agrandada este factor alrededor de su centro.
ALA = KIT / 'tajmahal_ala.png'
ALA_FIT = 1.08
# Lo más que se estira o aplasta en vertical (respecto al ancho) para cuadrar la base.
ALA_STRETCH = (0.88, 1.12)


def complete_base(im: Image.Image) -> Image.Image:
    """Si el dibujo sale cortado por abajo, rehace la esquina que falta: prolonga hacia abajo las
    dos líneas de la base (ajustadas en las columnas enteras de cada lado) y rellena cada columna
    cortada con su última fila (las paredes son verticales), con el contorno de la base encima."""
    import numpy as np
    from PIL import ImageDraw
    a = np.asarray(im)
    h, w = a.shape[:2]
    cut = np.nonzero(a[-1, :, 3] > 128)[0]
    if not len(cut):
        return im
    op = a[..., 3] > 128
    low = np.array([np.nonzero(op[:, x])[0].max() if op[:, x].any() else -1 for x in range(w)])
    lx = np.arange(int(w * 0.3), cut[0] - 15)
    rx = np.arange(cut[-1] + 15, int(w * 0.97))
    lf, rf = np.polyfit(lx, low[lx], 1), np.polyfit(rx, low[rx], 1)
    base = lambda x: min(np.polyval(lf, x), np.polyval(rf, x))
    pad = int(max(base(x) for x in cut) - h) + 4
    out = np.zeros((h + pad, w, 4), np.uint8)
    out[:h] = a
    for x in cut:
        out[h:round(base(x)), x] = a[h - 1, x]
    img = Image.fromarray(out, 'RGBA')
    edge = tuple(int(v) for v in np.median(a[np.nonzero(op)][::50, :3], axis=0) * 0.6) + (255,)
    ImageDraw.Draw(img).line([(x, base(x)) for x in range(cut[0] - 3, cut[-1] + 4)], fill=edge, width=3)
    return img


def base_corners(im: Image.Image) -> tuple[tuple[int, int], ...]:
    """Esquinas de abajo, izquierda y derecha de la base del dibujo: su punto más bajo y los más
    bajos de sus columnas de los extremos."""
    import numpy as np
    a = np.asarray(im.getchannel('A')) > 128
    cols = [(x, int(np.nonzero(a[:, x])[0].max())) for x in range(a.shape[1]) if a[:, x].any()]
    bottom = max(cols, key=lambda c: c[1])
    left = max(cols[:6], key=lambda c: c[1])
    right = max(cols[-6:], key=lambda c: c[1])
    return bottom, left, right


def place_ala(k: int, poly) -> dict:
    """El ala nueva en la parcela k: transformación x' = a·x, y' = c·x + d·y que lleva los lados de
    su base sobre los de la parcela, con el parche que tapa el contorno de la parcela debajo."""
    import numpy as np
    im = complete_base(cutout(ALA))
    (bx, by), (lx, ly), (rx, ry) = base_corners(im)
    cx, cy = sum(p[0] for p in poly) / 4, sum(p[1] for p in poly) / 4
    q = [(cx + (x - cx) * ALA_FIT, cy + (y - cy) * ALA_FIT) for x, y in poly]
    L = (q[3][0] - q[2][0], q[3][1] - q[2][1])
    R = (q[1][0] - q[2][0], q[1][1] - q[2][1])
    vl, vr = (lx - bx, ly - by), (rx - bx, ry - by)
    a = (vl[0] * L[0] + vr[0] * R[0]) / (vl[0] ** 2 + vr[0] ** 2)
    c, d = np.linalg.solve([vl, vr], [L[1], R[1]])
    if not ALA_STRETCH[0] <= d / a <= ALA_STRETCH[1]:
        # Sin deformarlo de más: la base cuadra lo que pueda y el parche tapa el resto.
        d = a * min(max(d / a, ALA_STRETCH[0]), ALA_STRETCH[1])
        c = (vl[0] * (L[1] - d * vl[1]) + vr[0] * (R[1] - d * vr[1])) / (vl[0] ** 2 + vr[0] ** 2)
    # Primero se reduce con un buen filtro (la transformación afín no suaviza al reducir y dejaba las
    # líneas finas dentadas) y luego se cizalla, ya a tamaño final (a HD veces la del tablero).
    s = a * HD
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    c, d = c / a, d / a
    w, h = im.size
    top = min(0, c * w)
    out = (w, round(max(d * h, d * h + c * w) - top))
    bld = im.transform(out, Image.AFFINE, (1, 0, 0, -c / d, 1 / d, top / d), resample=Image.BICUBIC)
    # Dónde cae la esquina de abajo del dibujo después de transformarlo.
    tx, ty = s * bx, c * s * bx + d * s * by - top
    bx0, by0 = round(q[2][0] * HD - tx), round(q[2][1] * HD - ty)
    patch, (px, py) = ground_patch(k)
    patch = patch.resize((patch.width * HD, patch.height * HD), Image.LANCZOS)
    px, py = px * HD, py * HD
    left, top = min(bx0, px), min(by0, py)
    right, bottom = max(bx0 + bld.width, px + patch.width), max(by0 + bld.height, py + patch.height)
    sprite = Image.new('RGBA', (right - left, bottom - top), (0, 0, 0, 0))
    sprite.alpha_composite(patch, (px - left, py - top))
    sprite.alpha_composite(bld, (bx0 - left, by0 - top))
    name = f'building_tajmahal_{k}.webp'
    sprite.save(SPRITES / name, quality=90)
    print('public/sprites/board/' + name, f'(ala nueva; alto al {d:.0%}, {sprite.width} px)')
    u = 2 * HD  # px del sprite por unidad de layout.json
    return {'x': round(left / u, 1), 'y': round(top / u, 1), 'w': round(sprite.width / u, 1),
            'img': '/sprites/board/' + name, 'z': Z[k]}


# Ajuste fino en horizontal (px de 2508) para que no asome el contorno de la parcela.
DX = {1: -12, 2: 0, 3: 0}
# Orden de pintado: el ala de atrás, luego el palacio y, delante, el ala de la izquierda.
Z = {2: 1, 1: 2, 3: 3}


def main():
    ims = {1: align_main(cutout(KIT / 'tajmahal_1.png')), 2: cutout(KIT / 'tajmahal_2.png')}
    boxes = []
    for k, poly in PLOTS.items():
        if k == 1 and CENTRO.exists():
            boxes.append(place_centro(poly))
            continue
        if k != 1 and ALA.exists():
            boxes.append(place_ala(k, poly))
            continue
        im = ims[1 if k == 1 else 2]
        xs = [p[0] for p in poly]
        w = (max(xs) - min(xs) + 2 * OUTLINE) * FIT[k][0]
        bld = im.resize((round(w), round(im.height * w / im.width)), Image.LANCZOS)
        # La esquina de abajo del dibujo (su punto más bajo) irá sobre la de abajo de la parcela.
        alpha = bld.getchannel('A').load()
        by = next(y for y in range(bld.height - 1, -1, -1) if any(alpha[x, y] > 100 for x in range(bld.width)))
        row = [x for x in range(bld.width) if alpha[x, by] > 100]
        bx = (row[0] + row[-1]) / 2
        # Inclinado alrededor de esa esquina para seguir el giro de la parcela.
        pad = 120
        big = Image.new('RGBA', (bld.width + 2 * pad, bld.height + 2 * pad), (0, 0, 0, 0))
        big.paste(bld, (pad, pad))
        big = big.rotate(-TILT, resample=Image.BICUBIC, center=(bx + pad, by + pad))
        box = big.getbbox()
        big = big.crop(box)
        ax, ay = poly[2][0] + DX[k], poly[2][1] + OUTLINE + FIT[k][1]
        x0, y0 = ax - (bx + pad - box[0]), ay - (by + pad - box[1])
        name = f'building_tajmahal_{k}.webp'
        big.save(SPRITES / name, quality=90)
        print('public/sprites/board/' + name)
        boxes.append({'x': round(x0 / 2, 1), 'y': round(y0 / 2, 1), 'w': round(big.width / 2, 1),
                      'img': '/sprites/board/' + name, 'z': Z[k]})
    (SPRITES / 'building_tajmahal_ala.webp').unlink(missing_ok=True)
    layout = json.loads(LAYOUT.read_text())
    layout['hotels']['tajmahal']['buildings'] = boxes
    LAYOUT.write_text(json.dumps(layout, indent=2, ensure_ascii=False) + '\n')
    print('src/game/layout.json: Taj Mahal colocado')


if __name__ == '__main__':
    main()
