# Monólogo para presentar Pudly Design

Sigue el orden de la página `pudly-design.html`. En cada sección hay **qué señalar**, **qué decir** y **si preguntan**. Duración total: unos 10–12 minutos. Si vas justo, resume las secciones 8 a 10.

---

## 1. Portada (40 s)

**Señala:** el título y la fila de cifras.

**Di:**
> "Pudly es un editor de diseño donde describes en lenguaje natural lo que quieres y obtienes un diseño **editable**, no una imagen. Si le pido 'la página de inicio de un festival con fotografía a sangre y titulares de cartel', no recibo un PNG ni un HTML suelto. Recibo un documento con capas, textos, fotos y estilos que puedo seguir editando a mano o con IA, versionar y exportar a código Vue o a Figma.
>
> La idea clave es esta: **la IA no dibuja, la IA propone cambios**. Cada cambio es una operación concreta, como 'crea este marco' o 'cambia este texto'. La aplicación decide si la acepta.
>
> Algunas cifras del estado actual: 597 pruebas automáticas más 20 en navegador real, unas 16 000 líneas de código, tres proveedores de IA intercambiables y un banco de 104 fotografías libres de derechos curadas a mano."

---

## 2. Un solo documento manda (2 min) — el concepto central

**Di primero el problema:**
> "Cuando una IA genera diseño, lo normal es que escupa HTML o una imagen. Eso tiene tres problemas. No puedes editarlo con seguridad: si le pides 'cambia el título', regenera todo y rompe otras cosas. No tienes historial: no sabes qué cambió ni puedes deshacer. Y si quieres el mismo diseño en Figma y en código, tienes dos copias que se desincronizan.
>
> Pudly lo resuelve con una sola fuente de verdad: el **DesignDocument**. Es un documento estructurado con las páginas, el árbol de nodos y el sistema de diseño: colores, tipografías y espaciados como tokens. Todo lo demás se calcula a partir de él."

**Luego recorre los 6 pasos con el dedo:**

1. **Petición.**
   > "El usuario escribe lo que quiere. Puede ser para la página entera o solo para lo que tenga seleccionado. Por ejemplo: selecciono el bloque del hero y pido 'agrega un botón VER PROGRAMA'."

2. **Brief de diseño.**
   > "Pudly no le pasa solo la frase al modelo. Arma un paquete de contexto que llamamos brief, con cuatro cosas: el sistema de diseño disponible (qué colores y tipografías existen como tokens), once reglas de dirección de arte que escribimos nosotros (cómo poner texto sobre una foto, cómo variar la escala, no repetir fotos), la referencia exacta de qué operaciones existen y cómo se escriben, y las 40 fotos del banco más relevantes para esta petición. El modelo trabaja dentro de ese marco."

3. **Proveedor de IA.**
   > "El modelo (Claude, Codex o MiniMax) responde con un sobre JSON: una lista de operaciones. La respuesta está atada a un esquema. Por ejemplo, el campo de la foto solo acepta los ids que le ofrecimos, así que el modelo no puede inventar una URL."

4. **Validación y transacción atómica.** Este es el corazón.
   > "Aquí es donde la aplicación decide. Cada operación se revisa contra el documento real: ¿existe el nodo padre? ¿el color es un token válido? ¿la foto existe? Además, el lote dice sobre qué versión del documento se pensó, por ejemplo 'revisión 1'. Si el documento ya cambió, se rechaza, igual que un control de versiones.
   >
   > Y es **atómico**: todo o nada. Si de 136 operaciones una sola es inválida, no se aplica ninguna, así nunca queda un diseño a medias. Si la primera propuesta falla, le devolvemos al modelo el error exacto, con la ruta dentro del JSON, y tiene un intento para corregirlo."

5. **Revisión N+1.**
   > "Si todo pasa, se guarda una versión nueva del documento. Con ella guardamos las operaciones inversas, que es lo que permite deshacer, y una entrada de auditoría: quién hizo el cambio (el agente, el usuario o la barra de herramientas), desde qué revisión y hacia cuál."

