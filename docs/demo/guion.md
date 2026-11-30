# Guion de demo · Pudly · 5 minutos

**Para:** asesor del semillero. **Servidor:** `http://localhost:5174`, biblioteca de demo (`PUDLY_DATA_DIR=.codex-design/demo-library`). **Prompt:** `docs/demo/prompt.md`.

**Antes de empezar:**
- Pudly abierto en el 5174 con la biblioteca de demo limpia.
- La conexión elegida ya verificada en *Model & connection*.
- El prompt copiado en el portapapeles.
- El proyecto de respaldo «NIEBLA ALTA · Haiku», ya generado con el mismo prompt (revisión 2), en la biblioteca y abierto en una segunda pestaña por si la corrida en vivo falla.
- Conexión recomendada: **Claude Code · Haiku 5.5 · Low**, que dio el mejor resultado. Codex Luna low es la alternativa.

---

## 0:00–0:30 · Qué es Pudly

> "Pudly convierte una petición en lenguaje natural en un **documento de diseño editable**. No genera una imagen ni HTML suelto: el modelo propone **operaciones tipadas** (crear nodo, cambiar estilo, mover) y la aplicación las valida, las aplica de forma atómica y las versiona. El canvas, la exportación a Vue y el plugin de Figma se derivan de ese documento."

Señalar las tres zonas: capas a la izquierda, canvas al centro e inspector a la derecha.

## 0:30–2:00 · Crear en vivo

1. Crear un proyecto en **Projects** (por ejemplo, «Demo en vivo»), pegar el prompt de NIEBLA ALTA y pulsar **Generate design**. Con Haiku tarda unos 2,5 minutos: narrar mientras tanto.
2. Mientras corre, narrar:
   - "El primer borrador aparece en unos segundos (*Live draft · not validated*). Son las operaciones que el modelo va emitiendo, analizadas de forma incremental."
   - "Las fotos salen de un **banco local de 104 fotografías CC0** (StockSnap vía Openverse) que curamos a mano: sin rostros en primer plano, sin logos y sin texto. El modelo no inventa URLs. A cada corrida se le ofrecen las 40 fotos más relevantes para la petición, y el esquema solo acepta esos ids."
   - "Antes de guardar, Pudly revisa la composición: contraste de texto, desbordes a 375, 768 y 1440 px, y límites de los vectores. Si algo falla, pide **una** reparación con los hallazgos concretos, por ejemplo qué texto falla y con qué ratio de contraste."
3. Cuando termine, cambiar entre **Desktop / Tablet / Mobile** en la barra superior.

## 2:00–3:00 · Panel Runs: métricas y repetición

1. Abrir **Runs** y la corrida recién hecha.
2. Mostrar la línea de tiempo de intentos, las fases, los tokens por categoría y la duración.
   - Las cifras vienen del proveedor; el tiempo de reloj se guarda aparte.
   - En Claude también aparece el costo reportado.
3. Abrir el prompt exacto enviado y su delta respecto al intento anterior.
4. **Build replay:** reproducir la construcción operación por operación hasta la revisión guardada.

> "Por ejemplo, en esta corrida la primera propuesta tenía una fila de la agenda que se desbordaba a 768 px. El control la detectó **antes de guardar**, pidió una reparación con ese hallazgo, y lo guardado ya pasa la revisión del navegador en los tres tamaños."

> "Esto nos permitió medir. Con Claude Haiku, el **formato compacto** del protocolo redujo la mediana de tokens de salida de 46,5 k a 15,7 k, la duración de 164 s a 63 s y el costo de USD 0,0265 a 0,0093 por página (n = 6 por brazo). Además, ningún resultado se degradó, frente a 3 de 6 con el formato verboso. La caída de reintentos (4/6 → 1/6) todavía no es concluyente (p ≈ 0,24), y así lo reportamos."

## 3:00–4:00 · Editar

1. **Desde el inspector:** seleccionar el titular en el canvas y, en **Content**, cambiarlo a «Donde la niebla suena» (salir con Tab). Se guarda como nueva revisión, con antes y después y botón **Restore**. Seleccionar la foto protagonista y cambiar **Height · px**. Mostrar **Undo**.
2. **Con IA sobre una selección:** seleccionar la capa **Agenda editorial** y pedir la edición de seguimiento de `docs/demo/prompt.md` (añadir el filete que falta y destacar las fechas). Con Haiku tarda unos 20 s y cuesta menos de un centavo de dólar.
   - "La corrida solo puede tocar lo seleccionado. El alcance lo impone la aplicación, no el prompt; en *Run context* se ve el alcance: 1 seleccionado, 27 nodos."

## 4:00–4:45 · Exportar

1. **Vue:** descargar el zip. Contiene el proyecto Vue, las fotos usadas en `src/assets/image-bank/` y `ATTRIBUTION.md` con la licencia, el autor y la fuente de cada foto.
2. **Native:** el JSON del documento con un bloque `imageBank` de procedencia (id, licencia, autor, fuente y sha256).
3. **Figma plugin:** el script del plugin.
   - Las imágenes todavía no se incrustan; la exportación lo informa explícitamente como omisión.

## 4:45–5:00 · Cierre

> "Lo que sigue es medir la calidad visual con una rúbrica, incrustar las imágenes en Figma y ampliar el banco. Todo cambio pasa por especificaciones de OpenSpec con trazabilidad a pruebas: hoy son 575 pruebas unitarias y de integración, más 19 de navegador."

---

## Cifras de respaldo (reales, de esta semana)

| Corrida | Proveedor | Resultado | Duración | Tokens (entrada / salida) |
| --- | --- | --- | --- | --- |
| NIEBLA ALTA #1 | Codex gpt-6-luna low | Rechazada por contraste tras 1 reparación (texto claro sobre naranja) | 263 s | 28,0 k / 7,1 k + 28,1 k / 7,2 k |
| NIEBLA ALTA #2 (paleta con reglas de contraste) | Codex gpt-6-luna low | 33 operaciones, revisión 1 guardada; aviso de desborde a 768 px en la agenda | 129 s | 28,1 k / 6,7 k |
| **NIEBLA ALTA #3 (elegida)** | **Claude Haiku 5.5 low** | **49 operaciones, 4 fotos del banco. El control previo detectó una fila larga a 768 px y una reparación la corrigió. Render limpio en 375, 768 y 1440 px.** | **155 s** | **37,1 k salida · USD 0,0263** |
| Edición IA sobre la agenda | Claude Haiku 5.5 low | 7 operaciones, solo dentro de la selección | 19 s | 4,4 k salida · USD 0,0083 |
| Aceptación en vivo (29-nov) | Claude Haiku low | 47 operaciones al primer intento; primer borrador a los 38 s | 66 s | costo USD 0,0106 |
| Aceptación en vivo (29-nov) | Codex Luna low | 33 operaciones; primer borrador a los 7 s | 232 s | — |

## Si algo falla en vivo

- **La corrida falla en la revisión de composición:** es una buena oportunidad. Abrir **Runs** y mostrar el hallazgo concreto y el intento de reparación. Así es como el sistema se niega a guardar un diseño ilegible.
- **El proveedor no responde:** pasar a la pestaña de respaldo y seguir desde "Panel Runs".
