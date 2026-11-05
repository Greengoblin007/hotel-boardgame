#!/usr/bin/env python3
"""Redibuja como rectángulos curvos las entradas de src/game/entrances.json que salieron mal.

El contorno de cada entrada sale de rellenar la banda negra del tablero (entrance_slots.py), y
en algunas esquinas el relleno se cuela por las líneas de separación: picos triangulares. Aquí
cada lado largo se ajusta a una curva suave (parábola) con el tramo central, cada extremo a la
línea de separación real, y las esquinas salen de cruzarlos: un rectángulo con la curva del
circuito, sin picos.

Los extremos se buscan en el propio tablero: desde el centro se avanza a lo largo de la banda, a
varias alturas, hasta dar con la línea de separación (donde se acaba el negro), y se ajusta una
recta por esos puntos. (Sacarlos del contorno detectado dejaba una cuña negra cuando el relleno
se había quedado corto en una punta.)

Uso: python3 scripts/fix_entrances.py 5i 5e 10e …   (i = lado interior, e = exterior; all = todas)
     --preview imagen.jpg   antes y después de cada una
"""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
JSON = ROOT / 'src' / 'game' / 'entrances.json'
STEPS = 24  # puntos por lado largo
GROW = 1.2  # px (tablero de 1254) que se agranda por los lados largos
END_GROW = 2.5  # y por los extremos (si el extremo sale del contorno detectado)
END_GROW_BOARD = 0.5  # (si sale del tablero ya llega al final del negro: más taparía la separación)


BLACK = 45  # luminancia máxima del negro de la banda (las líneas de separación son más claras)
_board = None


def board_lum():
    global _board
    if _board is None:
        from PIL import Image
        im = Image.open(ROOT / 'public' / 'board.webp').convert('L')
        _board = (np.asarray(im, dtype=np.int16), im.width / 1254)
    return _board


def end_from_board(c, ax, ay, mid, half, sign, reach):
    """Recta del extremo (u = a + b·v): siguiendo la curva de la banda (`mid`, `half`: su centro y
    medio grosor según u), a varias alturas, hasta dónde llega el negro hacia `sign`."""
    lum, k = board_lum()
    H, W = lum.shape
    us, vv = [], []
    for f in np.linspace(-0.7, 0.7, 9):  # alturas repartidas por la banda (sin sus bordes)
        last = None
        for step in np.arange(0, reach, 0.25):
            uu = sign * step
            v = np.polyval(mid, uu) + f * np.polyval(half, uu)
            x, y = (c + uu * ax + v * ay) * k
            xi, yi = int(round(x)), int(round(y))
            if not (0 <= xi < W and 0 <= yi < H):
                break
            if lum[yi, xi] < BLACK:
                last = (uu, v)
            elif last is not None and step - abs(last[0]) > 0.5:  # se acaba el negro: la separación
                break
        if last is not None:
            us.append(last[0])
            vv.append(last[1])
    if len(us) < 3:
        return None
    us, vv = np.array(us), np.array(vv)
    # Sin los que se escapan (un hueco de la separación deja seguir al negro de al lado).
    keep = np.abs(us - np.median(us)) < 6
    return np.polyfit(vv[keep], us[keep], 1) if keep.sum() >= 3 else None