6. **Proyecciones.**
   > "Lo que ves en el canvas no se guarda: se dibuja a partir del documento cada vez. Lo mismo el proyecto Vue, el JSON nativo y el plugin de Figma. Por eso no se desincronizan: hay una sola verdad y varias vistas de ella."

**Frase de cierre:** "La IA propone, la aplicación decide, y el documento es la única verdad."

**Analogía si ayuda:**
> "Es como Git para diseño, pero donde la IA es un colaborador que solo puede abrir pull requests. Nunca escribe directo en la rama principal."

---

## 3. Arquitectura (2 min)

**Señala:** el recuadro violeta y las cinco capas.

**Di:**
> "La arquitectura se llama **puertos y adaptadores**, o arquitectura hexagonal. La idea es separar *qué hace* el sistema de *con qué tecnología lo hace*. Son cinco capas, y las dependencias apuntan hacia adentro, hacia el dominio."

Recorre cada capa:

- **Dominio (`src/domain`), el centro.**
  > "Aquí están las reglas del diseño en TypeScript puro: qué es un nodo, qué es un token, qué operaciones existen y cómo se validan, cómo se lee la respuesta del modelo y cómo se reproduce una construcción paso a paso. La regla dura es que este código **no importa nada externo**: ni Vue, ni el navegador, ni el disco, ni la red. Por eso lo probamos en milisegundos y sin depender de ningún proveedor."

- **Aplicación (`src/application`), los casos de uso.**
  > "La pieza principal es `ProjectService`. Orquesta una corrida de principio a fin: arma el brief, llama al modelo, valida, repara, guarda, y además maneja Undo, Redo, instantáneas, Restore y exportación. También aquí están las revisiones de calidad de diseño. Esta capa define **puertos**: interfaces que dicen 'necesito alguien que genere operaciones', 'necesito dónde guardar', 'necesito exportar', sin decir quién lo hace."

- **Adaptadores (`src/adapters`), las implementaciones concretas.**
  > "Cada puerto tiene sus adaptadores. Para generar (el puerto `CodingAgent`), hay uno para Claude Code, otro para Codex y otro para MiniMax. Para guardar, uno que escribe archivos JSON locales. Para exportar, uno para Vue, uno nativo y uno para Figma. También está el banco de imágenes. Si mañana queremos usar otro modelo, escribimos un adaptador nuevo y el resto no cambia."

- **Servidor (`server/`), el punto de ensamblaje.**
  > "Es un servidor HTTP en Node, en el puerto 5174. En `server/index.ts` se ensambla todo: se crea el `ProjectService` y se le conectan los adaptadores reales. Luego expone una API JSON (proyectos, operaciones, corridas, historial, exportación) y sirve el editor compilado."

- **Editor (`src/ui`), la interfaz en Vue 3.**
  > "Capas, canvas, inspector, panel de corridas, borrador en vivo y reproductor. El editor nunca modifica el documento directamente: hasta el botón Frame manda una operación por la API, por el mismo camino que la IA."

**La prueba de que la arquitectura funciona:**
> "La app de escritorio en Tauri, con Rust, reutiliza **el mismo `ProjectService`** pero sin servidor HTTP: el motor habla con la ventana por entrada y salida estándar. Cambiamos el transporte y no tocamos ni una línea del núcleo. Para eso sirve separar en capas."

**Si preguntan:**
- **"¿Por qué no un backend en la nube?"** — Es local por diseño. Usa las cuentas de IA del propio usuario (su suscripción de Claude o de ChatGPT), y los proyectos quedan en su máquina como archivos JSON. No hay base de datos ni Docker.
- **"¿Cómo garantizan que el dominio no importe cosas externas?"** — Es una regla de arquitectura documentada en `docs/architecture-contracts.md`, y las pruebas del dominio corren sin navegador ni red.

---

## 4. Documento y operaciones (1 min 30 s)

**Señala:** la tabla de nodos y luego el bloque de código.

