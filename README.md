# Gasolineras Card

Tarjeta para Home Assistant que muestra las gasolineras más baratas de España alrededor de una persona o un dispositivo, con un botón para ir en Google Maps, Apple Maps o Waze.

Usa los precios oficiales del Ministerio para la Transición Ecológica. No necesita integraciones, sensores, claves de API ni YAML.

![Gasolineras Card](docs/screenshot.png)

*(English summary at the end.)*

## Qué hace

- Detecta quién ha iniciado sesión en Home Assistant y busca alrededor de la posición de su persona. Si el panel lo comparten varias personas, cada una ve sus gasolineras.
- Lista las más baratas por combustible (diésel y gasolina 95 por defecto; hay 12 disponibles) con precio, distancia, horario y diferencia con la media de la zona.
- Permite cambiar el radio desde la propia tarjeta (5, 10, 20 o 30 km por defecto). Recuerda la elección en cada dispositivo.
- Se actualiza sola cuando te mueves más de 300 m o cuando los datos tienen más de 30 minutos.
- Si el servicio del Ministerio falla, sigue mostrando los últimos precios guardados con un aviso visible que indica el error y su antigüedad.
- Se recupera sola cuando el servicio vuelve, sin recargar la página (ver [Caídas del servicio](#caídas-del-servicio)).
- Está en castellano, catalán e inglés, según el idioma de tu perfil de Home Assistant.
- Incluye editor visual.

## Instalación

### Con HACS (recomendado)

1. En HACS, abre el menú de los tres puntos y elige **Repositorios personalizados**.
2. Añade `https://github.com/arnaupool/ha-gasolineras-card` con la categoría **Dashboard** (en versiones antiguas de HACS, **Lovelace**).
3. Busca **Gasolineras Card**, descárgala y recarga el navegador.

### Manual

1. Copia `gasolineras-card.js` en la carpeta `config/www/` de Home Assistant.
2. En **Ajustes > Paneles > Recursos**, añade `/local/gasolineras-card.js` como **Módulo JavaScript**.
3. Recarga el navegador.

## Uso

Añade la tarjeta desde el editor del panel (busca "Gasolineras") o en YAML:

```yaml
type: custom:gasolineras-card
```

No hace falta nada más si tu usuario de Home Assistant está enlazado a una persona con ubicación GPS (lo normal con la app de Home Assistant). Para fijar otra ubicación, elige una entidad:

```yaml
type: custom:gasolineras-card
entity: device_tracker.mi_coche
```

### Cómo elige la ubicación

1. Si has puesto `entity`, usa esa entidad (`person`, `device_tracker` o `zone`).
2. Si no, busca la `person` enlazada al usuario que ha iniciado sesión y usa su posición.
3. Si no encuentra ninguna, la tarjeta te lo indica.

Para enlazar un usuario a una persona: **Ajustes > Personas**, abre la persona y elige el usuario y el dispositivo que la sigue.

## Opciones

Todas son opcionales.

| Opción | Por defecto | Descripción |
|---|---|---|
| `entity` | (vacío) | Entidad con `latitude` y `longitude`. Vacío: la persona del usuario que ha iniciado sesión. |
| `fuels` | `[diesel, gasoline_95]` | Combustibles que se muestran, en este orden. Ver la tabla de abajo. |
| `radius` | `10` | Radio inicial en km (1 a 50). |
| `radius_options` | `[5, 10, 20, 30]` | Botones de radio que se muestran. |
| `count` | `5` | Gasolineras por combustible (1 a 20). |
| `maps` | `google` | App para la ruta: `google`, `apple` o `waze`. |
| `title` | (vacío) | Título encima de la tarjeta. |
| `show_average` | `true` | Muestra la media de la zona y la diferencia de cada gasolinera. |
| `show_hours` | `true` | Muestra el horario. |
| `accent_color` | (vacío) | Color de acento en hex, por ejemplo `"#F4C95D"`. Vacío: el color principal del tema. |

### Combustibles

| Clave | Combustible | Clave | Combustible |
|---|---|---|---|
| `diesel` | Gasóleo A | `gasoline_98` | Gasolina 98 E5 |
| `diesel_premium` | Gasóleo premium | `lpg` | GLP (autogás) |
| `diesel_b` | Gasóleo B | `cng` | Gas natural comprimido (€/kg) |
| `renewable_diesel` | Diésel renovable | `lng` | Gas natural licuado (€/kg) |
| `gasoline_95` | Gasolina 95 E5 | `hydrogen` | Hidrógeno (€/kg) |
| `gasoline_95_premium` | Gasolina 95 E5 premium | `adblue` | AdBlue |

### Ejemplo completo

```yaml
type: custom:gasolineras-card
title: Repostar
fuels:
  - gasoline_98
  - lpg
radius: 20
radius_options: [10, 20, 40]
count: 3
maps: waze
show_hours: false
accent_color: "#F4C95D"
```

### Color desde el tema

En lugar de `accent_color` puedes definir estas variables en tu tema:

```yaml
gasolineras-accent-color: "#F4C95D"
gasolineras-on-accent-color: "#1c1b1f"
```

## Privacidad y datos

- La tarjeta descarga los precios directamente desde el navegador o la app al servicio público del Ministerio (`sedeaplicaciones.minetur.gob.es`). No pasa por ningún otro servidor.
- Solo pide las provincias que tocan el radio de búsqueda. Tu posición exacta no sale del dispositivo: el Ministerio solo ve qué provincias se consultan.
- Guarda una copia reducida de cada provincia en el almacenamiento local del navegador durante 30 minutos, con un máximo de 6 provincias.

Datos: [Geoportal de Gasolineras](https://geoportalgasolineras.es) del Ministerio para la Transición Ecológica y el Reto Demográfico, reutilizados según sus condiciones de datos abiertos.

## Caídas del servicio

El servicio del Ministerio a veces deja de responder durante horas o días. La tarjeta se protege así:

- **Reintentos espaciados:** tras un fallo vuelve a probar al cabo de 1, 2, 4 y 8 minutos, y después cada 15. Entre medias usa la copia guardada y no hace peticiones, aunque Home Assistant actualice el panel.
- **Recuperación inmediata:** al volver a abrir la app o al recuperar la conexión, prueba en el momento. El botón de actualizar siempre prueba.
- **Respuestas rotas:** si el servicio vuelve a medias (una página de mantenimiento, un aviso de error o muchas menos gasolineras que la copia guardada), la tarjeta no sobrescribe los precios buenos y lo trata como un fallo más.
- **Caché dañada:** si una provincia guardada o el índice de la caché se corrompen, se descartan y se vuelven a descargar. Si el almacenamiento se llena, se liberan primero las provincias más antiguas.

Cuando la descarga vuelve a funcionar, el aviso desaparece solo.

## Limitaciones

- La distancia es en línea recta, no por carretera. La ruta en el mapa puede ser algo más larga.
- Solo cubre España (península, Baleares, Canarias, Ceuta y Melilla).
- Los precios son los que comunican las gasolineras al Ministerio. Puede haber retrasos o errores en el origen.
- Cada provincia ocupa entre 50 y 900 KB al descargarse. Con un radio grande en una zona entre varias provincias, la primera carga puede tardar unos segundos.

## Desarrollo

Requiere Node.js 20 o superior. No hay dependencias.

```bash
npm test          # tests unitarios
npm run bounds    # regenera los límites de cada provincia desde la API
```

Para probar la tarjeta sin Home Assistant, sirve la raíz del repositorio (por ejemplo, `npx serve .`) y abre `/demo/`. La demo usa un `hass` simulado y datos reales.

## Licencia

MIT. Ver [LICENSE](LICENSE).

---

## English summary

A Home Assistant card listing the cheapest fuel stations in Spain around a person or device tracker, with a one-tap route in Google Maps, Apple Maps or Waze. Prices come from the official open API of the Spanish Ministry for the Ecological Transition.

Install it with HACS as a custom repository (category **Dashboard**) and add `type: custom:gasolineras-card`. With no options, it uses the `person` linked to the logged-in user, so every household member sees stations around their own phone. Set `entity` to follow any `person`, `device_tracker` or `zone` instead. All options are listed in the table above; the UI is available in Spanish, Catalan and English.

The browser downloads only the provinces that intersect the search radius, so the exact position never leaves the device.

When the ministry service goes down, the card keeps showing the saved prices with a visible warning, retries with a back-off (1, 2, 4, 8, then every 15 minutes), retries at once when the app returns to the foreground or the network comes back, refuses broken or truncated answers, and repairs a damaged cache. It recovers by itself when the service is back.
