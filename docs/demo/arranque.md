# Arranque para la demo · navegador y ventana de app

Pudly **no usa Docker**: da igual si Docker está encendido o apagado. Todo corre con Node en tu Mac: un servidor local en el puerto 5174 y el editor en el navegador.

## 1. Terminal: preparar y levantar el servidor

Abre una terminal y ejecuta, en este orden:

```bash
cd /Users/camiloescobar/projects/codex-design
```

Si quedó algo escuchando en el 5174 (un Pudly anterior), ciérralo:

```bash
lsof -tiTCP:5174 -sTCP:LISTEN | xargs kill 2>/dev/null; true
```

Compila el editor con el código actual:

```bash
npm run build
```

Levanta el servidor con la biblioteca de demo y déjalo corriendo en esa terminal:

```bash
PUDLY_DATA_DIR=.codex-design/demo-library PUDLY_PORT=5174 npx tsx server/index.ts
```

Debe imprimir `Pudly server listening on http://127.0.0.1:5174`. Para apagarlo, pulsa Ctrl-C en esa terminal.

No hace falta `CLAUDE_CONFIG_DIR`: las dos cuentas de Claude se eligen dentro de Pudly, en *Model & connection* («Prueba claude» es la principal y «Cuenta 2» la de la UTP).

## 2. Abrir el editor en el navegador

En otra terminal:

```bash
open -a "Google Chrome" http://localhost:5174
```

## 3. Abrir Pudly como ventana de app

Esto abre una ventana de Chrome sin pestañas ni barra de direcciones, que se ve como una app de escritorio y usa el mismo servidor:

```bash
open -na "Google Chrome" --args --app=http://localhost:5174 --window-size=1440,900
```

Las dos ventanas comparten servidor y biblioteca. Si generas en una, recarga la otra (Cmd-R) para ver el resultado.

## 4. Comprobación de 30 segundos antes de empezar

```bash
curl -s localhost:5174/api/image-bank | python3 -c "import sys,json; print(sum(i['available'] for i in json.load(sys.stdin)['images']), 'fotos disponibles')"
```

Debe decir `104 fotos disponibles`. En Pudly, abre *Model & connection*, elige **Claude Code · Prueba claude** (o **Cuenta 2**), **Sonnet 5.5**, **Low**, y pulsa **Test connection**.

## Sobre la app de escritorio nativa (Tauri)

El repositorio incluye `desktop/` («Pudly Desktop Prototype»), pero **no sirve para esta demo**:
- **No genera diseños.** Solo crea, edita y exporta en JSON.
- **No sirve las fotos del banco.** Habla con su backend por stdin y no por localhost.
- **Guarda en otra biblioteca.**
- **La compilación es antigua.** No tiene los tokens de cartel ni el banco de imágenes.

Para mostrarla como "app" en la demo, usa la ventana de Chrome del paso 3.