**Di:**
> "El documento tiene páginas y un árbol de nodos. Hay pocos tipos: **frame**, el contenedor, que puede organizar a sus hijos en fila, en columna, en retícula o en posición libre; **text**; **image**, que siempre es una foto del banco; **vector** e **icon**; **group**; e **instancias de componente** con variantes.
>
> Los valores pueden ser literales, como '#FFFFFF', o referencias a tokens, como 'color.accent'. Así, si cambias el token, cambia todo lo que lo usa.
>
> Solo hay **seis operaciones**: crear, borrar y mover nodos, y cambiar propiedades, layout o estilo. Es un vocabulario pequeño a propósito: es más fácil de validar y más difícil de usar mal. Y una regla del proyecto: no le anunciamos una operación al modelo hasta que está implementada y verificada."

**Sobre el código:**
> "Este es un lote real, simplificado. Arriba, `expectedRevision: 1`: 'pensé esto sobre la versión 1'. Luego dos operaciones: crear un botón dentro del hero con el color de acento como token, y cambiar el texto del titular. Si una de las dos es inválida, no se aplica ninguna."

---

## 5. Una corrida (1 min 30 s)

**Señala:** el párrafo con cifras y las seis tarjetas.

**Di:**
> "Una corrida es una generación completa. La de hoy con Sonnet: 136 operaciones aceptadas al primer intento, 2 minutos 50 segundos y 41 centavos de dólar según el proveedor."

Recorre las tarjetas:

1. **Borrador en vivo.**
   > "No esperamos a que el modelo termine. Vamos leyendo su respuesta mientras llega, operación por operación, y a los 45 segundos ya ves la página armándose en el canvas, marcada como 'no validada'."

2. **Validación y reparación.**
   > "Si falla, le decimos al modelo exactamente dónde, por ejemplo 'el nodo 37 necesita posición porque está en un marco libre', y corrige solo eso."

3. **Revisión de composición.**
   > "Antes de guardar, revisamos reglas de diseño: contraste de texto, filas demasiado largas en tablet, páginas sin elementos visuales. Si algo falla, el hallazgo dice qué nodo es y hay un intento de reparación."

4. **Revisión en navegador.**
   > "Después de guardar, el editor monta la página fuera de la pantalla en tres anchos (móvil 375, tablet 768 y escritorio 1440) y **mide** el resultado real: texto que se sale de su caja, textos encimados y desborde horizontal. No es una opinión del modelo, es geometría medida por el navegador."

5. **Registro de la corrida.**
   > "Todo queda guardado: cada intento, sus fases, los tokens por categoría, el costo, la duración y el prompt exacto."

6. **Replay build.**
   > "Y puedes reproducir la construcción paso a paso, que además sirve para explicar qué hizo el modelo."

**Remata:**
> "Si edito con IA una selección, la aplicación limita la corrida a esos nodos. No se lo pedimos amablemente en el prompt: la aplicación rechaza cualquier operación fuera del alcance."

---

## 6. Proveedores (1 min 30 s)

**Señala:** la tabla y luego las barras.

**Di:**
> "Tenemos tres proveedores detrás del mismo puerto `CodingAgent`.
>
> **Claude Code:** ejecutamos el programa `claude` del usuario como subproceso y le pedimos salida estructurada. Soportamos varias cuentas: cada una es un perfil con su propia carpeta de configuración. Hoy tengo dos conectadas y elijo cuál usar desde la interfaz.
>
> **Codex:** usamos su app-server con esquema estricto, en un entorno aislado para no tocar la configuración personal del usuario. Los modelos disponibles se descubren en vivo.
>
> **MiniMax:** por API key, guardada en un almacén local de secretos."

**Sobre las barras:**
> "Medimos todo. Diseñamos un formato más compacto para que el modelo escriba las operaciones con menos texto repetido, y lo comparamos con el anterior: seis corridas por formato con Claude Haiku. La salida bajó de 46 500 a 15 700 tokens, el tiempo de 164 a 63 segundos y el costo de 2,6 a 0,9 centavos por página. Los reintentos también bajaron, de 4 de 6 a 1 de 6, pero con esa muestra el resultado no es estadísticamente significativo (p ≈ 0,24), así que lo reportamos como tendencia, no como conclusión."

