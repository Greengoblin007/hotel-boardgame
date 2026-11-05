# Kit para dibujar los edificios del Taj Mahal

## Qué hay aquí

- `1_estilo.png`: los edificios del tablero y los bungalós del Waikiki ya colocados, como referencia de estilo.
- `2_parcelas_tajmahal.png`: las 3 parcelas del Taj Mahal, numeradas en el orden en que se construyen. La 1, en el
  centro, es la principal.
- `plantilla_principal.png`: la planta de la parcela 1 (grande y casi cuadrada).
- `plantilla_ala.png`: la planta de las parcelas 2 y 3, que son iguales y están giradas igual.

## Cómo es el Taj Mahal

En el juego original de MB es **un solo palacio de color marfil** repartido en tres piezas:

- En el centro, el cuerpo principal con una **gran cúpula de cebolla** y un arco de entrada muy alto (un *iwán*).
- A los lados, dos alas más bajas, cada una con su **cúpula pequeña**, arcos de herradura y pináculos en las esquinas.
- Es de dos o tres plantas como mucho: bajo y ancho, con las cúpulas como lo más alto.

En el tablero, las parcelas están **giradas en diagonal**, como las del President. El edificio sigue esa planta girada
y sube en vertical, así que se ven el tejado, las cúpulas y **dos paredes**: la de abajo a la izquierda y la de abajo a
la derecha.

## Cómo usarlo

Son **dos imágenes**:

| Imagen | Plantilla | Parcelas | Guárdala como |
|---|---|---|---|
| Palacio principal | `plantilla_principal.png` | 1 (centro) | `tajmahal_1.png` |
| Ala | `plantilla_ala.png` | 2 y 3: la misma imagen en las dos | `tajmahal_2.png` |

En cada una, sube a la IA **`1_estilo.png`** (referencia de estilo) y la **plantilla** que toca. Pega el **prompt común**
seguido del de ese edificio.

- La base tiene que coincidir con el contorno girado de la plantilla. Es lo más difícil: si sale recto y no en
  diagonal, vuelve a generar con la frase extra de abajo.
- El edificio sube en vertical hacia arriba de la imagen; la línea discontinua marca esa dirección.
- Si sale con fondo blanco no pasa nada: el fondo lo quito yo.
- Guarda los resultados en esta carpeta o en Descargas y avísame. Los recorto y los coloco en el tablero.

## Prompt común (va siempre primero)

```
Game board building sprite for a cozy hand-drawn board game. Match EXACTLY the art style of the reference sheet
(1_estilo.png): clean dark ink outlines, soft painted shading with light texture, gentle light from the top-left.
High aerial three-quarter view, like the President towers in the reference: the footprint is a rectangle rotated
diagonally (as in the template image) and the building rises straight up toward the top of the image, so we see the
roof and domes from above AND the two front walls (bottom-left and bottom-right faces). The footprint must match
exactly the rotated outline in the template image, sitting at the bottom of the image. Theme: a Mughal palace hotel
inspired by the Taj Mahal: ivory white marble with warm cream shading, onion domes, pointed horseshoe arches,
slender corner pinnacles with small golden finials, subtle inlaid decoration in terracotta red (#b0654e) and a
touch of jade green. Low and wide, the domes are the tallest part. Isolated single building, plain white background,
no ground scenery, no gardens, no water, no text, no people, no cars.
```

## Palacio principal (`plantilla_principal.png`)

```
The main palace: a square two-story ivory marble block on the rotated footprint, with a tall pointed arched portal
(iwan) on each visible front wall, rows of smaller pointed arched windows, four small corner turrets with mini domes,
and one large white onion dome in the center of the flat roof with a golden finial on top. Terracotta red inlay
borders around the arches.
```

## Ala (`plantilla_ala.png`, se repite en las parcelas 2 y 3)

```
A side wing of the same palace: a long, low two-story ivory marble building on the rotated rectangular footprint,
with a row of pointed horseshoe arches along its long front wall, a flat roof edged with a small carved parapet, one
small onion dome with a golden finial at the end of the roof, and slender pinnacles on the corners. Terracotta red
inlay borders around the arches. Smaller and simpler than the main palace.
```

## Si la perspectiva sale mal

Añade al final:
```
Keep the footprint rotated diagonally exactly like the template outline (not aligned with the image edges), and the
same camera as the President towers in the reference: high oblique top-down view (about 60° from the ground), roof
and domes clearly visible, the two front walls visible, no side or eye-level view. Keep it low: two stories plus the
domes.
```
