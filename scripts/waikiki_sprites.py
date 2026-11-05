#!/usr/bin/env python3
"""Edificios del Waikiki: de los dibujos de art/waikiki_kit/ al tablero.

- waikiki_1.png: el edificio principal (parcela 1, la alta y estrecha).
- waikiki_2.png: el bungaló de las parcelas 2 a 5 (el mismo dibujo, ajustado a cada una).

Los dos son los pastel de octubre ya retocados y con fondo transparente: el principal sin el fondo
de cuadros que traía el JPEG ni el adorno del borde derecho del tejado, y el bungaló con los colores
del principal (*_original.jpeg: tal cual llegaron; *_antiguo.png: los de antes, marrones).

Quita el fondo blanco (y su sombra gris clara), recorta, guarda los sprites en
public/sprites/board/ y coloca los 5 edificios del Waikiki en src/game/layout.json.
Uso: python3 scripts/waikiki_sprites.py
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
KIT = ROOT / 'art' / 'waikiki_kit'
SPRITES = ROOT / 'public' / 'sprites' / 'board'
LAYOUT = ROOT / 'src' / 'game' / 'layout.json'

# Parcelas en px del tablero de 2508 (x0, y0, x1, y1), pestañas incluidas.
PLOTS = {1: (1831, 2128, 1955, 2493), 2: (2240, 1933, 2499, 2051), 3: (2204, 2088, 2461, 2198),
         4: (2155, 2260, 2429, 2384), 5: (1994, 2394, 2279, 2506)}
# Ancho del dibujo respecto a su parcela (un poco más, para tapar el contorno) y bajada de su base (px).
FIT = {1: (1.32, 8), 2: (1.12, 7), 3: (1.08, 10), 4: (1.14, 7), 5: (1.08, 10)}


def cutout(src: Path) -> Image.Image:
    rgba = Image.open(src)
    if rgba.mode == 'RGBA' and rgba.getchannel('A').getextrema()[0] < 255:
        return rgba.crop(rgba.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox())  # ya sin fondo
    im = np.asarray(Image.open(src).convert('RGB')).astype(np.int16)
    mn = im.min(axis=2)
    sat = im.max(axis=2) - mn
    # Fondo: casi blanco y sin color, conectado con los bordes de la imagen.
    lab, _ = ndimage.label((mn > 205) & (sat < 22))
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    bg = np.isin(lab, border[border > 0])
    alpha = ndimage.gaussian_filter(np.where(bg, 0, 255).astype(np.float32), 0.8)
    alpha[~bg] = 255
    img = Image.fromarray(np.dstack([im.astype(np.uint8), alpha.clip(0, 255).astype(np.uint8)]), 'RGBA')
    return img.crop(Image.fromarray(((alpha > 8) * 255).astype(np.uint8)).getbbox())


# Resolución de los sprites respecto a la del tablero (2508 px), para que se vean nítidos al
# ampliarlo; nunca más que el dibujo original.
HD = 3


def save(im: Image.Image, width: float, name: str):
    width = min(width * HD, im.width)
    im.resize((round(width), round(im.height * width / im.width)), Image.LANCZOS).save(SPRITES / name, quality=90)
    print(f'public/sprites/board/{name}')


def main():
    main_im, wing_im = cutout(KIT / 'waikiki_1.png'), cutout(KIT / 'waikiki_2.png')
    width = lambda k: (PLOTS[k][2] - PLOTS[k][0]) * FIT[k][0]
    save(main_im, width(1), 'building_1_waikiki.webp')
    save(wing_im, max(width(k) for k in (2, 3, 4, 5)), 'building_waikiki_ala.webp')
    boxes = []
    for k in range(1, 6):
        x0, _, x1, y1 = PLOTS[k]
        im = main_im if k == 1 else wing_im
        w = width(k)
        h = im.height * w / im.width
        # En px del tablero de 1254 (los de layout.json): centrado y con la base sobre la parcela.
        boxes.append({'x': round(((x0 + x1) / 2 - w / 2) / 2, 1), 'y': round((y1 + FIT[k][1] - h) / 2, 1), 'w': round(w / 2, 1),
                      'img': '/sprites/board/' + ('building_1_waikiki.webp' if k == 1 else 'building_waikiki_ala.webp')})
    layout = json.loads(LAYOUT.read_text())
    layout['hotels']['waikiki']['buildings'] = boxes
    LAYOUT.write_text(json.dumps(layout, indent=2, ensure_ascii=False) + '\n')
    print('src/game/layout.json: Waikiki colocado')


if __name__ == '__main__':
    main()
