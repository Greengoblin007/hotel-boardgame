# Kit para dibujar los edificios del Safari

## Qué hay aquí

- `1_estilo.png`: los edificios del tablero y los bungalós del Waikiki ya colocados. El Safari tiene que ir a juego con ellos.
- `2_parcelas_safari.png`: las 3 parcelas del Safari, numeradas en el orden en que se construyen (1 = principal).
- `plantilla_1.png` … `plantilla_3.png`: la planta exacta de cada parcela, con sitio arriba para la altura del edificio.

## Cómo es el Safari

En el juego original de MB son **cabañas de safari sobre pilotes**, de una sola planta:

- Casi cuadradas, con un **tejado de cuatro aguas en punta**, marrón oscuro y de tejas de madera.
- Paredes color crema o arena, con un **zócalo de mimbre trenzado** alrededor de la base.
- Una puerta azul y ventanas pequeñas.
- Pilotes de madera oscura y una **escalerita** de madera hasta la puerta. Las pestañas de las parcelas son esas escaleras.
- La principal es la más grande de las tres.

## Cómo usarlo

Son **tres imágenes**, porque las parcelas no tienen la misma forma:

| Imagen | Plantilla | Parcela | Guárdala como |
|---|---|---|---|
| Cabaña principal | `plantilla_1.png` | 1 (rosa, escalera a la derecha) | `safari_1.png` |
| Cabaña | `plantilla_2.png` | 2 (morada, escalera a la derecha) | `safari_2.png` |
| Cabaña ancha | `plantilla_3.png` | 3 (verde, escalera detrás) | `safari_3.png` |

Las parcelas 1 y 2 tienen casi la misma forma. Si prefieres, usa la misma imagen para las dos y ahórrate una.

En cada una, sube a la IA **`1_estilo.png`** (referencia de estilo) y la **plantilla** que toca. Pega el **prompt común**
seguido del de esa cabaña.

- La base de la cabaña tiene que coincidir con el contorno de la plantilla, incluida la pestaña, que es la escalera.
- La cabaña sube en vertical hacia arriba de la imagen; la línea discontinua marca esa dirección.
- Si sale con fondo blanco no pasa nada: el fondo lo quito yo.
- Guarda los resultados en esta carpeta (o en Descargas) y avísame. Los recorto y los coloco en el tablero.

## Prompt común (va siempre primero)

```
Game board building sprite for a cozy hand-drawn board game. Match EXACTLY the art style of the reference sheet
(1_estilo.png), especially the thatched Waikiki bungalows: clean dark ink outlines, soft painted shading with light
texture, gentle light from the top-left. High aerial three-quarter view, like the reference buildings: we see the
roof from above AND the front wall of the building (the wall facing the bottom of the image), plus a thin sliver of
the right side wall, with the building rising straight up toward the top of the image. The footprint must match
exactly the outline shape in the template image, sitting at the bottom of the image. Theme: an African safari lodge
called Safari: a single-story lodge cabin raised on short dark wooden stilts. Palette: cream and warm sand walls
(#c9b37a), dark chocolate brown roof and wood, a woven wicker band in golden straw color around the base of the
walls, sky blue door, small touches of savanna green. ONLY ONE STORY, low like a cabin. Isolated single building,
plain white background, no ground scenery, no animals, no text, no people, no cars.
```

## Cabaña principal (`plantilla_1.png`)

```
The main safari lodge, the largest of the three cabins but still one story: a rectangular cabin on short dark wooden
stilts and a dark wooden platform, cream walls with small square windows with dark wooden frames and a sky blue door,
a band of woven golden wicker around the bottom of the walls, and a tall, steep pyramid-shaped hipped roof of dark
brown wooden shingles that overhangs the walls. The small tab on the right side of the footprint is a short wooden
staircase going down from the side door.
```

## Cabaña (`plantilla_2.png`)

```
A safari lodge cabin of the same resort, one story: a rectangular cabin on short dark wooden stilts and a dark wooden
platform, cream walls with small square windows with dark wooden frames and a sky blue door, a band of woven golden
wicker around the bottom of the walls, and a steep pyramid-shaped hipped roof of dark brown wooden shingles that
overhangs the walls. The small tab on the right side of the footprint is a short wooden staircase going down from the
side door.
```

## Cabaña ancha (`plantilla_3.png`)

```
A wide safari lodge cabin of the same resort, one story, long side facing the viewer: cream walls with a row of small
square windows with dark wooden frames and a sky blue door in the middle, a band of woven golden wicker around the
bottom of the walls, short dark wooden stilts and platform, and a hipped roof of dark brown wooden shingles that
overhangs the walls. The small tab at the back (top) of the footprint is a short wooden staircase behind the cabin,
mostly hidden by the roof.
```

## Si la perspectiva sale mal

Añade al final:
```
Keep the building low (only one story, like a safari cabin) and the same camera as the reference buildings: high
oblique top-down view (about 60° from the ground), roof clearly visible, only the front wall and a thin sliver of the
right side wall visible, no side or eye-level view, no isometric rotation of the footprint.
```
