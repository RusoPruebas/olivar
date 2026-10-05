# Olivar · Guía para publicar la app

> ✅ **Ya hecho por Claude en tu proyecto «Olivar» de Supabase:** tablas, reglas de seguridad y tiempo real creados y probados, y `config.js` ya rellenado con la dirección y la clave pública. **Puedes saltarte los pasos 1, 2 y 4 y empezar por el paso 3.**

Esta carpeta contiene la app completa. Para que funcione hay que hacer dos cosas, una sola vez:

1. Crear la **base de datos en Supabase** (donde se guardan fincas, recogidas y cuentas).
2. Subir la app a **Vercel** (que la pone en internet con su propia dirección).

Calcula una hora con calma. No hace falta saber programar.

## Qué hay en la carpeta

| Archivo | Para qué sirve |
|---|---|
| `index.html`, `app.js` | La app |
| `config.js` | **Aquí pegas los datos de tu Supabase** (paso 4) |
| `supabase/schema.sql` | Crea las tablas y las reglas de seguridad (paso 2) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Lo que la convierte en app instalable y que funcione sin cobertura |
| `vendor/` | Librerías del mapa y de Supabase, incluidas para que todo funcione sin conexión |
| `vercel.json` | Ajustes para Vercel |

## Paso 1 · Crear el proyecto en Supabase

1. Entra en **supabase.com** y crea una cuenta (puedes usar la de GitHub o Google).
2. Pulsa **New project**.
3. Ponle de nombre `olivar`, escribe una contraseña para la base de datos (guárdala, aunque la app no la usa) y elige una región de Europa, por ejemplo *Frankfurt* o *Ireland*.
4. Espera un par de minutos a que se cree.

## Paso 2 · Crear las tablas

1. En el menú de la izquierda, entra en **SQL Editor**.
2. Pulsa **New query**.
3. Abre el archivo `supabase/schema.sql` con el Bloc de notas, copia todo su contenido y pégalo.
4. Pulsa **Run**. Debe aparecer *Success*.

Esto crea las explotaciones, los miembros, las fincas y las recogidas, y las reglas para que cada persona solo vea las explotaciones a las que pertenece.

## Paso 3 · Cerrar el registro libre

Así solo entra quien tú des de alta.

1. Ve a **Authentication** y busca los ajustes de acceso (según la versión del panel se llama *Sign In / Providers* o *Settings*).
2. Desactiva **Allow new users to sign up** y guarda.

## Paso 4 · Conectar la app con Supabase

1. Ve a **Project Settings** (la rueda dentada) y entra en **API** o **API Keys**.
2. Copia la **Project URL** (algo como `https://abcdefgh.supabase.co`).
3. Copia la **clave pública**: se llama *anon public* o *publishable*.
4. Abre `config.js` con el Bloc de notas y pega los dos valores entre las comillas:

```js
window.OLIVAR_CONFIG = {
  supabaseUrl: "https://abcdefgh.supabase.co",
  supabaseKey: "eyJhbGciOi...  (o sb_publishable_...)"
};
```

> ⚠️ Nunca pongas aquí la clave **service_role** ni la **secret**. Esas dan acceso total a la base de datos. La clave pública sí puede estar en la web: la seguridad la ponen las reglas del paso 2.

## Paso 5 · Crear las cuentas de las personas

Por cada persona (tú, tu padre, tu tío…):

1. Ve a **Authentication → Users** y pulsa **Add user → Create new user**.
2. Escribe su email y una contraseña.
3. Marca **Auto Confirm User** y pulsa **Create user**.

## Paso 6 · Subir la carpeta a GitHub

Vercel coge la app de GitHub y, cada vez que cambies algo ahí, la vuelve a publicar sola.

1. Crea una cuenta en **github.com**.
2. Pulsa **New repository**, llámalo `olivar`, márcalo como **Private** y créalo.
3. En la página del repositorio, pulsa **uploading an existing file**.
4. Arrastra **el contenido** de la carpeta `olivar` (los archivos y las carpetas `icons`, `vendor` y `supabase`, no la carpeta entera) y pulsa **Commit changes**.

