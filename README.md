# La Gira

Juego de fiesta de música. Cada ronda es un minijuego con canciones; quien mejor lo hace tira un dado mejor y avanza por el tablero. Gana quien llega al estadio y supera el bis final.

La tele (o un portátil) es la pantalla y por ella sale el sonido. Los móviles son los mandos: se unen con un QR. Quien no tenga móvil juega desde la pantalla.

Es el segundo juego después de [Moviola](https://github.com/angelgarrido/moviola), del que copia la forma: la pantalla manda, los móviles solo dibujan y envían órdenes. También copia sus personajes, sus expresiones y la forma de montar las salas.

## Cómo se juega

De 2 a 8 jugadores, cada uno por su cuenta. Los equipos se forman al azar solo para las pruebas que los necesitan.

1. **La ruleta** elige el minijuego. Cada 3 rondas lo elige quien va último. Nunca sale el mismo dos veces seguidas.
2. **El minijuego** reparte puntos.
3. **Los dados.** Los puntos solo deciden el dado: el mejor tira de 3 a 8, el resto de 1 a 6 y el último de 1 a 4 (con más de 2 jugadores).
4. **El tablero.** Cada jugador avanza y cumple su casilla. Quien va último recibe un empujón de +1 si cae en una casilla sin efecto.
5. **El bis final.** La gira acaba en un recinto famoso, distinto en cada partida (Wembley, el Bernabéu, el Madison Square Garden…). Al llegar hay que acertar una canción más. Si se falla, se retroceden 3 casillas.

Todo se dice **en voz alta**. Nadie escribe: la respuesta se grita y el resto decide si vale.

### Minijuegos

| Minijuego | Tipo | Cómo es |
| --- | --- | --- |
| Fragmento relámpago | Pulsador | Suena 1 segundo de canción; se puede pedir más (3 y 5 s) |
| Portada oculta | Pulsador | La portada aparece borrosa o tapada con piezas y se va descubriendo |
| Adivina la letra | Pulsador | La letra en pantalla con puntos donde faltan palabras |
| Quiz | Pulsador | Una pregunta sobre la canción con el fragmento de fondo |
| Duelo | Pulsador | Dos jugadores al azar, cara a cara: solo ellos pueden pulsar y el resto hace de jurado. Nadie repite duelo hasta que hayan jugado todos |
| Línea de tiempo | Pulsador | Salen cuatro canciones sin su año; quien pulsa las ordena en su móvil, arrastrándolas de la más antigua a la más nueva, y la pantalla enseña el orden mientras lo cambia. Al enviarlo, el juego lo comprueba solo. Sin móvil se ordenan desde la pantalla con ▲▼, y si falla el móvil se puede decir en voz alta y que juzguen los demás |
| Tararea | Actuación | Alguien tararea sin letra |
| Mímica | Actuación | Sin hablar ni cantar: el título o el grupo |
| Dibuja el título | Actuación | Se dibuja en el móvil y se ve en la pantalla |
| Recítala | Actuación | Se lee la letra con voz de telediario |

**Pulsador:** el primero que pulsa «¡Lo sé!» responde en voz alta y los demás juzgan. Acertar vale 3, 2 o 1 según las pistas pedidas (2 en las pruebas sin pistas). Fallar resta 1 y cierra esa canción para todos. Son 3 canciones por ronda.

**Actuación:** actúa alguien elegido al azar, y no repite hasta que hayan actuado todos. Tiene 60 segundos. Si adivinan con más de 30 segundos por delante valen 3 puntos; si no, 2. En equipo los gana todo el equipo, y si no lo adivinan hay rebote de +1 para el otro. Cuando adivinan todos, puntúan quien actúa y quien acierta. Cada jugador puede pasar el foco una vez por partida.

### Tablero

Es una carretera con curvas que sube hasta el estadio. Las fichas saltan de casilla en casilla y cada tirada sale en grande sobre el tablero. Es distinto en cada partida (20, 30 o 40 casillas) y sigue unas normas para que sea justo: ningún retroceso de más de 3, ninguno en las primeras casillas ni dos seguidos, y siempre uno cerca del final. Las sorpresas tampoco salen en las primeras casillas.

| Casilla | Efecto |
| --- | --- |
| +1, +2, +3 | Avanza |
| −1, −2, −3 | Retrocede |
| Atajo | Avanza 4 |
| Cambio | Cambia el sitio con el líder |
| Robo | Quita 2 casillas al líder y se las queda |
| Bis | Tira otra vez |
| Sorpresa «?» | No se sabe qué es hasta que alguien cae en ella: puede ser cualquiera de las anteriores, y cambia cada vez. Nunca hace retroceder al último |

## Música

- **La fuente se elige al crear la partida: Deezer o iTunes.** Las dos dan fragmentos de 30 segundos y portadas, y el navegador las llama directamente, sin clave.
  - **Deezer** (JSONP): primero música española (clásicos, los 80, los 90, los 2000, pop y rock 2000-2010), luego «Lo que suena ahora en España» (la lista de éxitos de hoy, de cualquier país) y listas internacionales por décadas. Las españolas son listas públicas hechas por usuarios de Deezer, porque sus editores no tienen listas españolas por décadas: si una desaparece, la partida avisa de que Deezer no la ha devuelto. Las direcciones de los fragmentos caducan a los pocos minutos, así que se piden justo antes de usarlas.
  - **iTunes** (listas «top canciones» de España por género): no tiene listas por décadas. Sus fragmentos no caducan.
- Al desvelar la respuesta sale un botón para comprar o escuchar la canción entera (Apple Music o Deezer). Con iTunes se indica «Fragmento cortesía de iTunes», como piden sus condiciones.
- **LRCLIB** da las letras. Si una canción no tiene letra, la prueba cambia a otra.

Es un piloto privado: aún no se han revisado las condiciones de uso de Deezer y las letras tienen derechos de autor (ver «Pendiente»).

## Probarlo

Hace falta Node 22 o superior.

```bash
npm install
npm run demo     # http://localhost:5173/?demo
```

- `/?demo`: canciones inventadas y melodías sintetizadas, sin red. Los mandos son otras pestañas del mismo navegador.
- `/` sin servidor desplegado: música real de Deezer, y los mandos también son otras pestañas del mismo navegador.
- Con el servidor desplegado: salas de verdad con los móviles.
- `/?tv3d` (o «¿Tu tele puede con el 3D? Pruébalo» en la portada): una prueba del tablero en 3D para abrir en el navegador de la tele. Enseña los fotogramas por segundo, la calidad, la tarjeta gráfica y si el dado cae en el número que dice. La calidad empieza según lo que cuenta el aparato y baja sola si va lento; los botones (que se manejan con el mando de la tele) o `&calidad=alta|media|baja` en la dirección la fijan a mano. «Nitidez − / +» cambia la resolución a la que dibuja (hasta los píxeles reales de la pantalla, que muchas teles no dan a la página) y «Suavizado» quita los dientes de sierra de los bordes; las dos se guardan en la dirección (`&escala=`, `&suavizado=si`). «Alta» usa materiales realistas, focos de verdad y sombras; «Media» y «Baja» un aspecto de dibujos animados mucho más ligero (focos pintados en el suelo y una sombra difuminada bajo la ficha y el dado), y «Baja» además dibuja a menos resolución. Ninguna dibuja más píxeles que la pantalla. Si no hay WebGL, lo dice. Los móviles nunca descargan este código.

Si la pantalla se cierra o se recarga a mitad de partida, al volver a abrirla ofrece «Continuar la partida» en la misma sala, y los mandos siguen dentro. Una actuación que estaba en marcha vuelve a empezar, y si los dados ya estaban tirados, las fichas se mueven otra vez desde donde estaban antes de tirarlos.

```bash
npm test                # motor, tablero, preguntas y tokens
npm run test:coverage   # lo mismo con el mínimo de cobertura (75 %)
npm run typecheck
npm run build
```

## Desplegar

Cuenta AWS de Moviola, perfil `moviola-temp`, región `eu-west-3`. Dominio: `lagira.agp.cat` en `prod` y `{stage}.lagira.agp.cat` en el resto. Los secretos son `SecretRoomTokenKey` y `SecretAdminKey` (ver `secrets.template`).

```bash
npm run sso                          # inicio de sesión de AWS
cp secrets.template .secrets.dev    # y rellena las dos claves (openssl rand -hex 32)
npm run deploy:dev                   # carga .secrets.dev y despliega el stage dev
```

Para producción: `.secrets.prod` y `npm run deploy:prod`. `npm run remove` borra un stage.

El servidor crea salas y firma los tokens de los mandos. Solo guarda, en una tabla, el código y la hora de cada sala mientras sus tokens valen (12 horas) y los códigos bloqueados; nada personal. La partida vive en la pantalla.

### Administración

La página oculta `/?admin` pide la clave `SecretAdminKey` y muestra las salas abiertas, con su código y la hora a la que se crearon. Desde ahí se puede:

- **Cerrar una sala:** se acaba su partida, la pantalla y los mandos lo ven al momento y nadie puede volver a entrar. Las conexiones que siguieran abiertas se cortan en menos de 5 minutos.
- **Bloquear un código:** además de cerrarla, ese código no se vuelve a dar nunca.

Necesita el servidor desplegado: en modo demostración o sin servidor no hay nada que administrar.

## Estructura

| Ruta | Qué es |
| --- | --- |
| `web/src/engine.ts` | El motor del juego. No toca la pantalla ni la red |
| `web/src/board.ts` | Genera el tablero |
| `web/src/route.ts` | La forma de la carretera: dónde va cada casilla en la pantalla |
| `web/src/quiz.ts` | Preguntas y huecos en la letra |
| `web/src/music.ts` | Deezer, iTunes y LRCLIB |
| `web/src/demo.ts` | Canciones inventadas para la demo y las pruebas |
| `web/src/ui.ts` | Dibuja la pantalla, los mandos y los espectadores |
| `web/src/main.ts` | Inicio: crear o unirse a una sala |
| `web/src/characters.ts` | Los personajes y sus expresiones (de Moviola) |
| `functions/src` | Salas, tokens y permisos del canal en tiempo real |
| `assets/brand` | El logo (lo genera `scripts/logo.py`) |

## Marca

Logo, colores, tipografía, iconos, personajes y tono de voz: [`docs/brand/brand-book.md`](docs/brand/brand-book.md). Los originales del logo están en `assets/brand/` y los genera `scripts/logo.py`.

## Pendiente

Cada punto tiene su incidencia en el tablero [La Gira](https://github.com/users/angelgarrido/projects/3).

- Nada se ha probado contra AWS: ni el despliegue ni las salas con móviles reales (#6).
- `POST /rooms` es público: conviene limitar peticiones antes de difundir la dirección (#15).
- La música real se ha comprobado contra Deezer, iTunes y LRCLIB, pero no una partida entera con ella en un navegador (#7).
- **Condiciones de uso (#14), sin resolver.** Las de Deezer (27 de octubre de 2026) exigen una aplicación aprobada por Deezer, solo permiten escuchar el audio a través de su reproductor (Deezer Widget) y piden su logo bien visible; además prohíben combinar el contenido con imágenes o transformarlo (las portadas borrosas o en piezas). Tal como está, La Gira no las cumple, ni siquiera en casa. LRCLIB no publica condiciones ni licencia para las letras. Hay que decidir qué hacer antes de enseñarlo fuera de casa; el detalle está en `docs/inventory.md`.
- El secreto de quien actúa viaja en el estado de la sala; solo lo enseña su dispositivo, pero alguien con conocimientos podría verlo.
- Un mando puede hacerse pasar por otro jugador de su sala (pulsar o tirar el dado por él): la pantalla no sabe qué móvil es de quién, solo lo que cada uno dice. Lo que nunca puede es hacer de pantalla (juzgar su propia respuesta o pasar de ronda).
- Banco de preguntas generado con un modelo de lenguaje, con «me gusta» y «no me gusta» (#12): hay una propuesta en `docs/design/question-bank.md`, pendiente de decidir.
- Tablero y dados en 3D con three.js (#41): de momento solo existe la prueba `/?tv3d`; la partida sigue con el tablero de siempre.
- Más minijuegos: dos verdades y una mentira (#10) y karaoke con Spotify (#13).
