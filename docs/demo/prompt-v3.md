# Prompt de demo v3 · NIEBLA ALTA con la estructura de Les Rencontres d'Arles

Objetivo: acercarse todo lo posible al lenguaje de rencontres-arles.com: foto a sangre con texto blanco en mayúsculas encima, franjas de color, tarjetas editoriales, una retícula de noticias de cinco columnas y un pie en columnas. Se usan contenido propio y fotos del banco CC0, nunca su marca, sus textos ni sus imágenes.

```text
Diseña la página de inicio de NIEBLA ALTA, un festival ficticio de música y paisaje en el Valle de Cocora (edición 05, 12–14 de marzo de 2027), con el lenguaje de un gran festival cultural europeo: fotografía a sangre, titulares en sans condensada muy pesada en MAYÚSCULAS, franjas de color plano y retículas editoriales densas. Nada de tarjetas redondeadas ni sombras. Paleta: verde bosque casi negro #12201B, hueso #F3EFE6, naranja quemado #E8643A, rosa niebla #F2B8C6 y blanco #FFFFFF. El naranja nunca es color de texto sobre hueso ni sobre rosa; úsalo como fondo de franja o de botón con texto verde casi negro. Tipografía: typography.poster para titulares, typography.eyebrow para etiquetas en MAYÚSCULAS, typography.title en MAYÚSCULAS para los títulos de tarjeta, y typography.lead a 15 px para los textos cortos de tarjeta (una serif pequeña, como un periódico).
1. Cabecera sobre la foto del hero, sin fondo: a la izquierda la marca «NIEBLA ALTA» en poster pequeño (unos 32 px) y, a su lado en dos líneas de eyebrow, «FESTIVAL DE MÚSICA / Y PAISAJE»; a la derecha, en eyebrow, «PROGRAMA · BOLETAS · ES/EN».
2. Hero a sangre de unos 900 px de alto en escritorio y 640 px en móvil, con la mejor foto de mar de nubes o montaña del banco, una capa oscura translúcida encima y, abajo a la izquierda sin caja, el titular blanco «EXPLORA EL VALLE» en poster y debajo, en MAYÚSCULAS blancas y negrita a unos 20 px, cuatro líneas: «TRES DÍAS PARA ESCUCHAR EL PAISAJE: CONCIERTOS AL AMANECER, CAMINATAS SONORAS Y NOCHES DE LUZ ENTRE LAS PALMAS DE CERA».
3. Franja rosa niebla de ancho completo con tres columnas de aliados: «ALIADOS INSTITUCIONALES», «ALIADOS PRINCIPALES», «MEDIOS ALIADOS» en eyebrow, y debajo de cada uno tres o cuatro nombres ficticios en title pequeño, como logotipos tipográficos.
4. Sección hueso con dos tarjetas editoriales grandes lado a lado (apiladas en móvil): foto horizontal grande, título en MAYÚSCULAS («PREMIO NUEVAS VOCES 2027», «BECA DE RESIDENCIA EN EL VALLE»), una línea eyebrow «CONVOCATORIA · HASTA EL 15 DE ENERO» y dos líneas de texto en serif pequeña.
5. Franja fotográfica a sangre (luces de festival o concierto), con capa oscura y, sin caja, «NIEBLA ALTA 2027» en poster blanco y debajo en MAYÚSCULAS blancas «SEMANA DE APERTURA 12 → 14 MARZO / CONCIERTOS 12 MARZO → 30 ABRIL».
6. El encabezado «NOTICIAS →» como un solo texto en poster (flecha incluida en el mismo texto, ancho fill, sin fila aparte), y una retícula de 5 columnas en escritorio (2 en tablet, 1 en móvil). Cada noticia lleva una foto vertical del banco, todas de la misma altura, un título en MAYÚSCULAS, una línea eyebrow y tres líneas de serif pequeña. Nunca repitas una foto.
7. El encabezado «FUERA DEL VALLE →» como un solo texto en poster de ancho fill, y tres tarjetas en fila (apiladas en móvil): foto, eyebrow «FUERA DEL VALLE», título en MAYÚSCULAS y fechas en MAYÚSCULAS.
8. Otra franja a sangre con una foto de bosque o niebla, capa oscura y «TALLERES DE CAMPO 2027» en poster blanco, con dos líneas en MAYÚSCULAS blancas debajo.
9. «RECURSOS»: cinco columnas de texto (título en MAYÚSCULAS y cuatro líneas de serif pequeña), sin fotos.
10. Repite la franja rosa de aliados en versión compacta y cierra con un pie hueso: la marca a la izquierda y cuatro columnas de enlaces en MAYÚSCULAS pequeñas.
Carriles de hasta 1360 px con márgenes de 24 px en móvil y 40 px en escritorio. Fotos siempre en marcos acotados con fit cover. Todo el contenido es ficticio. No prometas compra ni navegación funcional.
```

