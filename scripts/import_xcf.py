#!/usr/bin/env python3
"""Importa el tablero de art/whole.xcf a la app.

1. Exporta las capas con GIMP 3 (en modo consola).
2. Compone el tablero fijo (capa «map» + «2000») en public/board.webp.
3. Recorta cada capa building_* y parterre_* a public/sprites/board/*.webp.
4. Actualiza src/game/layout.json con sus posiciones (en px de un tablero de 1254).

Las capas que no existan aún (edificios de algunos hoteles) conservan las
posiciones provisionales que ya haya en layout.json.

Convención de nombres de capa:
  building_<hotel>            hotel de un solo edificio (boomerang)
  building_<n>_<hotel>        edificio n de ese hotel (1 = principal)
  building_<hotel>_<n>        también vale
  parterre_<hotel>            zona recreativa
Uso: python3 scripts/import_xcf.py
"""
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
XCF = ROOT / 'art' / 'whole.xcf'
GIMP = '/Applications/GIMP.app/Contents/MacOS/gimp-console'
SPRITES = ROOT / 'public' / 'sprites' / 'board'
LAYOUT = ROOT / 'src' / 'game' / 'layout.json'
BOARD_PX = 1254
STATIC = {'map', '2000'}  # capas que forman parte del tablero fijo


def export_layers(out: Path):
    env = dict(os.environ, XCF_SRC=str(XCF), XCF_OUT=str(out))
    code = f"exec(open({str(ROOT / 'scripts' / 'xcf_export.py')!r}).read())"
    subprocess.run([GIMP, '-idf', '--quit', '--batch-interpreter', 'python-fu-eval', '-b', code],
                   env=env, check=True, capture_output=True)
    return json.loads((out / 'layers.json').read_text())


def parse(name: str):
    m = re.fullmatch(r'building_(\d+)_(\w+)|building_(\w+?)_(\d+)|building_(\w+)', name)
    if m:
        if m.group(1):
            return 'building', m.group(2), int(m.group(1)) - 1
        if m.group(3):
            return 'building', m.group(3), int(m.group(4)) - 1
        return 'building', m.group(5), 0
    m = re.fullmatch(r'parterre_(\w+)', name)
    if m:
        return 'facilities', m.group(1), 0
    return None, None, None


def fix_waikiki_tab(board: Image.Image) -> Image.Image:
    """La parcela de arriba a la derecha del Waikiki (borde rojo) no tiene la pestaña de la
    derecha que llevan las demás: se copia la de la izquierda en espejo, con su línea y su
    sombra. Coordenadas en el tablero de 2508 px; el espejo lleva la línea izquierda de la
    parcela (x≈2272) sobre la derecha (x≈2471): x' = 4743 - x."""
    if board.width != 2508:
        return board
    board = board.copy()
    flip = lambda box: board.crop(box).transpose(Image.FLIP_LEFT_RIGHT)
    # Filas de la pestaña (líneas e interior): también abre el borde derecho de la parcela.
    board.paste(flip((2236, 1975, 2274, 1998)), (4743 - 2273, 1975))
    # Su sombra, debajo: sin tocar el borde de la parcela.
    board.paste(flip((2236, 1998, 2270, 2006)), (4743 - 2269, 1998))
    return board


def main():
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        info = export_layers(tmp)
        size = info['width']
        scale = BOARD_PX / size
        layers = info['layers']

        # Tablero fijo: las capas estáticas, de abajo arriba.
        board = Image.new('RGBA', (size, info['height']))
        for m in reversed(layers):
            if m['name'] in STATIC:
                im = Image.open(tmp / f"{m['name']}.png").convert('RGBA')
                tmp_canvas = Image.new('RGBA', board.size)
                tmp_canvas.paste(im, (m['x'], m['y']), im)
                board = Image.alpha_composite(board, tmp_canvas)
        board = fix_waikiki_tab(board)
        board.convert('RGB').save(ROOT / 'public' / 'board.webp', quality=90)
        print('public/board.webp', board.size)

        layout = json.loads(LAYOUT.read_text())
        SPRITES.mkdir(parents=True, exist_ok=True)
        found: dict[str, dict] = {}
        for m in layers:
            kind, hotel, idx = parse(m['name'])
            if not kind:
                continue
            if hotel not in layout['hotels']:
                print(f'  ¿hotel desconocido en la capa {m["name"]}?')
                continue
            im = Image.open(tmp / f"{m['name']}.png").convert('RGBA')
            bbox = im.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
            if not bbox:
                continue
            im = im.crop(bbox)
            x, y = m['x'] + bbox[0], m['y'] + bbox[1]
            file = f"{m['name']}.webp"
            im.save(SPRITES / file, quality=90)
            box = {
                'x': round(x * scale, 1), 'y': round(y * scale, 1), 'w': round(im.width * scale, 1),
                'img': f'/sprites/board/{file}',
            }
            entry = found.setdefault(hotel, {'buildings': {}, 'facilities': None})
            if kind == 'building':
                entry['buildings'][idx] = box
            else:
                entry['facilities'] = box
            print(f'  {m["name"]} -> {box}')

        for hotel, entry in found.items():
            plot = layout['hotels'][hotel]
            if entry['buildings']:
                plot['buildings'] = [entry['buildings'][i] for i in sorted(entry['buildings'])]
            if entry['facilities']:
                plot['facilities'] = entry['facilities']
        LAYOUT.write_text(json.dumps(layout, indent=2, ensure_ascii=False) + '\n')
        missing = [h for h in layout['hotels'] if not found.get(h, {}).get('buildings')]
        print('layout.json actualizado. Edificios provisionales:', ', '.join(missing) or 'ninguno')


if __name__ == '__main__':
    main()
