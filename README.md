<div align="center">

<img src="icons/icon-192.png" alt="Olivar" width="96" height="96">

# Olivar

**El cuaderno de campaña de la aceituna, en el bolsillo.**

Kilos de cada vale, análisis de la cooperativa, lindes de las fincas y estadísticas por campaña.
Pensado para usarse en el olivar, con guantes, al sol y sin cobertura.

[![PWA](https://img.shields.io/badge/PWA-instalable-4C5A1E?style=flat-square)](#-instalar-en-el-móvil)
[![Offline](https://img.shields.io/badge/funciona-sin%20cobertura-9A7208?style=flat-square)](#-sin-cobertura-sin-problema)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3ECF8E?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com)
[![Vercel](https://img.shields.io/badge/Vercel-desplegado-000?style=flat-square&logo=vercel)](https://olivar-nu.vercel.app)
[![Sin build](https://img.shields.io/badge/build-ninguno-6A3F5B?style=flat-square)](#-tecnología)

[**Abrir la app →**](https://olivar-nu.vercel.app)

</div>

---

## 🫒 Por qué existe

En plena campaña, la libreta de los kilos acaba en el salpicadero del tractor, los vales de la báscula en una caja de zapatos y el rendimiento de la cooperativa llega días después en otro papel. Al final de la temporada, nadie sabe con certeza qué finca rindió más, cuántos kilos faltan por analizar o si este año vamos mejor que el anterior.

Olivar junta todo eso en una app que funciona igual en el móvil del campo que en el ordenador de casa, y que comparte la misma explotación entre varias personas de la familia.

## ✨ Qué hace

| | |
|---|---|
| ⚖️ **Vales de báscula** | Cada recogida es un día en una finca con uno o varios vales. Anotas número y kilos al momento; el total del día se calcula solo. |
| 🧪 **Análisis diferido** | La cooperativa da la materia grasa días después. Los vales quedan **pendientes de análisis** y los completas cuando llega el papel: materia grasa, humedad, acidez y rendimiento neto. |
| 🗺️ **Lindes en el mapa** | Marca las esquinas sobre la ortofoto del PNOA (con capa de Catastro) o recorre la linde con el GPS. Calcula hectáreas y metros de linde, y guarda la silueta de la finca. |
| 📅 **Calendario de campaña** | Un mapa de calor de octubre a marzo donde cada día se colorea del verde a la aceituna negra según los kilos. |
| 📊 **Estadísticas** | Kilos por finca, kg/ha, kg/olivo, materia grasa media ponderada, aceite estimado, mejor día y comparativa con la campaña anterior a la misma altura («vas un 12 % por encima»). |
| 👨‍👩‍👦 **Explotaciones compartidas** | Padre e hijo anotan en la misma explotación y lo ven todo al instante. El tío tiene la suya y nunca se mezclan. |
| 📤 **Exportar** | CSV para Excel (una fila por vale) y copias de seguridad en JSON. |

## 📶 Sin cobertura, sin problema

El olivar no suele tener 4G. Olivar está construido para eso:

```mermaid
flowchart LR
    A[📱 Anotas un vale] --> B[(Copia local<br/>en el móvil)]
    B --> C{¿Hay señal?}
    C -- No --> D[🟡 Queda en la cola<br/>de pendientes]
    D -. al volver la señal .-> C
    C -- Sí --> E[(☁️ Supabase)]
    E -- tiempo real --> F[📱 El móvil de tu padre<br/>se actualiza solo]
```

- La app abre sin conexión gracias a un *service worker* que guarda todos los archivos.
- Cada cambio se aplica al instante en pantalla y entra en una cola. Al volver la señal se envía en lotes.
- Un punto en la cabecera indica el estado: 🟢 todo enviado, 🟡 cambios pendientes, ⚪ sin conexión.
- Las teselas del mapa que ya has visto también quedan guardadas.

## 🔐 Cómo se protegen los datos

Toda la seguridad vive en la base de datos con **Row Level Security** de Postgres. La app solo lleva la clave pública; aunque alguien la manipule, el servidor no le dará datos ajenos.

```mermaid
erDiagram
    USUARIO ||--o{ MIEMBRO : "pertenece a"
    EXPLOTACION ||--o{ MIEMBRO : "tiene"
    EXPLOTACION ||--o{ FINCA : "agrupa"
    EXPLOTACION ||--o{ RECOGIDA : "agrupa"
    MIEMBRO {
        uuid user_id
        uuid explotacion_id
        text rol "titular | colaborador"
    }
    RECOGIDA {
        text id
        date fecha
        jsonb datos "finca, vales, análisis…"
    }
```

| Rol | Ver y anotar | Borrar recogidas | Borrar fincas | Gestionar personas |
|---|:-:|:-:|:-:|:-:|
| **Titular** | ✅ | ✅ | ✅ | ✅ |
| **Colaborador** | ✅ | ✅ | ❌ | ❌ |
| **Ajeno** | ❌ | ❌ | ❌ | ❌ |

- El registro libre está desactivado: las cuentas las da de alta el administrador.
- Las funciones que deciden los permisos viven en un esquema `privado` no publicado en la API.
- Las vistas de consulta (`informes.*`) solo se ven desde el panel de Supabase.

## 🛠️ Tecnología

Sin frameworks, sin `npm install`, sin paso de *build*. Se sube la carpeta y funciona.

- **Frontend:** HTML, CSS y JavaScript a pelo, en un solo `app.js`.
- **Datos:** [Supabase](https://supabase.com) (Postgres + Auth + Realtime).
- **Mapa:** [Leaflet](https://leafletjs.com) con la ortofoto del [PNOA del IGN](https://pnoa.ign.es) y el WMS del Catastro.
- **Superficie:** área geodésica calculada en el propio navegador (error < 0,2 % frente a una referencia de 1 ha).
- **Alojamiento:** [Vercel](https://vercel.com), estático.
- **Tipografía:** Barlow y Barlow Semi Condensed, legibles a pleno sol y con números tabulares.

## 📁 Estructura

```
olivar/
├── index.html            # Estructura y estilos
├── app.js                # Toda la lógica de la app
├── config.js             # URL y clave pública de Supabase
├── sw.js                 # Service worker (modo sin conexión)
├── manifest.webmanifest  # Datos de la app instalable
├── vercel.json           # Cabeceras para Vercel
├── icons/                # Iconos de la app
├── lib/                  # Leaflet y supabase-js incluidos
└── supabase/
    └── schema.sql        # Tablas, reglas RLS y funciones
```

> **Nota:** la carpeta de librerías se llama `lib` y no `vendor` porque Vercel no publica las carpetas `vendor`.

## 🚀 Montar tu propia copia

1. Crea un proyecto en **Supabase** y ejecuta `supabase/schema.sql` en el *SQL Editor*.
2. En *Authentication*, desactiva **Allow new users to sign up** y crea las cuentas en *Users*.
3. Pon la **Project URL** y la **clave pública** (*anon* o *publishable*) en `config.js`.
4. Sube el repositorio a **Vercel** con el preset **Other**. No hay nada que compilar.
5. Entra, crea tu explotación y añade a tu familia por email desde la propia app.

La guía paso a paso, pensada para quien no programa, está en [`LEEME.md`](LEEME.md).

> ⚠️ Nunca pongas en `config.js` la clave `service_role` ni la `secret`.

## 📱 Instalar en el móvil

- **Android (Chrome):** menú **⋮** → **Instalar aplicación**.
- **iPhone (Safari):** **Compartir** → **Añadir a pantalla de inicio**.

## 🔄 Publicar una actualización

1. Cambia los archivos en GitHub.
2. Sube el número de versión en `sw.js` (`olivar-v2` → `olivar-v3`).
3. Vercel publica solo y los móviles muestran el aviso **«Hay una versión nueva»**.

## 🗺️ Hoja de ruta

- [x] Vales de báscula con análisis diferido
- [x] Medición de fincas en mapa y con GPS
- [x] Explotaciones compartidas con roles
- [x] Funcionamiento sin cobertura con cola de sincronización
- [x] Vistas de informes en Supabase
- [ ] Copias automáticas y aviso para que Supabase no se pause
- [ ] Leer el vale y el análisis con una foto
- [ ] Gastos por finca y coste por kilo
- [ ] Liquidaciones de la cooperativa
- [ ] Cuadrilla, horas y peonadas
- [ ] Cuaderno de tratamientos fitosanitarios
- [ ] Pluviómetro y aforo de cosecha
- [ ] Informe de campaña en PDF

## 🙏 Créditos

- Ortofotos: **PNOA** © Instituto Geográfico Nacional de España.
- Cartografía parcelaria: © **Dirección General del Catastro**.
- Mapa: **Leaflet** (BSD-2-Clause). Cliente de datos: **supabase-js** (MIT).

---

<div align="center">
<sub>Hecho en familia, entre olivos. 🫒</sub>
</div>
