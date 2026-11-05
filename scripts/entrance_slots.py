#!/usr/bin/env python3
"""Detecta en el tablero el rectángulo negro de cada lado de cada casilla.

Las entradas amarillas se dibujan exactamente encima de esos rectángulos.
Para cada casilla de src/game/board.ts y cada lado (interior/exterior):
  1. desde el centro de la casilla se avanza hacia ese lado hasta dar con negro;
  2. se rellena esa mancha negra (las líneas finas de separación la delimitan);
  3. con sus píxeles se calcula centro, orientación (PCA), largo y grosor.

Escribe src/game/entrances.json (coordenadas de un tablero de 1254 px).
Uso: python3 scripts/entrance_slots.py [--debug imagen.png]
"""
import json
import re
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BOARD = ROOT / 'public' / 'board.webp'
OUT = ROOT / 'src' / 'game' / 'entrances.json'
BOARD_PX = 1254
BLACK = 25      # luminancia máxima: el negro de los rectángulos es casi puro (0-10)
MAX_REACH = 170  # px (imagen completa) que se buscan hacia cada lado
MAX_FILL = 60000


def spaces():
    src = (ROOT / 'src' / 'game' / 'board.ts').read_text()
    rows = re.findall(r"\['(\w+)', (\d+), (\d+), (?:'(\w+)'|null), (?:'(\w+)'|null)\]", src)
    return [(k, int(x), int(y)) for k, x, y, *_ in rows]


def main():
    im = np.asarray(Image.open(BOARD).convert('L'), dtype=np.int16)
    H, W = im.shape
    scale = W / BOARD_PX
    sp = spaces()
    arrow = len(sp) - 1  # la casilla de la flecha va al final de la lista (31)
    nxt_of = lambda i: arrow if i == 30 else 1 if i == arrow else i + 1
    prv_of = lambda i: arrow if i == 1 else 30 if i == arrow else i - 1
    black = im < BLACK
    taken = np.zeros_like(black)
    result = {}
    for i in range(1, len(sp)):
        _, x, y = sp[i]
        prev = sp[prv_of(i)]
        nxt = sp[nxt_of(i)]
        tx, ty = nxt[1] - prev[1], nxt[2] - prev[2]
        L = (tx * tx + ty * ty) ** 0.5
        nx, ny = -ty / L, tx / L  # normal hacia el interior del circuito
        cx, cy = x * scale, y * scale
        slots = {}
        for side, sgn in (('inner', 1), ('outer', -1)):
            seed = None
            for d in range(4, MAX_REACH):
                px, py = int(cx + sgn * nx * d), int(cy + sgn * ny * d)
                if 0 <= px < W and 0 <= py < H and black[py, px]:
                    # que no sea un trazo fino: pedir unos píxeles negros seguidos
                    run = sum(
                        1 for k in range(16)
                        if 0 <= int(py + sgn * ny * k) < H and 0 <= int(px + sgn * nx * k) < W
                        and black[int(py + sgn * ny * k), int(px + sgn * nx * k)]
                    )
                    if run >= 15:  # un trazo fino de icono no llega
                        seed = (px, py)
                        break
            if not seed:
                continue
            # Relleno de la mancha negra.
            pts = []
            q = deque([seed])
            seen = {seed}
            while q and len(pts) < MAX_FILL:
                px, py = q.popleft()
                pts.append((px, py))
                for qx, qy in ((px + 1, py), (px - 1, py), (px, py + 1), (px, py - 1)):
                    if (qx, qy) in seen or not (0 <= qx < W and 0 <= qy < H):
                        continue
                    if (qx - cx) ** 2 + (qy - cy) ** 2 > (MAX_REACH * 1.6) ** 2:
                        continue
                    if black[qy, qx]:
                        seen.add((qx, qy))
                        q.append((qx, qy))
            P = np.array(pts, dtype=float)
            c = P.mean(axis=0)
            cov = np.cov((P - c).T)
            w, v = np.linalg.eigh(cov)
            axis = v[:, 1]  # dirección principal (a lo largo de la casilla)
            perp = v[:, 0]
            a = (P - c) @ axis
            b = (P - c) @ perp
            # Percentiles para no dejarse llevar por bordes dentados.
            a0, a1 = np.percentile(a, [1, 99])
            b0, b1 = np.percentile(b, [2, 98])
            center = c + axis * (a0 + a1) / 2 + perp * (b0 + b1) / 2
            angle = float(np.degrees(np.arctan2(axis[1], axis[0])))
            # Contorno real: en estaciones finas a lo largo del tramo se toma el borde
            # superior e inferior de la mancha (sigue arcos y extremos en diagonal).
            top, bottom = [], []
            for st in np.linspace(a.min() + 1, a.max() - 1, 28):
                sel = np.abs(a - st) < 1.6
                if sel.sum() < 2:
                    continue
                bs = b[sel]
                top.append(c + axis * st + perp * (bs.min() - 0.5))
                bottom.append(c + axis * st + perp * (bs.max() + 0.5))
            ring = [*top, *bottom[::-1]]
            poly = [[round(q[0] / scale, 1), round(q[1] / scale, 1)] for q in ring]
            slots[side] = {
                'x': round(center[0] / scale, 1), 'y': round(center[1] / scale, 1),
                'len': round((a1 - a0) / scale, 1), 'thick': round((b1 - b0) / scale, 1),
                'angle': round(angle, 1), 'poly': poly,
            }
            for px, py in pts:
                taken[py, px] = True
        result[str(i)] = slots

    OUT.write_text(json.dumps(result, indent=1) + '\n')
    print('escrito', OUT.relative_to(ROOT))

    if '--debug' in sys.argv:
        dbg = Image.open(BOARD).convert('RGB').resize((BOARD_PX, BOARD_PX))
        d = ImageDraw.Draw(dbg, 'RGBA')
        for slots in result.values():
            for s in slots.values():
                d.polygon([tuple(c) for c in s['poly']], fill=(255, 210, 0, 200), outline=(255, 0, 0, 255))
        dbg.save(sys.argv[sys.argv.index('--debug') + 1])


if __name__ == '__main__':
    main()
