# La Gira

Juego de fiesta musical para jugar en el sofá, al estilo Mario Party.

La tele (o un portátil) es la pantalla y suena la música; los móviles son los mandos y se unen con un QR. De 2 a 8 jugadores, cada uno por su cuenta. En cada ronda una ruleta elige un minijuego, el minijuego da puntos y los puntos solo deciden qué dado tira cada jugador. Después todos avanzan por un tablero que se genera nuevo en cada partida. El primero que llega al estadio tiene que superar el bis final para ganar.

Es el segundo juego después de [Moviola](https://github.com/angelgarrido/moviola), del que copia la forma: la pantalla manda, los móviles solo dibujan y envían órdenes.

## Estado

El repositorio se está montando: todavía no hay código del juego. Primero va una prueba de concepto (PoC) jugable en modo demostración.

## Reglas (objetivo de la PoC)

- Se juega en voz alta: las respuestas se gritan y el resto del grupo las valida. Nadie escribe respuestas.
- Nadie queda eliminado y todos tiran el dado en cada ronda.
- Dados según los puntos del minijuego: el mejor tira un dado de 3 a 8, los demás de 1 a 6 y el último de 1 a 4.
- Un retroceso nunca es de más de 3 casillas, y el último recibe ayuda.
- Cuando un minijuego necesita que alguien actúe (tararear, hacer mímica, dibujar, recitar), el juego lo elige al azar, y nadie repite hasta que todos hayan actuado una vez.
- Los equipos se forman al momento para cada minijuego; no hay equipos fijos.
- Tablero de 20, 30 o 40 casillas.

Minijuegos previstos:

- Con pulsador: fragmento relámpago, portada oculta, adivina la letra y quiz.
- De actuar: tararea, mímica, dibuja el título y recítala.

## Música

Listas editoriales de Deezer, con fragmentos de 30 segundos y portadas, pedidas desde el navegador. Las letras vienen de LRCLIB. No se usa Spotify.

Es un piloto privado: aún no se han revisado las condiciones de uso de Deezer y las letras tienen derechos de autor.

## Desplegar

Cuenta AWS de Moviola, perfil `moviola-temp`, región `eu-west-3`. Dominio: `lagira.agp.cat` en `prod` y `{stage}.lagira.agp.cat` en el resto. Los scripts llegarán con el código; serán los mismos que en Moviola (`sso`, `deploy:dev`, `deploy:prod`, `secrets:load*`, `remove`).

Secretos (ver `.secrets.template`): solo `SecretRoomTokenKey`.

## Pendiente

- Todo: el código del juego, la PoC en modo demostración y el primer despliegue.
- Nada se ha probado contra AWS, en móviles reales ni con música real de Deezer.