---

## 7. Calidad de diseño y banco de imágenes (2 min 30 s)

**Di la historia:**
> "El primer resultado con Haiku era legible pero tímido: un titular de 32 píxeles, una foto chiquita, la agenda en una tabla. Lo criticamos sin piedad y descubrimos que muchos límites **no eran del modelo sino del producto**. Aunque el modelo quisiera hacer un cartel, Pudly no se lo permitía."

Recorre las tarjetas:

- **Tipografía de cartel.** "No había estilos para titulares gigantes. Agregamos tokens como `poster`, `display-serif`, `numeral` y `eyebrow`."
- **Tipografía fluida.** "Un titular de 120 px en escritorio no cabe en un móvil. Ahora un token define un mínimo y un máximo, y el tamaño escala con el ancho del contenedor usando `clamp` de CSS. Un solo valor sirve para todas las pantallas."
- **Texto sobre foto.** "La técnica clásica de los festivales es foto a sangre, capa oscura translúcida y texto blanco anclado abajo. Antes no se podía anclar abajo; lo agregamos."
- **Contraste con nombre.** "El control de contraste daba falsos positivos con texto blanco sobre foto. Ahora entiende las capas, y cuando algo falla dice exactamente qué nodo es."
- **Dirección de arte.** "Escribimos once reglas editoriales que van en el brief: contraste de escala, no repetir fotos, fotos de igual altura en una retícula, etc."
- **Geometría por cajas de línea.** "Un titular con interlineado muy apretado se marcaba como solapado sin estarlo. Corregimos la medición."

**Banco de imágenes, el proceso completo:**
> "El banco de imágenes resuelve un problema típico: si le pides fotos a un modelo, inventa URLs que no existen o usa imágenes con derechos de autor.
>
> 1. **Búsqueda:** con un script consultamos Openverse, el buscador de contenido abierto, y StockSnap, por temas como montañas, conciertos o naturaleza.
> 2. **Solo CC0:** dominio público, sin restricciones de uso.
> 3. **Descarga verificada:** cada archivo se descarga y se le calcula un hash SHA-256, su huella digital.
> 4. **Hoja de contactos:** generamos una página con todas las miniaturas y la revisamos a mano. Excluimos las que tenían rostros en primer plano, logos o texto. De 110 quedaron 104.
> 5. **Metadatos:** cada foto tiene texto alternativo en español, etiquetas, orientación, color dominante, licencia, autor y URL de origen. Todo va en un manifiesto JSON.
>
> En cada corrida, Pudly compara las palabras de la petición con las etiquetas de cada foto y le ofrece al modelo las 40 más relevantes. El esquema de respuesta solo acepta esos 40 ids. Cuando el servidor entrega una foto, vuelve a verificar su hash. Y al exportar a Vue se copian las fotos usadas junto con un archivo de atribución con autor, licencia y fuente de cada una."

**Responsive plano:**
> "El diseño base es el de móvil, y solo se permiten ajustes para tablet y escritorio. Si el modelo intenta una regla para 'mobile', se rechaza con un mensaje claro en vez de ignorarla en silencio."

---

## 8. Historial (45 s)

**Di:**
> "El historial **solo avanza**. Cada cambio sube la revisión en uno. Undo no borra nada: aplica las operaciones inversas como un cambio nuevo. Restaurar una versión vieja también crea una revisión nueva con el contenido de la vieja. Así nunca se pierde nada, el propio Restore se puede deshacer, y las corridas que apuntan a revisiones anteriores siguen siendo válidas. Además hay instantáneas automáticas y una auditoría de cada transición."

---

## 9. Exportación (45 s)

