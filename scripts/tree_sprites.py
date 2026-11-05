#!/usr/bin/env python3
"""Recorta del tablero los árboles grandes (copa y tronco) para mecerlos con el viento.

Los árboles se dan a mano (centro de la copa en px de un tablero de 1254): por color no se
distinguen bien de la hierba. Desde el centro se mide hasta el contorno oscuro de la copa en
todas direcciones; se recorta la copa (sin el suelo de su borde ondulado), su tronco y un parche de suelo para debajo.
Escribe public/sprites/board/trees/tree_N.webp y src/game/trees.json.
Uso: python3 scripts/tree_sprites.py
"""
import json
import math
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BOARD = ROOT / 'public' / 'board.webp'
OUT = ROOT / 'public' / 'sprites' / 'board' / 'trees'
JSON = ROOT / 'src' / 'game' / 'trees.json'
W = 1254

TREES = [
    # (el del borde derecho, en 1228,335, se queda quieto: pegado al camino, dejaba marcas)
    # rosas (cerezos)
    (192, 450), (395, 510), (860, 145), (1000, 175), (1153, 245), (885, 435), (1030, 470),
    (992, 665), (915, 765),
    # verdes
    (330, 60), (260, 350), (380, 335), (680, 475), (470, 668), (570, 748), (475, 790), (400, 832),
    (530, 845), (183, 995), (240, 1165), (775, 750),
]


def lum(p):
    return 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2]


