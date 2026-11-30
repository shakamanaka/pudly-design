# Guion de demo · Pudly · 5 minutos

**Para:** asesor del semillero. **Servidor:** `http://localhost:5174`, biblioteca de demo (`PUDLY_DATA_DIR=.codex-design/demo-library`). **Prompt:** `docs/demo/prompt.md`.

**Antes de empezar:**
- Pudly abierto en el 5174 con la biblioteca de demo limpia.
- La conexión elegida ya verificada en *Model & connection*.
- El prompt copiado en el portapapeles.
- Un proyecto de respaldo ya generado con el mismo prompt, abierto en una segunda pestaña por si la corrida en vivo falla.

---

## 0:00–0:30 · Qué es Pudly

> "Pudly convierte una petición en lenguaje natural en un **documento de diseño editable**. No genera una imagen ni HTML suelto: el modelo propone **operaciones tipadas** (crear nodo, cambiar estilo, mover) y la aplicación las valida, las aplica de forma atómica y las versiona. El canvas, la exportación a Vue y el plugin de Figma se derivan de ese documento."

Señalar las tres zonas: capas a la izquierda, canvas al centro e inspector a la derecha.

## 0:30–2:00 · Crear en vivo

1. Pegar el prompt de NIEBLA ALTA y pulsar **Generate design**.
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

> "Esto nos permitió medir. Con Claude Haiku, el **formato compacto** del protocolo redujo la mediana de tokens de salida de 46,5 k a 15,7 k, la duración de 164 s a 63 s y el costo de USD 0,0265 a 0,0093 por página (n = 6 por brazo). Además, ningún resultado se degradó, frente a 3 de 6 con el formato verboso. La caída de reintentos (4/6 → 1/6) todavía no es concluyente (p ≈ 0,24), y así lo reportamos."

## 3:00–4:00 · Editar

1. **Desde el inspector:** seleccionar el titular y cambiar el texto o el tamaño. Seleccionar la foto protagonista y cambiar el ajuste (*fit*). Mostrar **Undo / Redo** e **History**.
2. **Con IA sobre una selección:** seleccionar la agenda y pedir la edición de seguimiento de `docs/demo/prompt.md`.
   - "La corrida solo puede tocar lo seleccionado. El alcance lo impone la aplicación, no el prompt."

## 4:00–4:45 · Exportar

1. **Vue:** descargar el zip. Contiene el proyecto Vue, las fotos usadas en `src/assets/image-bank/` y `ATTRIBUTION.md` con la licencia, el autor y la fuente de cada foto.
2. **Native:** el JSON del documento con un bloque `imageBank` de procedencia (id, licencia, autor, fuente y sha256).
3. **Figma plugin:** el script del plugin.
   - Las imágenes todavía no se incrustan; la exportación lo informa explícitamente como omisión.

## 4:45–5:00 · Cierre

> "Lo que sigue es medir la calidad visual con una rúbrica, incrustar las imágenes en Figma y ampliar el banco. Todo cambio pasa por especificaciones de OpenSpec con trazabilidad a pruebas: hoy son 573 pruebas unitarias y de integración, más 19 de navegador."

---

## Cifras de respaldo (reales, de esta semana)

| Corrida | Proveedor | Resultado | Duración | Tokens (entrada / salida) |
| --- | --- | --- | --- | --- |
| NIEBLA ALTA #1 | Codex gpt-6-luna low | Rechazada por contraste tras 1 reparación (texto claro sobre naranja) | 263 s | 28,0 k / 7,1 k + 28,1 k / 7,2 k |
| NIEBLA ALTA #2 (paleta con reglas de contraste) | Codex gpt-6-luna low | 33 operaciones, revisión 1 guardada; aviso de desborde a 768 px en la agenda | 129 s | 28,1 k / 6,7 k |
| Aceptación en vivo (29-nov) | Claude Haiku low | 47 operaciones al primer intento; primer borrador a los 38 s | 66 s | costo USD 0,0106 |
| Aceptación en vivo (29-nov) | Codex Luna low | 33 operaciones; primer borrador a los 7 s | 232 s | — |

## Si algo falla en vivo

- **La corrida falla en la revisión de composición:** es una buena oportunidad. Abrir **Runs** y mostrar el hallazgo concreto y el intento de reparación. Así es como el sistema se niega a guardar un diseño ilegible.
- **El proveedor no responde:** pasar a la pestaña de respaldo y seguir desde "Panel Runs".
