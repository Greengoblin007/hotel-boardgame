#!/usr/bin/env python3
"""Genera el favicon (una H amarilla con relieve, como el título de la portada).

Escribe public/favicon.svg, public/favicon-32.png y public/apple-touch-icon.png.
Uso: python3 scripts/make_favicon.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'

BG = '#1b1032'
# Capas del relieve, de la más cercana a la más profunda (como en la portada).
EXTRUDE = ['#e26a00', '#c94f00', '#a83800', '#7a1f00']
GRADIENT = [(0.0, (255, 251, 224)), (0.3, (255, 225, 74)), (0.58, (255, 196, 0)), (1.0, (255, 157, 0))]

# La H en una rejilla de 64×64: dos barras y el travesaño.
H = [(14, 9), (26, 9), (26, 23), (38, 23), (38, 9), (50, 9), (50, 46), (38, 46), (38, 33), (26, 33), (26, 46), (14, 46)]


def svg() -> str:
    pts = lambda dy: ' '.join(f'{x},{y + dy}' for x, y in H)
    stops = ''.join(f'<stop offset="{o}" stop-color="rgb{c}"/>' for o, c in GRADIENT)
    layers = ''.join(f'<polygon points="{pts(len(EXTRUDE) - i)}" fill="{c}"/>' for i, c in enumerate(reversed(EXTRUDE)))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient></defs>
  <rect width="64" height="64" rx="14" fill="{BG}"/>
  {layers}
  <polygon points="{pts(0)}" fill="url(#g)" stroke="#fff6c2" stroke-width="0.6" stroke-linejoin="round"/>
</svg>
'''


def gradient_color(t: float):
    for (o1, c1), (o2, c2) in zip(GRADIENT, GRADIENT[1:]):
        if t <= o2:
            k = (t - o1) / (o2 - o1)
            return tuple(round(a + (b - a) * k) for a, b in zip(c1, c2))
    return GRADIENT[-1][1]


def png(size: int, path: Path):
    s = 8  # sobremuestreo para bordes suaves
    big = size * s
    k = big / 64
    img = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, big - 1, big - 1], radius=14 * k, fill=BG)
    poly = lambda dy: [(x * k, (y + dy) * k) for x, y in H]
    for i, c in enumerate(reversed(EXTRUDE)):
        d.polygon(poly(len(EXTRUDE) - i), fill=c)
    # Cara superior con degradado vertical.
    mask = Image.new('L', (big, big), 0)
    ImageDraw.Draw(mask).polygon(poly(0), fill=255)
    grad = Image.new('RGBA', (big, big))
    gd = ImageDraw.Draw(grad)
    y0, y1 = 9 * k, 46 * k
    for y in range(big):
        t = min(1, max(0, (y - y0) / (y1 - y0)))
        gd.line([(0, y), (big, y)], fill=gradient_color(t) + (255,))
    img.paste(grad, (0, 0), mask)
    img.resize((size, size), Image.LANCZOS).save(path, optimize=True)
    print(path.relative_to(ROOT), size)


def main():
    (PUBLIC / 'favicon.svg').write_text(svg())
    print('public/favicon.svg')
    png(32, PUBLIC / 'favicon-32.png')
    png(180, PUBLIC / 'apple-touch-icon.png')
    png(512, ROOT / 'art' / 'favicon-512.png')  # vista previa grande (no se publica)


if __name__ == '__main__':
    main()
