# Chess Escritorio

chess.com en su propia ventana de Windows, con icono en la bandeja y avisos de tus partidas diarias.

## Qué hace
- **Avisos de Windows** cuando te toca mover en una diaria (con el rival y el tiempo que te queda), cuando te queda poco tiempo (3 h por defecto) y cuando termina una partida. Al tocar el aviso se abre esa partida.
- Mira tus partidas con la **API pública de chess.com** (sin contraseña, solo tu usuario), cada 2 min, aunque la ventana esté cerrada. La API puede ir unos minutos por detrás de la web.
- **Bandeja** (junto al reloj): lista de partidas en las que te toca, ordenadas por urgencia. Cerrar la ventana la deja en la bandeja.
- **Número rojo en la barra de tareas** y «(3)» en el título con las partidas pendientes.
- Los avisos propios de la web de chess.com (si los activas allí) también salen como avisos de Windows.
- Sesión guardada: inicias sesión una vez y se queda.
- **Iniciar con Windows** (oculta, solo avisos) desde la bandeja o Ajustes.

## Atajos
| Atajo | Qué hace |
|---|---|
| Ctrl+Alt+C | Mostrar u ocultar la app desde cualquier sitio (se cambia en Ajustes) |
| Ctrl+J | Ir a la partida más urgente en la que te toca |
| Ctrl+1 … Ctrl+6 | Inicio, Jugar, Diarias, Problemas, Análisis, Mis partidas |
| Alt+← / Alt+→ (o botones laterales del ratón) | Atrás / adelante |
| F5 · F11 | Recargar · pantalla completa |
| Ctrl+Shift+O | Abrir la página actual en tu navegador |
| Ctrl+Shift+C | Copiar el enlace de la página actual |
| Ctrl+Shift+V | Abrir el enlace de chess.com que tengas copiado |
| Ctrl+Shift+T | Ventana siempre encima |
| Ctrl + / Ctrl − / Ctrl+0 | Zoom (se recuerda) |
| Ctrl+, | Ajustes |

Los enlaces que no son de chess.com se abren en tu navegador. Alt enseña el menú.

## Inicio de sesión
Si «Continuar con Google» da problemas dentro de la app, entra con usuario y contraseña de chess.com.

## Compilar
```sh
npm install
npm test            # lógica de avisos e insignia
npm start           # abrir en desarrollo
npm run dist        # zip + instalador en dist/ (necesita makensis)
```
Se compila desde Linux sin wine: el icono del .exe lo pone `scripts/despues-de-empaquetar.js` (resedit) y el instalador es NSIS propio (`build/instalador.nsi`, por usuario, sin admin). `npm run icono` regenera los iconos.

Ajustes y sesión: `%APPDATA%\Chess Escritorio`.