def main():
    big = Image.open(BOARD).convert('RGBA')
    k = big.width / W
    img = big.convert('RGB').resize((W, W), Image.BOX)
    px = img.load()
    OUT.mkdir(parents=True, exist_ok=True)
    for old in OUT.glob('tree_*.webp'):  # también los parches
        old.unlink()
    out = []
    for n, (cx, cy) in enumerate(TREES):
        # Radio de la copa: hasta el contorno oscuro, en 48 direcciones (mediana).
        rays = []
        for a in range(48):
            t = a / 48 * 2 * math.pi
            for r in range(4, 90):
                x, y = round(cx + r * math.cos(t)), round(cy + r * math.sin(t))
                if not (0 <= x < W and 0 <= y < W) or lum(px[x, y]) < 165:
                    rays.append(r)
                    break
            else:
                rays.append(90)
        rays.sort()
        R = rays[len(rays) // 2]
        # Suelo alrededor: cada punto toma el color de bastante más allá de la copa en su misma
        # dirección (así sigue la hierba, el camino o la arena de alrededor).
        # Mediana de una corona justo fuera de la copa, en 72 direcciones y mirando ±15° y varios
        # radios: así unas letras o un trozo de circuito cercanos no tiñen el suelo estimado.
        BINS = 72
        samples = [[] for _ in range(BINS)]
        for a in range(BINS * 4):
            t = a / (BINS * 4) * 2 * math.pi
            for r in range(R + 6, R + 16, 2):
                x, y = round(cx + r * math.cos(t)), round(cy + r * math.sin(t))
                if 0 <= x < W and 0 <= y < W:
                    samples[int(a / 4)].append(px[x, y])
        def med(cols):
            return tuple(sorted(c[i] for c in cols)[len(cols) // 2] for i in range(3))
        table = []
        for i in range(BINS):
            cols = [c for d in range(-3, 4) for c in samples[(i + d) % BINS]]
            table.append(med(cols) if cols else (255, 255, 255))
        def ground(x, y):
            t = math.atan2(y - cy, x - cx)
            return table[int((t + math.pi) / (2 * math.pi) * BINS) % BINS]
        # Copa: la mancha que no es suelo y que contiene el centro (sigue la forma real de la
        # copa aunque el centro dado a mano no esté justo en medio), con los huecos rellenos.
        lim = R * 1.55
        pad, trunk = 7, round(R * 0.75)
        x0, y0 = cx - round(lim) - pad, cy - round(lim) - pad
        x1, y1 = cx + round(lim) + pad, cy + round(lim) + trunk
        def is_tree(x, y):
            if not (0 <= x < W and 0 <= y < W) or math.hypot(x - cx, y - cy) > lim:
                return False
            p, gr = px[x, y], ground(x, y)
            # La sombra pintada es el suelo más oscuro (mismo tono): no cuenta. La copa cambia
            # de tono (rosa o verde azulado sobre hierba o arena) y su contorno es muy oscuro.
            chroma = abs((p[0] - p[1]) - (gr[0] - gr[1])) + abs((p[1] - p[2]) - (gr[1] - gr[2]))
            return chroma > 22 or 60 < lum(p) < lum(gr) * 0.7  # (lo casi negro es el circuito)
        raw = Image.new('L', (x1 - x0 + 1, y1 - y0 + 1), 0)
        rw = raw.load()
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if math.hypot(x - cx, y - cy) <= R - 3 or is_tree(x, y):
                    rw[x - x0, y - y0] = 255
        # Cerrar los dibujitos de la copa y quitar picos finos (líneas y puntos del fondo pegados).
        raw = raw.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
        raw = raw.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))
        rw = raw.load()
        # Solo la mancha del centro (fuera arbustos y dibujos vecinos que no se tocan con ella).
        sel = Image.new('L', raw.size, 0)
        s = sel.load()
        seen = {(cx - x0, cy - y0)}
        q = [(cx - x0, cy - y0)]
        while q:
            x, y = q.pop()
            s[x, y] = 255
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < raw.width and 0 <= ny < raw.height and (nx, ny) not in seen and rw[nx, ny]:
                    seen.add((nx, ny))
                    q.append((nx, ny))
        # Rellenar huecos: lo que no se alcanza desde el borde del recorte es parte de la copa.
        outside = set()
        q = [(x, y) for x in range(sel.width) for y in (0, sel.height - 1)] + [(x, y) for y in range(sel.height) for x in (0, sel.width - 1)]
        while q:
            x, y = q.pop()
            if (x, y) in outside or s[x, y]:
                continue
            outside.add((x, y))
            for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                if 0 <= nx < sel.width and 0 <= ny < sel.height:
                    q.append((nx, ny))
        for y in range(sel.height):
            for x in range(sel.width):
                if (x, y) not in outside:
                    s[x, y] = 255
        # Una copa es redonda: se recorta al círculo de su contorno, medido desde el centro real
        # de la mancha (el dado a mano puede estar algo desviado). Fuera picos y trozos pegados.
        pts = [(x, y) for y in range(sel.height) for x in range(sel.width) if s[x, y]]
        mx = x0 + sum(p[0] for p in pts) / len(pts)
        my = y0 + sum(p[1] for p in pts) / len(pts)
        rays = []
        for a in range(48):
            t = a / 48 * 2 * math.pi
            for r in range(4, 90):
                x, y = round(mx + r * math.cos(t)), round(my + r * math.sin(t))
                if not (0 <= x < W and 0 <= y < W) or lum(px[x, y]) < 165:
                    rays.append(r)
                    break
            else:
                rays.append(90)
        rc = sorted(rays)[len(rays) // 2] + 3
        for x, y in pts:
            if math.hypot(x + x0 - mx, y + y0 - my) > rc:
                s[x, y] = 0
        # Tronco: marrón, en la franja central bajo la copa.
        for y in range(round(my + rc * 0.5), min(y1, round(my + rc + trunk)) + 1):
            for x in range(round(mx - rc * 0.3), round(mx + rc * 0.3) + 1):
                if 0 <= x < W and 0 <= y < W:
                    r, g, b = px[x, y]
                    # Marrón (no rojo, como las letras del Fujiyama).
                    if r - b > 25 and r >= g >= b and r - g < 60 and lum((r, g, b)) < 200:
                        s[x - x0, y - y0] = 255
        sel = sel.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
        crop = big.crop((round(x0 * k), round(y0 * k), round((x1 + 1) * k), round((y1 + 1) * k)))
        crop.putalpha(sel.resize(crop.size, Image.BICUBIC))
        full = crop.size  # antes de recortar a lo visible: el parche usa el mismo marco
        bbox = crop.getchannel('A').point(lambda a: 255 if a > 10 else 0).getbbox()
        crop = crop.crop(bbox)
        name = f'tree_{n}.webp'
        crop.save(OUT / name, quality=90)
        # Parche de suelo para debajo: al mecerse no debe asomar el árbol pintado en el tablero.
        # Hasta pasado el contorno, para que no asome la línea del árbol pintado; el borde del
        # parche es del color del suelo de alrededor y se funde.
        # Donde no hay árbol se deja el tablero tal cual (con su sombra pintada); bajo la copa y
        # su contorno, el suelo de alrededor.
        tree = sel.filter(ImageFilter.MaxFilter(5)).load()
        fillc = Image.new('RGBA', sel.size, (0, 0, 0, 0))
        fp = fillc.load()
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if math.hypot(x - cx, y - cy) <= lim + 4:
                    fp[x - x0, y - y0] = (*ground(x, y), 255)
        fillc = fillc.filter(ImageFilter.GaussianBlur(2))
        patch = Image.new('RGBA', sel.size, (0, 0, 0, 0))
        pp, fq = patch.load(), fillc.load()
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if 0 <= x < W and 0 <= y < W:
                    t = tree[x - x0, y - y0] / 255
                    o, g = px[x, y], fq[x - x0, y - y0]
                    pp[x - x0, y - y0] = tuple(round(o[c] * (1 - t) + g[c] * t) for c in range(3)) + (255,)
        disk = Image.new('L', sel.size, 0)
        dk = disk.load()
        for y in range(sel.height):
            for x in range(sel.width):
                if math.hypot(x + x0 - cx, y + y0 - cy) <= lim + 3:
                    dk[x, y] = 255
        patch.putalpha(disk.filter(ImageFilter.GaussianBlur(1.5)))
        patch = patch.resize(full, Image.BICUBIC).crop(bbox)
        patch.save(OUT / f'tree_{n}_bg.webp', quality=90)
        out.append({
            'x': round(x0 + bbox[0] / k, 1), 'y': round(y0 + bbox[1] / k, 1),
            'w': round(crop.width / k, 1), 'h': round(crop.height / k, 1), 'img': f'/sprites/board/trees/{name}', 'bg': f'/sprites/board/trees/tree_{n}_bg.webp',
        })
        print(f'  árbol {n} ({cx}, {cy}): radio {R}')
    JSON.write_text(json.dumps(out, indent=1) + '\n')
    print(len(out), 'árboles →', JSON)


if __name__ == '__main__':
    main()
