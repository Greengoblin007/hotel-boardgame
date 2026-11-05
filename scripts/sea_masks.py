#!/usr/bin/env python3
"""Máscaras del mar de las dos playas del lateral derecho del tablero, para el oleaje.

Escribe en public/sprites/board/:
  sea_mask.png    el agua (para los destellos que van hacia la orilla)
  shore_near_N.png  una franja de espuma justo en la orilla de la playa N (0 = la de en medio,
                    1 = la de la esquina): cada playa tiene sus propias olas
  shore_far_N.png   otra franja algo más adentro de la arena (hasta donde llega la ola)
Uso: python3 scripts/sea_masks.py
"""
from collections import deque
from pathlib import Path

from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BOARD = ROOT / 'public' / 'board.webp'
OUT = ROOT / 'public' / 'sprites' / 'board'
SIZE = 1254


def water_masks() -> list[Image.Image]:
    img = Image.open(BOARD).convert('RGB').resize((SIZE, SIZE), Image.BOX)
    px = img.load()
    water = bytearray(SIZE * SIZE)
    for y in range(SIZE):
        for x in range(SIZE):
            r, g, b = px[x, y]
            if b > 185 and b - r > 30 and g - r > 12:
                water[y * SIZE + x] = 1
    # Solo las manchas del mar: pegadas al borde derecho o a la esquina de abajo a la derecha.
    seen = bytearray(SIZE * SIZE)
    masks = []
    for s in range(SIZE * SIZE):
        if not water[s] or seen[s]:
            continue
        comp, q = [], deque([s])
        seen[s] = 1
        while q:
            i = q.popleft()
            comp.append(i)
            x, y = i % SIZE, i // SIZE
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                j = ny * SIZE + nx
                if 0 <= nx < SIZE and 0 <= ny < SIZE and water[j] and not seen[j]:
                    seen[j] = 1
                    q.append(j)
        if len(comp) < 400:
            continue
        right = max(i % SIZE for i in comp)
        cx = sum(i % SIZE for i in comp) / len(comp)
        cy = sum(i // SIZE for i in comp) / len(comp)
        if right >= SIZE - 3 and cx > SIZE * 0.8 and cy > SIZE * 0.55:
            print(f'  mar: {len(comp)} px, centro ({cx:.0f}, {cy:.0f})')
            mask = Image.new('L', (SIZE, SIZE), 0)
            m = mask.load()
            for i in comp:
                m[i % SIZE, i // SIZE] = 255
            masks.append((cy, mask.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))))
    return [m for _, m in sorted(masks, key=lambda t: t[0])]


def save_alpha(mask: Image.Image, name: str, blur: float):
    out = Image.new('RGBA', (SIZE, SIZE), (255, 255, 255, 0))
    out.putalpha(mask.filter(ImageFilter.GaussianBlur(blur)))
    out.save(OUT / name, optimize=True)
    print(name)


def grow(mask: Image.Image, px: int) -> Image.Image:
    for _ in range(px // 2):
        mask = mask.filter(ImageFilter.MaxFilter(5))
    return mask


def main():
    seas = water_masks()
    allsea = seas[0]
    for m in seas[1:]:
        allsea = ImageChops.lighter(allsea, m)
    save_alpha(allsea.filter(ImageFilter.MinFilter(3)), 'sea_mask.png', 1.5)
    # Franjas de la orilla de cada playa, medidas desde el borde del agua hacia la arena.
    for n, sea in enumerate(seas):
        inner = sea.filter(ImageFilter.MinFilter(5))
        near = ImageChops.subtract(grow(sea, 6), inner)
        far = ImageChops.subtract(grow(sea, 14), grow(sea, 6))
        save_alpha(near, f'shore_near_{n}.png', 1.5)
        save_alpha(far, f'shore_far_{n}.png', 2)


if __name__ == '__main__':
    main()