**Di:**
> "Del mismo documento salen tres cosas:
> - **Vue:** un zip con un proyecto que compila, las fotos usadas y su atribución, más un reporte de fidelidad que dice nodo por nodo qué se tradujo exacto y qué se aproximó.
> - **Native:** el documento puro en JSON más la procedencia de las fotos. Es el formato de intercambio.
> - **Figma:** un plugin de desarrollo que recrea la página con capas editables y auto layout. Lo marcamos como **parcial** porque las fotos todavía no se incrustan y los tokens se aplanan. Preferimos que la herramienta lo diga a que lo descubra el usuario."

---

## 10. Tecnologías (45 s)

**Di:**
> "El stack es deliberadamente pequeño. Todo en **TypeScript estricto**. El editor es **Vue 3** con **Vite**. El servidor es **Node**. En producción solo hay dos dependencias: Vue y fflate, para generar los zip. Los datos se guardan como archivos JSON locales, sin base de datos ni Docker.
>
> Para calidad usamos **Vitest** en pruebas de dominio, integración y componentes, **Playwright** para pruebas en un navegador real, **ESLint** y **vue-tsc** para el chequeo de tipos. La app de escritorio usa **Tauri 2 con Rust**, que reutiliza el WebView del sistema y por eso pesa mucho menos que Electron."

---

## 11. Proceso y OpenSpec (2 min)

**Di qué es OpenSpec:**
> "Gran parte del código se escribió con agentes de IA, así que necesitábamos una disciplina que evitara 'parece que funciona'. Para eso usamos **OpenSpec**: una metodología de desarrollo guiado por especificaciones. Cada cambio vive en una carpeta con cuatro documentos:
>
> 1. **proposal.md:** por qué hace falta el cambio y qué alcance tiene.
> 2. **specs/:** los requisitos escritos como **escenarios** verificables, con la forma 'CUANDO pasa esto, ENTONCES debe pasar aquello'.
> 3. **design.md:** cómo se va a implementar y qué alternativas se descartaron.
> 4. **tasks.md:** la lista de tareas."

**Ejemplo concreto: el banco de imágenes.**
> "La especificación del banco de imágenes tiene escenarios como:
> - *Descarga verificada:* cuando se descarga una foto, su hash debe coincidir con el del manifiesto.
> - *Id desconocido:* cuando el modelo propone una foto que no le ofrecimos, la operación se rechaza.
> - *Render en canvas:* una foto del banco debe verse en el editor.
>
> Cada escenario se enlaza con una prueba automática concreta. Ese mapa está en `docs/scenario-traceability.md`."

**Las reglas del proceso:**
> "Una tarea solo se marca como hecha cuando su comportamiento pasa la verificación, no cuando el código existe. De las 7 tareas del banco de imágenes hay 5 hechas y 2 abiertas: por ejemplo, incrustar fotos en Figma sigue pendiente y así está marcado.
>
> Para aceptar que la generación funciona hace falta una corrida real con el proveedor; que el programa termine sin error no prueba nada. Llevamos además una bitácora de desarrollo con decisiones, fallos y cifras, y separamos al agente que implementa del que hace QA.
>
> Hoy hay 15 cambios activos, desde los cimientos del motor hasta la dirección de arte editorial y la observabilidad de corridas."

**Si preguntan:**
- **"¿Para qué tanta especificación?"** — Porque con agentes de IA es fácil producir código que parece correcto. La especificación con escenarios es el contrato contra el que se verifica, y deja trazabilidad de por qué existe cada comportamiento.

---

## 12. Estado y cierre (1 min)

**Di:**
> "Hoy está verificado: build, lint y 597 pruebas en verde; generación completa con revisión en tres anchos aprobada; edición con IA y desde el inspector; historial completo; exportación Vue y nativa; y dos cuentas de Claude desde la interfaz.
>
> Lo que sigue:
> - Que la IA pueda cambiar reglas responsive y tipografía sin borrar y recrear nodos.
> - Fotos dentro del plugin de Figma.
> - Un banco más grande.
> - Repetir la comparación de formatos con una muestra mayor.
> - Llevar la app de escritorio al nivel del editor web."

**Frase final:**
> "La apuesta de Pudly es que la IA sea un colaborador que propone y la aplicación el editor que decide, con todo medido, versionado y verificable."
