# 🐑 Sheeping Bricks (Ovejas y Ladrillos)

Juego de mesa de construir y comerciar en un tablero de hexágonos, para **3–4 jugadores**, pensado para el **móvil en vertical**.
Web estática (HTML + CSS + JavaScript sin compilar) con salas en tiempo real mediante **Firebase Realtime Database**.

**Jugar:** <https://informaticapcorigen.github.io/ovejas-y-ladrillos/>

## Cómo se juega, en corto
Construye poblados, ciudades y carreteras en un valle de hexágonos. Cada hexágono produce madera, arcilla, lana, trigo o mineral cuando sale su número en los dados. Con un 7 aparece **el Bandido**: quien tenga más de 7 cartas descarta la mitad, y quien tiró mueve al bandido y le roba una carta a un vecino.

- **Cartas de progreso:** ⚔️ Alguacil (mueve al bandido y roba), 🛣️ Peones Camineros (2 carreteras gratis), 🎁 Buena Cosecha (2 cartas del banco), 👑 Acaparador (todos te dan un recurso) y 🏆 Punto de Victoria.
- **Bonificaciones:** 🛣️ **Camino más Largo** (5 tramos o más, 2 puntos) y ⚔️ **Mayor Guardia** (3 alguaciles o más, 2 puntos).
- Gana quien llega a 10 puntos (o 12 o 15) en su turno. La ayuda completa está en el botón **?** de la partida.

## Modos
- **Contra bots:** 2 o 3 bots, con dificultad Fácil, Normal, Difícil o Extremo (simula las rondas siguientes antes de jugar; no mira cartas ocultas). Se guarda en el navegador.
- **2 personas en el mismo móvil** (+ 1 o 2 bots), con pantalla de relevo para no verse las cartas.
- **Con amigos:** crea una sala y comparte el enlace (`…/?sala=ABCD`) por WhatsApp. Negociad de viva voz; la app solo pasa las cartas.
- **Eventos del valle (opcional):** a partir de la segunda ronda, cada 3 turnos sale un evento (cosechas, plagas, feria, bandidos…).
- **Encargos del valle (opcional):** 3 encargos a la vista; cumplir uno da una medalla 🏅 de 1 punto, y los de pícaro 🦊 se la roban a quien va por delante. Mejor a 12 puntos: dura como una clásica a 10.

## 📴 Sin conexión e instalable
La primera vez que se abre con internet, el móvil guarda el juego entero (código, ilustraciones, voces y música) con un *service worker* (`sw.js`). Después se puede jugar **sin conexión** contra bots o con 2 personas en el mismo móvil; las salas con amigos vuelven en cuanto hay internet.
Desde el navegador del móvil se puede **añadir a la pantalla de inicio** y se abre como una app.

Al añadir o cambiar imágenes, voces o música:

```powershell
python tools/lista_assets.py
```

y sube el número de `CACHE` en `sw.js` para que los móviles ya instalados lo descarguen.

## 🗣️ Voces
Grabadas con ElevenLabs (voces de España de su biblioteca pública):

| Quién | Voz | Cuándo habla |
|---|---|---|
| El pregonero | Rafael (teatral) | dados, cartas, bonificaciones, eventos, victoria |
| El Bandido | Johnny (burlón) | con un 7, al moverse y al robar |
| Vecino rojo | Moises (andaluz) | al construir, cuando le roban y si gana |
| Vecina azul | Granny (abuela) | ídem |
| Vecino naranja | Gaspar (viejo gruñón) | ídem |
| Vecina blanca | Carioca (andaluza) | ídem |

Cada suceso tiene varias frases y el juego elige una al azar. Las frases están en `tools/frases.py`; para cambiarlas o añadir más:

```powershell
python tools/frases.py
$env:ELEVENLABS_API_KEY = "tu_clave"
python tools/generar_voces.py
```

Solo genera las que faltan (`--forzar` las rehace, `--solo id1,id2` genera solo esas). La clave la escribes tú en la terminal; no se guarda en ningún archivo.
La **música** es la de siempre (hecha con Gemini): `assets/audio/musica.mp3`.

## 🎨 Ilustraciones
Tinta y acuarela. Las casillas y las piezas son las originales; las cartas, el Bandido, la portada y el icono se hicieron con Canva. Para procesar nuevos originales de Canva:

```powershell
python tools/procesar_canva.py <carpeta_originales>
```

Si falta una imagen, el juego dibuja un respaldo con colores y emojis.

## Firebase
`firebase-config.js` apunta al proyecto `catan-el-del-cipote` (el mismo que PiumPium; cada sala vive en `salas/CÓDIGO`). Las reglas de `database.rules.json` sirven para los dos juegos: solo dejan escribir salas con un código válido y campos con forma y tamaño limitados, para que nadie llene la base de datos de basura. Se pegan en la consola de Firebase → Realtime Database → **Reglas** → **Publicar**.

> El estado de la partida lo reciben todos los jugadores completo; alguien con conocimientos podría ver las manos ajenas. Es un juego entre amigos.

## Probar en el PC

```powershell
python -m http.server 8000
```

y abre <http://localhost:8000> (con doble clic en `index.html` no funciona). Para comprobar las reglas: `node tests/sim.mjs` (80 partidas de bots, comprueba también que cada suceso tiene su voz) y `node tests/limpio.mjs` (los bots no usan información oculta) y `node tests/encargos.mjs` (reglas de los encargos).

## Estructura

```
index.html, styles.css   pantallas y estilos (móvil vertical)
app.js                   interfaz y flujo de la partida
game-rules.js            reglas puras (sin DOM ni red)
bot.js                   jugador automático
board-renderer.js        tablero SVG, zoom y arrastre
network.js               salas en Firebase (+ modo local)
voz.js, musica.js, sonido.js, audioctx.js   audio
sw.js, manifest.webmanifest                  modo sin conexión / instalable
assets/                  ilustraciones, voces y música
tools/                   frases, voces, procesado de imágenes
tests/                   simulaciones
```