## Paso 7 · Publicar en Vercel

1. Entra en **vercel.com** y regístrate con tu cuenta de GitHub.
2. Pulsa **Add New… → Project** e importa el repositorio `olivar`.
3. En *Framework Preset* elige **Other**. No hace falta tocar nada más.
4. Pulsa **Deploy**.

En un minuto tendrás una dirección del tipo `olivar-xxxx.vercel.app`. Puedes cambiar el nombre en **Settings → Domains**, por ejemplo a `olivar-garcia.vercel.app`.

## Paso 8 · Primer uso

1. Abre la dirección y entra con tu email y contraseña.
2. La app te pedirá **crear tu explotación**: ponle un nombre (por ejemplo, *Familia García*). Serás el **titular**.
3. Toca el **nombre de la explotación** en la parte de arriba. En *Añadir una persona*, escribe el email de tu padre y elige su rol:
   - **Titular**: puede añadir y quitar personas y borrar fincas.
   - **Colaborador**: anota y corrige recogidas, análisis y fincas.
4. **Tu tío**: créale su cuenta (paso 5) y que entre él. Como no pertenece a ninguna explotación, la app le ofrecerá crear la suya. Sus datos y los vuestros nunca se mezclan.

Una misma persona puede estar en varias explotaciones y cambiar entre ellas desde ese mismo menú.

## Paso 9 · Pasar los datos de la versión anterior

1. En la versión de Claude, ve a **Datos → Descargar copia de seguridad**.
2. En la nueva, entra en tu explotación y ve a **Datos → Restaurar copia de seguridad**.
3. Elige el archivo `.json`. Se suben todas las fincas (con sus lindes) y las recogidas.

## Paso 10 · Instalar en el móvil

- **Android (Chrome):** abre la dirección, toca el menú **⋮** y elige **Instalar aplicación** o **Añadir a pantalla de inicio**.
- **iPhone (Safari):** abre la dirección, toca **Compartir** y elige **Añadir a pantalla de inicio**.

Quedará con su icono, como una app normal.

## Cómo funciona sin cobertura

- Junto al selector de campaña hay un **punto de estado**:
  - **Verde:** todo está guardado en el servidor.
  - **Dorado con número:** hay cambios esperando a enviarse.
  - **Gris:** no hay conexión.
- Sin cobertura puedes anotar con normalidad. Se guarda en el móvil y se envía solo cuando vuelve la señal.
- Si dos personas modifican **la misma** recogida sin conexión, se queda con el último cambio que llegue al servidor.
- El mapa necesita cobertura para cargar la foto aérea, pero recuerda las zonas que ya has visto. El GPS funciona sin cobertura.

## Actualizar la app más adelante

1. Sustituye los archivos que cambien en GitHub (**Add file → Upload files**).
2. Abre `sw.js` y sube el número de versión: `olivar-v1` → `olivar-v2`.
3. Vercel publica solo. En los móviles aparecerá el aviso **Hay una versión nueva. Toca para actualizar**.

## Cosas importantes

- **Pausa del plan gratuito de Supabase.** Si nadie usa la app durante 7 días (por ejemplo, en verano), Supabase la pausa. Los datos no se pierden: entra en supabase.com y pulsa **Restore project**. Si no quieres preocuparte de esto, el plan Pro no se pausa.
- **Copias de seguridad.** El plan gratuito no hace copias automáticas. Descarga de vez en cuando una copia desde **Datos → Descargar copia de seguridad**, sobre todo al acabar la campaña.
- **Vercel gratuito (Hobby)** es para uso personal y no comercial. Para la familia no hay problema. Si algún día cobras a otros agricultores, necesitarás el plan Pro.
- **Si alguien olvida la contraseña**, ve a **SQL Editor** y ejecuta lo siguiente, cambiando el email y la contraseña nueva:

```sql
update auth.users
set encrypted_password = extensions.crypt('NuevaContraseña123', extensions.gen_salt('bf'))
where email = 'padre@ejemplo.com';
```

- **Para borrar una cuenta**, ve a **Authentication → Users**, abre el menú del usuario y elige **Delete user**. Se le quita también de sus explotaciones.
