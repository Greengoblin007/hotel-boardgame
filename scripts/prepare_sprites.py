#!/usr/bin/env python3
"""Genera public/sprites/{cards,logos,money} a partir de los assets originales.

(Los edificios y parterres del tablero salen de whole.xcf: scripts/import_xcf.py.)

Quita los fondos lisos (relleno desde los bordes), recorta y reduce el tamaño.
(Los logos salen de logos/HD, ya preparados: solo se recortan y se reducen.)
Uso: python3 scripts/prepare_sprites.py
"""
from collections import deque
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'sprites'


def is_checker(r: int, g: int, b: int) -> bool:
    """Gris neutro claro u oscuro: el «fondo transparente» de cuadros pintado en la imagen."""
    lum = (r + g + b) / 3
    return max(r, g, b) - min(r, g, b) <= 14 and (lum >= 175 or lum <= 110)


def remove_background(im: Image.Image, tol: int = 28) -> Image.Image:
    """Hace transparente el fondo conectado con los bordes (liso o de cuadros)."""
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()
    # Si el borde es de cuadros, solo se quita gris neutro (sin encadenar tolerancias,
    # que se comerían los colores pastel del dibujo).
    corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
    checker = sum(is_checker(*c[:3]) for c in corners) >= 2
    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0)); q.append((x, h - 1))
    for y in range(h):
        q.append((0, y)); q.append((w - 1, y))
    # Color de referencia: el de cada píxel semilla (el fondo puede tener degradado).
    while q:
        x, y = q.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        r, g, b, a = px[x, y]
        if a < 20:
            px[x, y] = (0, 0, 0, 0)
        else:
            px[x, y] = (r, g, b, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                r2, g2, b2, a2 = px[nx, ny]
                if a2 < 20 or (is_checker(r2, g2, b2) if checker else abs(r2 - r) + abs(g2 - g) + abs(b2 - b) <= tol):
                    q.append((nx, ny))
    return im


def has_transparency(im: Image.Image) -> bool:
    if 'A' not in im.mode:
        return False
    return im.getchannel('A').getextrema()[0] < 20


def sprite(src: Path, name: str, size: int, cut_bg: bool = True):
    im = Image.open(src)
    if cut_bg and not has_transparency(im):
        im = remove_background(im)
    im = im.convert('RGBA')
    bbox = im.getchannel('A').point(lambda a: 255 if a > 24 else 0).getbbox()
    if bbox:
        im = im.crop(bbox)
    im.thumbnail((size, size), Image.LANCZOS)
    dest = OUT / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.suffix == '.webp':
        im.save(dest, quality=90, method=6)
    else:
        im.save(dest, optimize=True)
    print(f'{dest.relative_to(ROOT)} {im.size}')


def recolor_white(path: Path, rgb: tuple[int, int, int]):
    """Tiñe los píxeles blancos (letras) de un color, conservando su sombreado y transparencia.

    Se usó para el logo del Boomerang (letras blancas, pensadas para el fondo rojo del tablero
    original, que no se leían sobre los fondos claros); ahora ese logo se retoca a mano.
    """
    im = Image.open(path).convert('RGBA')
    px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a < 10:
                continue
            lum = (r + g + b) / 3
            sat = max(r, g, b) - min(r, g, b)
            if lum > 200 and sat < 40:  # blanco o gris muy claro: letra
                k = (255 - lum) / 55  # 0 = blanco puro, 1 = gris de sombra
                px[x, y] = (int(rgb[0] * (1 - 0.45 * k)), int(rgb[1] * (1 - 0.45 * k)), int(rgb[2] * (1 - 0.45 * k)), a)
    im.save(path, optimize=True)
    print(f'{path.relative_to(ROOT)} letras teñidas')


def plain(src: Path, name: str, width: int):
    im = Image.open(src).convert('RGBA')
    im.thumbnail((width, width * 4), Image.LANCZOS)
    dest = OUT / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, optimize=True)
    print(f'{dest.relative_to(ROOT)} {im.size}')


# Todas las tarjetas de hotel con el mismo tamaño y proporción (3:4): los originales varían
# un poco (de 1,31 a 1,38 de alto/ancho) y en la ficha del hotel quedaban a distinta altura.
# Se ajustan sin recortar (como mucho un 3 % de estiramiento, que no se nota).
CARD_SIZE = (448, 598)


def card(src: Path, name: str):
    im = Image.open(src).convert('RGBA').resize(CARD_SIZE, Image.LANCZOS)
    dest = OUT / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, optimize=True)
    print(f'{dest.relative_to(ROOT)} {im.size}')


def round_corners(path: Path, k: float = 0.07):
    """Esquinas redondeadas (radio = k × alto): para los logos que son un rectángulo opaco."""
    from PIL import ImageDraw
    im = Image.open(path).convert('RGBA')
    scale = 4  # máscara a 4× y reducida: borde suave
    mask = Image.new('L', (im.width * scale, im.height * scale), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), radius=round(im.height * k * scale), fill=255)
    mask = mask.resize(im.size, Image.LANCZOS)
    im.putalpha(ImageChops.darker(im.getchannel('A'), mask))
    im.save(path, quality=90, method=6)
    print(f'{path.relative_to(ROOT)} esquinas redondeadas')


# Logos: los de logos/HD (a mejor resolución y ya sin fondo), al doble del tamaño al que se
# ven como mucho, para que salgan nítidos en pantallas de alta densidad.
LOGO_SIZE = 640


def main():
    for f in sorted((ROOT / 'logos' / 'HD').glob('*_logo.png')):
        dest = f'logos/{f.stem.replace("_logo", "")}.webp'  # (en WebP pesan 5 veces menos)
        sprite(f, dest, LOGO_SIZE, cut_bg=False)
        # El del Safari es un rectángulo de rayas de cebra con fondo blanco (no se puede recortar).
        if f.stem == 'safari_logo':
            round_corners(OUT / dest)
    for f in sorted((ROOT / 'money').glob('*_better.png')):
        plain(f, f'money/{f.stem.replace("_better", "")}.png', 320)
    for f in sorted((ROOT / 'cards').glob('*_[AB].png')):
        card(f, f'cards/{f.stem}.png')


if __name__ == '__main__':
    main()
