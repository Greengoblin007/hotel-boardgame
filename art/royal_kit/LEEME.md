# Kit para dibujar los edificios del Royal

## Qué hay aquí

- `1_estilo.png`: los edificios del tablero y los bungalós del Waikiki ya colocados, como referencia de estilo.
- `2_parcelas_royal.png`: las 4 parcelas del Royal, numeradas en el orden en que se construyen. La 1, la grande del
  centro, es la principal.
- `plantilla_principal.png`: la planta de la parcela 1.
- `plantilla_torre.png`: la planta de las parcelas 2, 3 y 4, que son iguales y están giradas igual.

## Cómo es el Royal

En el juego original de MB son **torres de oficinas de cristal azul**, con un remate color crema en lo alto, como una
corona con almenas. La principal es la más alta y lleva el letrero ROYAL. Delante hay un cuerpo bajo de entrada, del
mismo crema, con una pequeña cúpula.

**Ojo con la altura.** En el tablero, la parcela 2 está pegada al recorrido. Una torre tan alta como la del juego
original taparía las casillas, así que aquí tienen que ser **de altura media**, de unas 6 plantas, y la principal algo
más alta. En las plantillas, la **línea roja discontinua** marca hasta dónde puede llegar el tejado.

Las parcelas están un poco giradas (unos 10°), así que se ven el tejado, la pared de delante y una franja de la de la
izquierda.

## Cómo usarlo

Son **dos imágenes**:

| Imagen | Plantilla | Parcelas | Guárdala como |
|---|---|---|---|
| Edificio principal | `plantilla_principal.png` | 1 (centro) | `royal_1.png` |
| Torre | `plantilla_torre.png` | 2, 3 y 4: la misma imagen en las tres | `royal_2.png` |

En cada una, sube a la IA **`1_estilo.png`** (referencia de estilo) y la **plantilla** que toca. Pega el **prompt común**
seguido del de ese edificio.

- La base tiene que coincidir con el contorno de la plantilla, con su ligera inclinación.
- El tejado no debe pasar de la línea roja. Si sale más alto, vuelve a generar con la frase extra de abajo.
- Si sale con fondo blanco no pasa nada: el fondo lo quito yo.
- Guarda los resultados en esta carpeta o en Descargas y avísame. Los recorto y los coloco en el tablero.

## Prompt común (va siempre primero)

```
Game board building sprite for a cozy hand-drawn board game. Match EXACTLY the art style of the reference sheet
(1_estilo.png), especially the glass President towers: clean dark ink outlines, soft painted shading with light
texture, gentle light from the top-left. High aerial three-quarter view, like the reference buildings: the footprint
is a rectangle slightly rotated (about 10°, as in the template image) and the building rises straight up toward the
top of the image, so we see the flat roof from above AND the front wall (facing the bottom of the image), plus a thin
sliver of the left side wall. The footprint must match exactly the outline in the template image, sitting at the
bottom of the image, and the roof must NOT rise above the red dashed line of the template. Theme: an elegant 1980s
city hotel called Royal: walls of royal blue glass (#3f5a9e) in a grid of window panes with light reflections,
framed by cream stone, and a cream crenellated crown along the top of the roof. Mid-rise, not a skyscraper. Isolated
single building, plain white background, no ground scenery, no text, no red line, no people, no cars.
```

## Edificio principal (`plantilla_principal.png`)

```
The main hotel building: a wide block about 7 floors high on the larger footprint, walls of royal blue glass panes
framed by cream stone pillars, a cream crenellated crown along the edge of the flat roof with a small rooftop
structure, and at the bottom of the front wall a low cream entrance pavilion with a small dome and columns. A small
dark blue sign with a golden crown above the entrance, without readable letters.
```

## Torre (`plantilla_torre.png`, se repite en las parcelas 2, 3 y 4)

```
A narrow hotel tower of the same Royal hotel, about 6 floors high on the long narrow footprint: walls of royal blue
glass panes framed by cream stone pillars, a cream crenellated crown along the edge of the flat roof and a small
rooftop machine room. Simpler and lower than the main building.
```

## Si la perspectiva o la altura salen mal

Añade al final:
```
Keep the same camera as the President towers in the reference: high oblique top-down view (about 60° from the
ground), flat roof clearly visible, only the front wall and a thin sliver of the left side wall visible, no
eye-level view. Make the building lower: the roof must stay below the red dashed line of the template.
```