def clean(slot: dict) -> list:
    pts = np.array(slot['poly'], dtype=float)
    c = np.array([slot['x'], slot['y']])
    t = np.radians(slot['angle'])
    ax = np.array([np.cos(t), np.sin(t)])      # a lo largo
    ay = np.array([-np.sin(t), np.cos(t)])     # a lo ancho
    u = (pts - c) @ ax
    v = (pts - c) @ ay
    L = u.max() - u.min()
    lo, hi = u.min(), u.max()
    # Bordes largos: parábolas ajustadas solo con el tramo central (los picos están en las esquinas).
    core = (u > lo + 0.18 * L) & (u < hi - 0.18 * L)
    mid = np.polyfit(u[core], v[core], 2)  # (solo con el tramo central: los picos la torcían)
    side = v > np.polyval(mid, u)
    top = np.polyfit(u[core & side], v[core & side], 2)
    bot = np.polyfit(u[core & ~side], v[core & ~side], 2)
    # Extremos: la línea de separación real (u = a + b·v), ajustada con los puntos del extremo que
    # quedan dentro de la banda (sin los de las esquinas, que es donde se cuelan los picos).
    def end_line(near):
        sel = near & (np.abs(v - np.polyval(mid, u)) < 0.32 * (np.polyval(top, u) - np.polyval(bot, u)))
        if sel.sum() < 2:
            sel = near
        if np.ptp(v[sel]) < 1e-6:
            return np.array([0.0, float(np.median(u[sel]))])
        return np.polyfit(v[sel], u[sel], 1)
    left = end_line(u < lo + 0.12 * L)
    right = end_line(u > hi - 0.12 * L)
    # En el tablero, siguiendo la curva de la banda (centro y medio grosor según u).
    centre = (top + bot) / 2
    half = np.abs(top - bot) / 2
    grow = {'left': END_GROW, 'right': END_GROW}
    for name, sign in (('left', -1), ('right', 1)):
        line = end_from_board(c, ax, ay, centre, half, sign, L * 0.5 + 25)
        # (Solo si cae cerca del detectado: más lejos, se ha colado por la separación.)
        old = left if name == 'left' else right
        if line is not None and abs(np.polyval(line, 0) - np.polyval(old, 0)) <= 8:
            if name == 'left': left = line
            else: right = line
            grow[name] = END_GROW_BOARD
    def corner(line, edge, u_guess):
        # Donde el borde curvo cruza la línea del extremo (u = a + b·v con v = edge(u)): se busca
        # recorriendo el borde cerca del extremo (iterar divergía en las entradas muy curvas).
        uu = np.linspace(u_guess - 0.3 * L, u_guess + 0.3 * L, 2001)
        gap = np.abs(uu - np.polyval(line, np.polyval(edge, uu)))
        return float(uu[np.argmin(gap)])
    # Un poco hacia fuera (bordes y extremos): el contorno detectado queda un pelo por dentro de
    # la banda negra y dejaba una rendija negra en las puntas.
    out = 1.0 if np.polyval(top, 0) > np.polyval(bot, 0) else -1.0
    top = top + np.array([0, 0, out * GROW])
    bot = bot - np.array([0, 0, out * GROW])
    left = left - np.array([0, grow['left']])
    right = right + np.array([0, grow['right']])
    ul_t, ul_b = corner(left, top, lo), corner(left, bot, lo)
    ur_t, ur_b = corner(right, top, hi), corner(right, bot, hi)
    to_xy = lambda uu, vv: c + uu * ax + vv * ay
    top_side = [to_xy(uu, np.polyval(top, uu)) for uu in np.linspace(ul_t, ur_t, STEPS)]
    bot_side = [to_xy(uu, np.polyval(bot, uu)) for uu in np.linspace(ur_b, ul_b, STEPS)]
    poly = np.vstack(top_side + bot_side)
    return [[round(float(x), 1), round(float(y), 1)] for x, y in poly]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    preview = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    if preview:
        args = [a for a in args if a != preview]
    data = json.loads(JSON.read_text())
    before = {}
    if args == ['all']:
        args = [f'{sp}{"i" if side == "inner" else "e"}' for sp, sides in data.items() for side in sides]
    for key in args:
        sp, side = key[:-1], {'i': 'inner', 'e': 'outer'}[key[-1]]
        slot = data[sp][side]
        before[key] = slot['poly']
        slot['poly'] = clean(slot)
        print(f'{key}: {len(before[key])} → {len(slot["poly"])} puntos')
    JSON.write_text(json.dumps(data, indent=1) + '\n')
    if preview:
        from PIL import Image, ImageDraw, ImageFont
        board = Image.open(ROOT / 'public' / 'board.webp').convert('RGBA')
        k = board.width / 1254
        f = ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Bold.ttf', 22)
        tiles = []
        for key in args:
            sp, side = key[:-1], {'i': 'inner', 'e': 'outer'}[key[-1]]
            s = data[sp][side]
            box = (int((s['x'] - 75) * k), int((s['y'] - 75) * k), int((s['x'] + 75) * k), int((s['y'] + 75) * k))
            row = []
            for poly in (before[key], s['poly']):
                im = board.copy()
                ov = Image.new('RGBA', im.size, (0, 0, 0, 0))
                d = ImageDraw.Draw(ov)
                p = [(x * k, y * k) for x, y in poly]
                d.polygon(p, fill=(255, 226, 90, 200))
                d.line(p + [p[0]], fill=(220, 30, 30, 255), width=3)
                im.alpha_composite(ov)
                row.append(im.crop(box))
            w, h = row[0].size
            tile = Image.new('RGB', (w * 2 + 10, h + 34), 'white')
            tile.paste(row[0], (0, 34)); tile.paste(row[1], (w + 10, 34))
            ImageDraw.Draw(tile).text((8, 6), f'{key}: antes · después', fill='black', font=f)
            tiles.append(tile)
        cols = 3
        tw, th = tiles[0].size
        sheet = Image.new('RGB', (cols * (tw + 12), ((len(tiles) + cols - 1) // cols) * (th + 12)), '#ddd')
        for n, t in enumerate(tiles):
            sheet.paste(t, ((n % cols) * (tw + 12), (n // cols) * (th + 12)))
        sheet.save(preview, quality=88)
        print(preview)


if __name__ == '__main__':
    main()
