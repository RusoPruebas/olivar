# Olivar

Aplicación web progresiva para llevar el control de la cosecha de aceituna: vales de báscula, análisis de la cooperativa, superficie de las fincas y estadísticas por campaña.

Demo: https://olivar-nu.vercel.app

## Funcionalidades

- **Recogidas por vale.** Cada recogida corresponde a un día y una finca, con uno o varios vales de báscula (número y kilos).
- **Análisis posterior.** Materia grasa, humedad, acidez y rendimiento neto se añaden a cada vale cuando la cooperativa los entrega. La app lista los vales pendientes.
- **Medición de fincas.** Dibujo de lindes sobre la ortofoto del PNOA, con capa opcional de Catastro, o captura de puntos con el GPS del móvil. Calcula superficie y perímetro.
- **Estadísticas.** Kilos por finca, kg/ha, kg/olivo, medias ponderadas por kilos, aceite estimado, calendario de recogida y comparación con la campaña anterior.
- **Explotaciones compartidas.** Varios usuarios pueden trabajar sobre la misma explotación con roles de titular o colaborador. Cada explotación está aislada del resto.
- **Uso sin conexión.** Los cambios se guardan en el dispositivo y se sincronizan al recuperar la conexión.
- **Exportación.** CSV (una fila por vale) y copia de seguridad en JSON.

## Tecnología

| Parte | Herramienta |
|---|---|
| Interfaz | HTML, CSS y JavaScript sin framework ni paso de compilación |
| Base de datos y autenticación | Supabase (PostgreSQL, Auth, Realtime) |
| Mapa | Leaflet, ortofoto PNOA (IGN) y WMS de Catastro |
| Alojamiento | Vercel (sitio estático) |

Leaflet y `supabase-js` se incluyen en `lib/` para que la aplicación funcione sin conexión.

## Estructura

```
├── index.html
├── app.js                 lógica de la aplicación
├── config.js              URL y clave pública de Supabase
├── sw.js                  service worker
├── manifest.webmanifest
├── vercel.json
├── icons/
├── lib/                   leaflet, supabase-js
└── supabase/schema.sql    tablas, políticas RLS y funciones
```

## Modelo de datos y seguridad

- `explotaciones`: nombre y ajustes.
- `miembros`: relación usuario–explotación con rol `titular` o `colaborador`.
- `fincas` y `recogidas`: datos de la aplicación en una columna `jsonb`, asociados a una explotación.

El acceso se controla con Row Level Security: un usuario solo puede leer y escribir filas de las explotaciones a las que pertenece. Solo el titular puede borrar fincas y gestionar miembros. Las funciones de comprobación de permisos están en un esquema no expuesto por la API.

El esquema `informes` contiene vistas de solo lectura (fincas, recogidas, vales y resumen por finca y campaña) para consultar los datos desde el panel de Supabase.

## Sincronización

Cada cambio se aplica en local y se añade a una cola persistida en `localStorage`. La cola se envía a Supabase en lotes cuando hay conexión; después se descargan los datos del servidor, respetando los cambios aún no enviados. Los demás dispositivos reciben las modificaciones mediante Realtime. En caso de conflicto prevalece la última escritura.

## Instalación

1. Crear un proyecto en Supabase y ejecutar `supabase/schema.sql` en el SQL Editor.
2. En Authentication, desactivar el registro de nuevos usuarios y crear las cuentas manualmente.
3. Indicar en `config.js` la URL del proyecto y la clave pública (`anon` o `publishable`). No usar nunca la clave `service_role`.
4. Desplegar el repositorio en Vercel con el preset *Other*.

La guía detallada está en [`LEEME.md`](LEEME.md).

Para publicar una nueva versión, actualizar la constante `VERSION` de `sw.js` para que los clientes descarguen los archivos nuevos.

## Pendiente

- Copias de seguridad automáticas
- Lectura de vales y análisis a partir de una foto
- Gastos por finca y coste por kilo
- Liquidaciones de la cooperativa
- Registro de cuadrilla y peonadas
- Cuaderno de tratamientos fitosanitarios
- Informe de campaña en PDF

## Créditos

Ortofotos PNOA © Instituto Geográfico Nacional. Cartografía © Dirección General del Catastro. Leaflet (BSD-2-Clause) y supabase-js (MIT).
