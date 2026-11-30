# Guion de demo · Pudly · 5 minutos

**Para:** asesor del semillero. **Arranque:** `docs/demo/arranque.md`. **Prompt y ediciones:** `docs/demo/prompt-v3.md`.

**Antes de empezar:**
- Pudly abierto en Chrome (pestaña) y en una ventana tipo app (`--app`), las dos sobre `http://localhost:5174`.
- En *Model & connection*: **Claude Code · Sonnet 5.5 · Low**, verificada con *Test connection*.
- El prompt v3 en el portapapeles.
- Proyectos de respaldo: **«NIEBLA ALTA ENSAYO 4»** (corrida completa de hoy, 136 operaciones) y **«NIEBLA ALTA · Ensayo 3»** (ya con el botón «VER PROGRAMA»). Deja uno abierto en la ventana de app.

---

## 0:00–0:30 · Qué es Pudly

> "Pudly convierte una petición en lenguaje natural en un **documento de diseño editable**. No genera una imagen ni HTML suelto: el modelo propone **operaciones tipadas** (crear nodo, cambiar estilo, mover) y la aplicación las valida, las aplica de forma atómica y las versiona. El canvas, la exportación a Vue y el plugin de Figma se derivan de ese documento."

Señalar las zonas: capas a la izquierda, canvas al centro, inspector a la derecha.

## 0:30–1:00 · Lanzar la corrida (que siga construyendo mientras hablas)

1. En **Projects**, crear «Demo en vivo».
2. Pegar el prompt v3 y pulsar **Generate design**.
3. Mientras tanto:
   - "Le pedimos el lenguaje de un gran festival cultural europeo: foto a sangre, titulares de cartel, franjas de color y retículas editoriales. Tomamos como referencia el sitio de Les Rencontres d'Arles. Usamos su estructura, no su contenido: los textos son ficticios y las fotos salen de **nuestro banco de 104 fotografías CC0**, curado a mano, sin rostros en primer plano, logos ni texto."
   - "El modelo no inventa URLs. A cada corrida se le ofrecen las 40 fotos más relevantes, y el esquema solo acepta esos ids."

## 1:00–2:30 · Mientras construye: el borrador en vivo y la historia de la noche

- A los ~45 s aparece el primer **borrador en vivo** (*Live draft · not validated*). Son las operaciones que el modelo va emitiendo, analizadas de forma incremental. La página se arma sola.
- Contar el antes y el después (tener las capturas a mano):
  > "Anoche, con Haiku, el resultado era legible pero tímido: titular de 32 px, foto de miniatura, agenda de tabla. Lo criticamos con dureza y encontramos **techos del producto**, no solo del modelo. No había tipografía de cartel. El texto no podía escalar entre móvil y escritorio. No había forma de poner texto sobre una foto. El control de contraste daba falsos positivos. Y el texto no se podía anclar abajo. Arreglamos cada uno con especificación y pruebas, y el mismo tipo de petición pasó de plantilla a esto."
- Al terminar (unos 3 minutos con Sonnet), Pudly pasa la **revisión del navegador a 375, 768 y 1440 px**. Cambiar entre **Desktop / Tablet / Mobile** en la barra superior.

## 2:30–3:15 · Panel Runs: métricas y repetición

1. Abrir **Runs** y la corrida recién hecha: intentos, fases, tokens por categoría, costo reportado por el proveedor, duración y prompt exacto.
2. **Replay build:** reproducir la construcción operación por operación.

> "Esto nos permite medir en lugar de opinar. Con Claude Haiku, el **formato compacto** del protocolo bajó la mediana de tokens de salida de 46,5 k a 15,7 k, la duración de 164 s a 63 s y el costo de USD 0,0265 a 0,0093 por página (n = 6 por brazo). La caída de reintentos (4/6 → 1/6) todavía no es concluyente (p ≈ 0,24), y así lo reportamos."

## 3:15–4:15 · Editar

1. **Con IA sobre una selección:** seleccionar el bloque **«Texto hero»** y pedir el botón «VER PROGRAMA» (texto en `prompt-v3.md`). En el ensayo tardó 9 s y costó USD 0,10, con 3 operaciones.
   - "La corrida solo puede tocar lo seleccionado. El alcance lo impone la aplicación, no el prompt."
2. **Desde el inspector:** seleccionar «EXPLORA EL VALLE», cambiar **Content** a «ESCUCHA EL VALLE» y salir con Tab. Mostrar el historial (antes y después, **Restore**) y luego **Undo**.

## 4:15–4:45 · Exportar

- **Vue:** el zip trae el proyecto Vue, las fotos usadas en `src/assets/image-bank/` y `ATTRIBUTION.md` con la licencia, el autor y la fuente de cada foto. El proyecto exportado compila.
- **Native:** `design.codex.json`, el documento puro, más `image-bank.json` con la procedencia (licencia, autor, fuente y sha256).
- **Figma plugin:** el script. Las fotos todavía no se incrustan, y la exportación lo informa explícitamente.

## 4:45–5:00 · Cierre

> "Lo siguiente es que las ediciones con IA puedan cambiar reglas responsive y tipografía sin borrar y recrear, incrustar fotos en Figma y ampliar el banco. Todo cambio pasa por especificaciones OpenSpec con trazabilidad a pruebas: hoy son 597 pruebas unitarias y de integración, más 20 de navegador."

---

## Cifras de respaldo (reales)

| Corrida | Modelo | Resultado | Tiempo | Costo |
| --- | --- | --- | --- | --- |
| **Ensayo 4, prompt v3 (30-nov, 14:33)** | **Sonnet 5.5 low** | **136 operaciones al primer intento** | **170 s** | **USD 0,41** |
| **Ensayo 3, prompt v3 (30-nov)** | **Sonnet 5.5 low** | **132 operaciones al primer intento. Revisión del navegador aprobada en 375, 768 y 1440 px. Primer borrador a los 45 s.** | **171 s** | **USD 0,37** |
| Edición IA: botón en el hero | Sonnet 5.5 low | 3 operaciones dentro de la selección | 9 s | USD 0,10 |
| Edición IA: franja TALLERES (Cuenta 2) | Sonnet 5.5 low | 4 operaciones: borra y recrea el bloque anclado abajo | 7 s | USD 0,10 |
| NIEBLA v1 (29/30-nov) | Haiku 5.5 low | 49 operaciones y 4 fotos; diseño tímido (el "antes") | 155 s | USD 0,026 |
| NIEBLA v1 | Codex gpt-6-luna low | 33 operaciones; desborde a 768 px | 129 s | — |

Los ensayos 1 y 2 del prompt v3 encontraron dos fallos del producto: el texto de cartel en una fila *hug* a 375 px, y un falso solapamiento por el `line-height` ajustado. Se corrigieron antes del ensayo 3.

## Si algo falla en vivo

- **La revisión de composición o del navegador marca algo:** abrir **Runs** y mostrar el hallazgo concreto y el intento de reparación. Así es como el sistema se niega a dar por bueno un diseño roto.
- **El proveedor no responde o tarda demasiado:** pasar a la ventana de app con «ENSAYO 4» o «Ensayo 3» y seguir desde "Panel Runs".
- **Vas justo de tiempo:** no esperes a que termine. Sigue con Runs y la edición sobre «Ensayo 3» y vuelve a la corrida al final.
