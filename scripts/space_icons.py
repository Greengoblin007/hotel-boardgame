#!/usr/bin/env python3
"""Recorta del tablero el icono de cada tipo de casilla (para mostrarlo junto a los dados).

Escribe public/sprites/spaces/{buy,build,freeBuild,freeEntrance,arrow}.png.
Uso: python3 scripts/space_icons.py [--force]
(Sin --force no sobrescribe los que ya existen: algunos están retocados a mano.)
"""
import sys
from collections import deque
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BOARD = ROOT / 'public' / 'board.webp'
OUT = ROOT / 'public' / 'sprites' / 'spaces'

# Casilla de ejemplo de cada tipo: número de casilla, radio del recorte y giro extra (grados).
# En el tablero los iconos siguen la inclinación del circuito; se enderezan con el ángulo de
# la casilla (calculado con sus vecinas) y, si el dibujo va al revés, 180° más.
SOURCES = {
    'buy': (9, 33, 180),
    'build': (22, 44, 14),  # casco de frente, con cartabón y planos; +14° deja el ala horizontal
    'freeBuild': (10, 44, 180),  # en esa casilla la torre está dibujada al revés
    'freeEntrance': (18, 44, 'level'),  # se nivela su base recta automáticamente
    'arrow': (31, 62, 0),
}
ARROW_CENTER = (125, 565)  # el dibujo de la flecha no está en el centro de su casilla


def spaces():
    import re
    src = (ROOT / 'src' / 'game' / 'board.ts').read_text()
    rows = re.findall(r"\['(\w+)', (\d+), (\d+),", src)
    return [(int(x), int(y)) for _, x, y in rows]


def tilt(i: int) -> float:
    """Inclinación de la casilla i (grados, sentido horario en pantalla)."""
    import math
    sp = spaces()
    arrow = len(sp) - 1
    prev = arrow if i == 1 else 30 if i == arrow else i - 1
    nxt = arrow if i == 30 else 1 if i == arrow else i + 1
    (x0, y0), (x1, y1) = sp[prev], sp[nxt]
    a = math.degrees(math.atan2(y1 - y0, x1 - x0))
    # El icono va a lo largo de la casilla: se busca el giro más pequeño que lo deja horizontal.
    while a > 90: a -= 180
    while a < -90: a += 180
    return a


def is_bg(r, g, b, broad=False):
    lum = (r + g + b) / 3
    sat = max(r, g, b) - min(r, g, b)
    # Fondo de la casilla: solo su color melocotón (#fcecdc). Antes valía cualquier crema y el
    # relleno se comía los claros del propio dibujo (brillos, billetes), que quedaban blanquecinos.
    # La flecha está sobre la calzada, con bordes crema más claros: ahí sí vale cualquier crema.
    cream = abs(r - 252) + abs(g - 237) + abs(b - 221) < 34 or (broad and lum > 222 and sat < 45)
    dark = lum < 60 and sat < 30            # franjas negras del circuito
    grey = 150 < lum < 215 and sat < 18     # tramos grises / líneas
    return cream or dark or grey