## Resultados (30-nov-2026, Claude Sonnet 5.5 low, en vivo desde la interfaz)

| Corrida | Resultado | Duración | Costo |
| --- | --- | --- | --- |
| v3 #1 | Rechazada tras una reparación. Hubo dos causas. La primera fue legítima: texto naranja sobre hueso (2,9:1). La segunda fue un falso positivo: el control medía el texto blanco sobre la foto contra el hueso de la raíz. Corregido en `a3285ce`. | 376 s | USD 0,79 |
| v3 #2 (con la regla del naranja) | **136 operaciones guardadas al primer intento, sin hallazgos.** No hubo revisión de render porque no había navegador abierto (`render.timeout`). | 174 s | USD 0,35 |

Lo que falta frente a Arles:
- La franja «TALLERES DE CAMPO 2027» recorta el «2027» y pierde sus dos líneas de apoyo en escritorio.
- Los textos de noticias tienen saltos de línea manuales.
- Hay dos fotos fuera de tema: el edificio de vidrio y la batería violeta.
- Los aliados son nombres tipográficos, no logotipos.

## Ensayos con el código final (30-nov-2026, Sonnet 5.5 low)

| Ensayo | Resultado | Total | Costo |
| --- | --- | --- | --- |
| 1 | 169 operaciones guardadas. La revisión falló a 375 px por la fila «FUERA DEL VALLE» + flecha con ancho *hug*. Se corrigieron el prompt y el brief. | 214 s | USD 0,46 |
| 2 | 130 operaciones guardadas. La revisión falló a 768 px por un falso solapamiento: los glifos sobrepasaban el `line-height` 0,9. Se corrigió el detector y se añadió una prueba de navegador. | 175 s | USD 0,35 |
| **3** | **SUCCEEDED: 132 operaciones al primer intento, revisión aprobada en 375, 768 y 1440 px, primer borrador a los 45 s.** Luego, la edición del botón en el hero: 3 operaciones, 9 s, USD 0,10. | **171 s** | **USD 0,37** |

## Cadena para la demo

**Conexión:** Claude Code · Sonnet 5.5 · Low (Cuenta 2 o la principal). **Proyecto de respaldo:** «NIEBLA ALTA · Ensayo 3», revisión 2, ya con el botón.

1. **Generar:** el prompt de arriba, en un proyecto nuevo. Tarda unos 3 minutos y cuesta unos USD 0,35.
2. **Editar con IA sobre una selección:** selecciona el bloque de texto del hero (en el ensayo se llamó **«Texto hero»**) y pide:
   ```text
   Debajo de las cuatro líneas en mayúsculas del bloque seleccionado, añade un botón naranja #E8643A con el texto «VER PROGRAMA» en eyebrow verde casi negro #12201B, alineado a la izquierda, con 14 px de padding vertical y 24 px horizontal. No cambies el titular ni la foto.
   ```
   Respaldo comprobado si alguna franja fotográfica recorta su titular: selecciona la franja y pide que borre y recree su bloque de texto anclado abajo (`constraints bottom 0, left 0`, `position {x:0, y:0}`). Así se arregló «TALLERES» en la revisión 3: 4 operaciones, 7 s, USD 0,10.
3. **Editar desde el inspector:** selecciona el titular «EXPLORA EL VALLE» y, en **Content**, escribe «ESCUCHA EL VALLE». Sal con Tab, muestra el historial (antes y después, **Restore**) y luego **Undo**.
