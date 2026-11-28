# Nova Limpieza

Tienda estática para GitHub Pages con catálogo público en `data/productos.json`. El administrador escribe en ese archivo y en `assets/productos/` a través del Cloudflare Worker de `worker/`; el token de GitHub y la contraseña viven sólo como secretos del Worker.

## Estado de migración de datos

La configuración anterior contiene seis productos de muestra. Esos seis registros se copiaron a `data/productos.json` tal como estaban, con sus imágenes remotas originales. No se pudo leer la tabla ni descargar sus fotos: el endpoint respondió `Invalid API key` para la clave pública guardada en el proyecto. Por eso el JSON identifica esos registros como datos de muestra y no como una exportación confirmada del catálogo de producción. Antes de publicar, compará ese archivo con los datos actuales del servicio anterior y agregá cualquier producto/foto faltante. No se borró ningún dato externo.

## Conectar Cloudflare Worker

1. En `worker/wrangler.toml`, reemplazá `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` y `PUBLIC_ORIGIN`. El origen es sólo protocolo y host, por ejemplo `https://miusuario.github.io` (sin `/mi-repo`). Si Pages usa un dominio propio, colocá ese origen.
2. En `worker-config.js`, colocá la URL pública del Worker, por ejemplo `https://nova-limpieza-api.mi-cuenta.workers.dev`.
3. Creá un fine-grained personal access token de GitHub limitado a este repositorio y concedé permiso de repositorio **Contents: Read and write**. No le concedas permisos de cuenta ni Actions/Workflows. En una terminal, desde `worker/`, cargalo como secreto: `npx wrangler secret put GITHUB_TOKEN`.
4. Cargá una contraseña de administrador aleatoria de al menos 16 caracteres y una clave de firma distinta: `npx wrangler secret put ADMIN_PASSWORD` y `npx wrangler secret put SESSION_SECRET`. Guardá ambos valores en un gestor de contraseñas. El segundo puede generarse con `[Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))` en PowerShell. Los comandos piden el valor de forma interactiva; no lo pongas en archivos del repositorio.
5. Instalá/iniciá Wrangler según te indique `npx wrangler` y desplegá el Worker desde `worker/` con `npx wrangler deploy`.
6. Completá la migración confirmada del JSON, verificá las imágenes y publicá los cambios del sitio en la rama/carpeta que usa GitHub Pages.

La configuración de Wrangler tiene marcadores `TU_...` a propósito: el checkout local no incluye remoto Git y no permite determinar con seguridad el dueño ni el nombre del repositorio. El Worker no debe desplegarse hasta reemplazarlos. Cloudflare exige que los secretos se carguen aparte; los valores no se guardan en `wrangler.toml`.

## Seguridad del acceso

- Abrí `admin.html` en el mismo dominio de GitHub Pages y usá la contraseña configurada en `ADMIN_PASSWORD`. El Worker entrega una sesión firmada de ocho horas; el navegador la guarda en `sessionStorage` y la envía como bearer token. Cerrar sesión la elimina.
- El Worker valida el origen, la sesión, los campos del producto y las imágenes. La tienda puede leer el JSON sin iniciar sesión; sólo una sesión válida puede escribir.
- El Worker limita los intentos de inicio de sesión a cinco por minuto por IP mediante el rate limiting integrado de Cloudflare. El límite es aproximado y se aplica por ubicación de Cloudflare.
- El token `GITHUB_TOKEN` sólo se usa en Cloudflare. Si se revoca, creá otro fine-grained token con el mismo alcance y actualizá el secreto.

## Catálogo y fotos

Desde el Admin se pueden agregar, editar, activar/desactivar y quitar productos. Al editar, la foto es opcional; una nueva se redimensiona en el teléfono/computadora a JPEG de máximo 1000 px y se optimiza antes de enviarla. El Worker le asigna un nombre aleatorio, guarda la imagen en `assets/productos/` y actualiza el JSON en GitHub. Al reemplazar o quitar, elimina la imagen administrada si puede.

El catálogo respeta los campos existentes (`id`, `name`, `image`, `imagePath`, `price`, `description`, `category`) y agrega `available`. Las categorías existentes son `hogar`, `superficies` y `accesorios`. Los visitantes consultan el Worker y el JSON estático como respaldo; actualizan cada minuto y el catálogo servido por el Worker se cachea durante 30 segundos.

## Rutas importantes

- `index.html`: tienda, carrito y filtros.
- `admin.html`: panel de administración.
- `catalog.js`, `script.js`, `admin.js`: carga pública y operaciones del panel.
- `data/productos.json`: catálogo que se sirve con GitHub Pages.
- `worker/src/index.js`, `worker/wrangler.toml`: API segura y configuración de Cloudflare.
- `worker-config.js`: URL pública del Worker.

No hay `package.json` ni lockfile para el sitio: es HTML, CSS y JavaScript nativo. Los archivos de conexión y configuración del servicio anterior fueron retirados; ya no se carga su SDK/CDN.
