# Prompt de demo · NIEBLA ALTA

## Prompt principal

```text
Diseña una página editorial completa para NIEBLA ALTA, un festival ficticio de música y paisaje en el Valle de Cocora, Salento. Edición 05, 12–14 de marzo de 2027. Maqueta visual en español. Dirección de arte de cartel de festival contemporáneo: verde bosque casi negro #12201B, papel hueso #F3EFE6, naranja quemado #E8643A y gris niebla #C9D1CF. Contraste: sobre verde, texto hueso; sobre hueso y sobre naranja, texto verde casi negro; el gris niebla solo para filetes y fondos, nunca como color de texto sobre hueso. Usa typography.editorial-display para el titular y los encabezados narrativos, y sans pesada para fechas y datos.
Usa fotografías del banco de imágenes, no ilustraciones vectoriales: una fotografía protagonista de montaña o niebla y como máximo tres de apoyo (música en vivo, luces de festival, bosque o café). Cada foto con fit cover dentro de un marco acotado y un nombre descriptivo en español.
La página tiene un único marco raíz vertical de ancho fill, con franjas full bleed y un carril interior centrado.
Primera pantalla oscura: masthead conciso con la marca NIEBLA ALTA y la fecha; un cartel asimétrico con el titular «Donde la montaña suena» a gran escala sobre un panel sólido junto a la foto protagonista (el texto nunca directamente sobre la foto), una línea de apoyo y un botón «Ver programa» naranja con texto verde casi negro.
Después, una hoja hueso con el encabezado «Tres días entre la niebla» y un párrafo breve. Una agenda editorial con tres filas separadas por filetes: «Amanecer de cuerdas» (12 MAR, 06:30, concierto acústico), «Bosque de palmas» (13 MAR, 16:00, caminata sonora) y «Fuego lento» (14 MAR, 20:00, cierre con luces). La fecha, la hora y el título deben escanearse a primera vista; cada fila puede llevar una foto de apoyo pequeña.
Cierra con una franja naranja quemado: lugar, acceso breve («Transporte desde Salento cada 30 minutos») y un pie con créditos.
En móvil 375 px apila, con margen simétrico de 24 px y la foto protagonista encima del titular. En tablet 768 px pon el cartel en dos columnas (foto y panel). En escritorio 1440 px centra carriles de ancho limitado dentro de las franjas. Usa 35–50 nodos deliberados. Las fechas y el evento son ficticios. No prometas compra ni navegación funcional.
```

## Resultados de prueba (30-nov-2026, en vivo desde la interfaz)

| # | Proveedor | Resultado | Duración | Tokens / costo |
| --- | --- | --- | --- | --- |
| 1 | Codex gpt-6-luna low | Rechazada. El primer intento y la reparación fallaron por contraste: la paleta original no fijaba qué texto iba sobre el naranja. | 263 s | 28,0 k entrada / 7,1 k salida + 28,1 k / 7,2 k |
| 2 | Codex gpt-6-luna low (prompt con reglas de contraste) | 33 operaciones guardadas, 1 foto (`niebla-03`). Aviso de desborde a 768 px en la agenda. Hero apilado, sin fotos de apoyo. | 129 s | 28,1 k / 6,7 k |
| 3 | **Claude Haiku 5.5 low** | **Elegido.** 49 operaciones y 4 fotos: protagonista `montanas-paisaje-02`; en las filas, `musica-conciertos-04`, `bosque-02` y `festivales-luces-04`. El control previo detectó una fila larga a 768 px y la reparación la corrigió. La revisión de render pasó en 375, 768 y 1440 px. | 155 s (68 + 80) | 17,9 k + 19,2 k salida · USD 0,0263 |

Haiku gana por composición (cartel asimétrico en dos columnas, franjas a todo el ancho y carril centrado), por uso de fotos (una por fila de agenda, bien elegidas) y porque no dejó avisos. No hizo falta una segunda corrida con Haiku.

## Ediciones de seguimiento

### 1 · Con IA sobre una selección

Selecciona la capa **Agenda editorial** y pide:

```text
En la agenda seleccionada, añade el filete gris niebla que falta entre la primera y la segunda fila, para que las tres filas queden separadas igual. Haz que las fechas (12 MAR, 13 MAR, 14 MAR) se lean primero: sans pesada de 22 px en verde casi negro. No cambies las fotos ni los textos.
```

Resultado con Haiku low: 7 operaciones en 19 s, USD 0,0083, revisión 2. Solo tocó la agenda seleccionada; fotos y textos quedaron intactos.

Detalle: el inspector todavía no tiene una operación de tipografía, así que el modelo cambió el estilo de las fechas borrando y recreando esos tres textos.

### 2 · Desde el inspector

Selecciona el titular «Donde la montaña suena» en el canvas. En **Content**, cámbialo por «Donde la niebla suena» y sal del campo con Tab.

Queda guardado como revisión 3, y el historial muestra el antes y el después con botón **Restore**. Luego muestra **Undo**.

La edición de tipografía aparece en el inspector como "unavailable until its operation type is supported". Si preguntan, es una limitación conocida.