def cut(img: Image.Image, broad: bool = False) -> Image.Image:
    img = img.convert('RGBA')
    w, h = img.size
    px = img.load()
    seen = bytearray(w * h)
    q = deque([(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)])
    while q:
        x, y = q.popleft()
        if seen[y * w + x]:
            continue
        seen[y * w + x] = 1
        r, g, b, a = px[x, y]
        if not is_bg(r, g, b, broad):
            continue
        px[x, y] = (r, g, b, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                q.append((nx, ny))
    # Quedarse con las piezas cercanas al centro (el dibujo y sus destellos) y quitar
    # restos de los bordes de la casilla, que quedan como trazos sueltos lejos del centro.
    alpha = img.getchannel('A').load()
    label = [0] * (w * h)
    keep = set()
    cx, cy, reach = w / 2, h / 2, min(w, h) * 0.36
    n = 0
    for sy in range(h):
        for sx in range(w):
            if alpha[sx, sy] <= 30 or label[sy * w + sx]:
                continue
            n += 1
            comp = []
            q = deque([(sx, sy)])
            label[sy * w + sx] = n
            while q:
                x, y = q.popleft()
                comp.append((x, y))
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h and not label[ny * w + nx] and alpha[nx, ny] > 30:
                        label[ny * w + nx] = n
                        q.append((nx, ny))
            mx = sum(p[0] for p in comp) / len(comp)
            my = sum(p[1] for p in comp) / len(comp)
            xs = [p[0] for p in comp]
            ys = [p[1] for p in comp]
            span = max(max(xs) - min(xs), max(ys) - min(ys)) + 1
            # Línea de borde: larga (cruza buena parte del recorte) y fina (poca área por longitud).
            is_line = span > min(w, h) * 0.55 and len(comp) / span < 6
            if not is_line and ((mx - cx) ** 2 + (my - cy) ** 2) ** 0.5 < reach and len(comp) > 6:
                keep.add(n)
    for y in range(h):
        for x in range(w):
            if alpha[x, y] > 30 and label[y * w + x] not in keep:
                r, g, b, _ = px[x, y]
                px[x, y] = (r, g, b, 0)
    bbox = img.getchannel('A').point(lambda a: 255 if a > 30 else 0).getbbox()
    return img.crop(bbox) if bbox else img


def level_angle(icon: Image.Image) -> float:
    """Giro que deja horizontal la base recta del dibujo (sin contar los destellos azules):
    el ángulo con el que la silueta queda más baja."""
    rgba = icon.convert('RGBA')
    mask = Image.new('L', rgba.size, 0)
    src, dst = rgba.load(), mask.load()
    for y in range(rgba.height):
        for x in range(rgba.width):
            r, g, b, a = src[x, y]
            if a > 60 and not (b > r + 25 and b > g):  # fuera los destellos azules
                dst[x, y] = 255
    best, best_h = 0.0, 10 ** 9
    for tenth in range(-900, 901, 5):  # de −90° a 90°, cada medio grado
        a = tenth / 10
        bbox = mask.rotate(a, expand=True).getbbox()
        if bbox and bbox[3] - bbox[1] < best_h:
            best, best_h = a, bbox[3] - bbox[1]
    return best


def main():
    board = Image.open(BOARD)
    k = board.width / 1254
    OUT.mkdir(parents=True, exist_ok=True)
    sp = spaces()
    for name, (i, r, extra) in SOURCES.items():
        x, y = ARROW_CENTER if name == 'arrow' else sp[i]
        crop = board.crop((round((x - r) * k), round((y - r) * k), round((x + r) * k), round((y + r) * k)))
        icon = cut(crop, broad=name == 'arrow')
        # PIL gira en sentido antihorario: girar «tilt» grados deshace la inclinación de la casilla.
        if extra == 'level':
            turn = level_angle(icon)
        else:
            turn = (0 if name == 'arrow' else tilt(i)) + extra
        if turn:
            icon = icon.rotate(turn, expand=True, resample=Image.BICUBIC)
            bbox = icon.getchannel('A').point(lambda a: 255 if a > 30 else 0).getbbox()
            icon = icon.crop(bbox)
        print(f'  casilla {i}: giro {turn:.1f}°')
        icon.thumbnail((128, 128), Image.LANCZOS)
        dest = OUT / f'{name}.png'
        # Los iconos se retocan a mano después (build y freeBuild, en octubre de 2026): no se
        # sobrescriben salvo con --force, para no perder esos retoques.
        if dest.exists() and '--force' not in sys.argv:
            print(f'{name}.png ya existe (retocado a mano): no se toca; --force para regenerarlo')
            continue
        icon.save(dest, optimize=True)
        print(f'{name}.png', icon.size)


if __name__ == '__main__':
    main()
