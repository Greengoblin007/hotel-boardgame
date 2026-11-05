# Se ejecuta dentro de GIMP 3 (lo lanza scripts/import_xcf.py).
# Exporta cada capa de art/whole.xcf como PNG, junto con sus posiciones.
import json
import os

import gi
gi.require_version('Gimp', '3.0')
from gi.repository import Gimp, Gio

SRC = os.environ['XCF_SRC']
OUT = os.environ['XCF_OUT']

src = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(SRC))
meta = []
for layer in src.get_layers():
    ok, x, y = layer.get_offsets()
    name = layer.get_name().replace('.png', '')
    w, h = layer.get_width(), layer.get_height()
    img = Gimp.Image.new(w, h, Gimp.ImageBaseType.RGB)
    copy = Gimp.Layer.new_from_drawable(layer, img)
    img.insert_layer(copy, None, 0)
    copy.set_offsets(0, 0)
    Gimp.file_save(Gimp.RunMode.NONINTERACTIVE, img, Gio.File.new_for_path(f'{OUT}/{name}.png'), None)
    img.delete()
    meta.append({'name': name, 'x': x, 'y': y, 'w': w, 'h': h, 'visible': layer.get_visible()})
with open(f'{OUT}/layers.json', 'w') as f:
    json.dump({'width': src.get_width(), 'height': src.get_height(), 'layers': meta}, f, indent=1)
print('EXPORTED', len(meta))
