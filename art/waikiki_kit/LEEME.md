# Kit para dibujar los edificios del Waikiki

## Qué hay aquí

- `1_estilo.png`: los edificios que ya están en el tablero, y cómo se apoyan en su parcela.
- `2_parcelas_waikiki.png`: las 5 parcelas del Waikiki, numeradas en el orden en que se construyen (1 = principal).
- `plantilla_1.png` … `plantilla_5.png`: la planta exacta de cada parcela, con sitio arriba para la altura del edificio
  (para las alas basta con la 2).

## Cómo usarlo

Estilo: **bungalós polinesios de una planta sobre pilotes**, como las piezas del Waikiki del juego original de MB. Son **dos imágenes**:

| Imagen | Plantilla | Se usa para | Guárdala como |
|---|---|---|---|
| Bungaló principal (más grande) | `plantilla_1.png` | parcela 1 (alta y estrecha) | `waikiki_principal.png` |
| Bungaló | `plantilla_2.png` | parcelas 2, 3, 4 y 5: el mismo, ajustado a cada una | `waikiki_bungalo.png` |

En cada una, sube a la IA **`1_estilo.png`** (referencia de estilo) y la **plantilla** que toca (forma y encaje). Pega el
**prompt común** seguido del de ese edificio.

- La base del edificio tiene que coincidir con el contorno de la plantilla, incluidas las pestañas, que son las escaleras
  de madera de la entrada.
- El edificio sube en vertical hacia arriba de la imagen; la línea discontinua marca esa dirección.
- Si sale con fondo blanco no pasa nada: el fondo lo quito yo. Me vale cualquier tamaño a partir de unos 800 px de ancho.
- Guarda los resultados en esta carpeta y avísame. Los recorto, los escalo y los coloco en el tablero.

Lo que más falla es la perspectiva. Si un resultado sale de lado o desde demasiado arriba, vuelve a generar con la
frase extra de abajo.

## Prompt común (va siempre primero)

```
Game board building sprite for a cozy hand-drawn board game. Match EXACTLY the art style of the reference sheet
(1_estilo.png): clean dark ink outlines, soft pastel watercolor shading with light paper texture, gentle light from
the top-left, subtle soft shadow. High aerial three-quarter view, like the reference buildings: we see the roof from
above AND the front wall of the building (the wall facing the bottom of the image), plus a thin sliver of the right
side wall, with the building rising straight up toward the top of the image. The footprint of the building must
match exactly the outline shape in the template image, sitting at the bottom of the image. Theme: a Polynesian beach
resort called Waikiki made of small single-story bungalows. Palette: sunny yellow-green walls (#e9c34a with a touch
of lime), dark chocolate brown wooden beams and stilts, dark brown palm thatch, small touches of coral red on the
window frames. Isolated single building, plain white background, no ground scenery, no text, no people, no cars.
```

## Bungaló principal (`plantilla_1.png`)

```
The main bungalow, a bit larger than the others but still only ONE story high, low and wide: a long Polynesian beach
hut raised on short dark brown wooden stilts over a dark wooden platform. Walls of sunny yellow-green planks with
dark brown half-timber beams forming crosses between the windows, several square windows with coral red frames and
a green wooden door. A thick, rounded hipped roof of dark brown palm-leaf thatch that overhangs the walls. The small
tabs at the front (bottom) and back (top) of the footprint are short wooden staircases leading up to the doors.
```

## Bungaló (`plantilla_2.png`, se repite en las parcelas 2 a 5)

```
A small ONE-story Polynesian beach bungalow of the same resort, low and compact: raised on short dark brown wooden
stilts over a dark wooden platform, walls of sunny yellow-green planks with dark brown half-timber beams forming
crosses, square windows with coral red frames and a green wooden door. A thick, rounded hipped roof of dark brown
palm-leaf thatch that overhangs the walls. The small tabs on the left and right sides of the footprint are short
wooden staircases leading up to the doors on each end.
```

## Si la perspectiva sale mal

Añade al final:
```
Keep the building low (only one story, like a beach hut) and the same camera as the reference buildings: high oblique top-down view (about 60° from the ground), roof clearly
visible, only the front wall and a thin sliver of the right side wall visible, no side or eye-level view, no isometric rotation of the footprint.
```
