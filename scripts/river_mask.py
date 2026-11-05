#!/usr/bin/env python3
"""Máscara del río del tablero, para animar sus aguas encima (public/sprites/board/river_mask.png).

Toma los píxeles azul claro del agua y se queda con las manchas grandes (el circuito y los puentes
parten el río en tramos), sin el mar de la esquina; luego suaviza el borde. Uso: python3 scripts/river_mask.py
"""
from collections import deque
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BOARD = ROOT / 'public' / 'board.webp'
OUT = ROOT / 'public' / 'sprites' / 'board' / 'river_mask.png'
WORK = 627  # se analiza a 1/4 del tablero (2508 px)
SIZE = 1254  # tamaño de la máscara final
MIN_PIECE = 250  # px (a 1/4): menos es un detalle azul, no río
RIVER_PIECES = 3  # el circuito parte el río en tres tramos


def main():
    small = Image.open(BOARD).convert('RGB').resize((WORK, WORK), Image.BOX)
    px = small.load()
    water = [[False] * WORK for _ in range(WORK)]
    for y in range(WORK):
        for x in range(WORK):
            r, g, b = px[x, y]
            water[y][x] = b > 185 and b - r > 30 and g - r > 12
    # Manchas conectadas grandes = tramos del río.
    seen = [[False] * WORK for _ in range(WORK)]
    best: list[tuple[int, int]] = []
    pieces = []
    for sy in range(WORK):
        for sx in range(WORK):
            if not water[sy][sx] or seen[sy][sx]:
                continue
            comp, q = [], deque([(sx, sy)])
            seen[sy][sx] = True
            while q:
                x, y = q.popleft()
                comp.append((x, y))
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < WORK and 0 <= ny < WORK and water[ny][nx] and not seen[ny][nx]:
                        seen[ny][nx] = True
                        q.append((nx, ny))
            mx = sum(p[0] for p in comp) / len(comp)
            my = sum(p[1] for p in comp) / len(comp)
            sea = mx > WORK * 0.8 and my > WORK * 0.75  # el mar de la esquina de abajo a la derecha
            if len(comp) >= MIN_PIECE and not sea:
                pieces.append((len(comp), round(mx), round(my), comp))
    # Los tres tramos grandes son el río (lo demás: el logo del L'Etoile, cuadritos azules, el mar).
    pieces.sort(key=lambda p: -p[0])
    print('tramos (px, centro):', [p[:3] for p in pieces])
    for p in pieces[:RIVER_PIECES]:
        best += p[3]
    mask = Image.new('L', (WORK, WORK), 0)
    m = mask.load()
    for x, y in best:
        m[x, y] = 255
    # Cerrar huecos (reflejos claros dentro del agua) y encoger un poco: el brillo no debe
    # pisar la orilla dibujada.
    mask = mask.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(7))
    mask = mask.resize((SIZE, SIZE), Image.BICUBIC).filter(ImageFilter.GaussianBlur(2))
    out = Image.new('RGBA', (SIZE, SIZE), (255, 255, 255, 0))
    out.putalpha(mask)
    out.save(OUT, optimize=True)
    print(OUT, len(best), 'px de agua (a 1/4)')


if __name__ == '__main__':
    main()
