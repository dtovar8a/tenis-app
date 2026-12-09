# tenis-app

Web (PWA) para consultar el ranking de tenis, seguir jugadores y ver torneos e inscritos. Sin servidor: se aloja en **GitHub Pages** y lee los datos del repo privado **tenis-datos** con tu código de acceso de GitHub.

> Puesta en marcha completa (repos, Pages, token): ver `../INSTRUCCIONES.md`.

## Qué hace

- **Ranking** individual masculino, con búsqueda y filtros (edad, federación, *Mis categorías*, *Solo seguidos*). Tabla en ordenador, tarjetas en móvil.
- **Jugador:** resumen, **ficha oficial** de iSquad incrustada y **partidos** con marcador set a set (de los seguidos).
- **Torneos** por meses y federación; **inscritos** por categoría, con los seguidos resaltados.
- **Ajustes:** categorías, seguidos, torneos seguidos, *Actualizar ahora* y conexión.
- Instalable como app (móvil y escritorio) y con cáscara cacheada (service worker).

## Estructura

```
index.html
css/estilos.css
js/github.js    # lee/escribe en el repo privado vía API de GitHub
js/datos.js     # carga y cachea los datos (IndexedDB para el ranking)
js/app.js       # enrutado y páginas
manifest.webmanifest, sw.js
icons/          # generados por icons/gen-icons.mjs
```

## Cómo lee/escribe datos

- **Leer:** `GET /repos/{owner}/{repo}/contents/<ruta>` con media `raw` (admite el ranking de varios MB).
- **Seguir / categorías:** `PUT` de `config.json` en el repo privado.
- **Actualizar ahora:** `workflow_dispatch` del flujo `descarga.yml`.

Todo con un **token fino** (Contents RW + Actions RW sobre `tenis-datos`) que se guarda solo en el navegador (`localStorage`).

## Desarrollo local

Al ser módulos ES, ábrela con un servidor estático (no `file://`):

```bash
cd tenis-app
python -m http.server 8080      # o: npx serve .
# abre http://localhost:8080
```

Para regenerar los iconos: `node icons/gen-icons.mjs`.
