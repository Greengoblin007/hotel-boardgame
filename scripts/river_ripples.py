#!/usr/bin/env python3
"""Textura de ondas del río (public/sprites/board/river_ripples.png): destellos blancos finos y
ondulados sobre transparente, que se repite sin costuras. Uso: python3 scripts/river_ripples.py
"""
import math
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'sprites' / 'board' / 'river_ripples.png'
N = 256


def main():
    img = Image.new('L', (N, N), 0)
    px = img.load()
    tau = 2 * math.pi
    for y in range(N):
        for x in range(N):
            u, v = x / N, y / N
            # Crestas de onda: líneas casi horizontales que serpentean (todo con nº entero de
            # ciclos por tesela, así se repite sin costura).
            w = math.sin(tau * (4 * v + 0.18 * math.sin(tau * (2 * u + v)) + 0.06 * math.sin(tau * 3 * u)))
            crest = max(0.0, w) ** 30
            # Las crestas salen a trozos sueltos (destellos cortos), no como rayas continuas.
            patch = (0.5 + 0.5 * math.sin(tau * (3 * u + 0.4 * math.sin(tau * 2 * v)))) * (0.5 + 0.5 * math.sin(tau * (2 * v - u)))
            px[x, y] = min(255, int(255 * crest * patch ** 2.5))
    img = img.filter(ImageFilter.GaussianBlur(0.8))
    out = Image.new('RGBA', (N, N), (255, 255, 255, 0))
    out.putalpha(img)
    out.save(OUT, optimize=True)
    print(OUT)


if __name__ == '__main__':
    main()
