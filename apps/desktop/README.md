# Aplicación de escritorio (Windows x64)

Desde la raíz del monorepo, `pnpm build:exe` compila el servidor y la web, prepara el runtime autocontenido y crea el instalador NSIS en `apps/desktop/release/`. **El build no instala ni modifica la base de datos.** En el asistente NSIS se podrá elegir la carpeta de instalación; en esta preparación solo se genera el instalador.

## Configuración antes del primer inicio

PostgreSQL no se incluye en el instalador. Debe estar iniciado y la base `lared_pos` debe tener las migraciones y datos iniciales del proyecto aplicados. En Windows, revisa el servicio PostgreSQL desde Servicios. Configura el archivo `%APPDATA%\@lared\desktop\.env` (normalmente bajo `C:\Users\<usuario>\AppData\Roaming`) con estos valores; reemplaza el marcador de contraseña y genera un `JWT_SECRET` aleatorio propio de al menos 32 caracteres:

```dotenv
DATABASE_URL="postgresql://postgres:TU_CONTRASEÑA@localhost:5432/lared_pos?schema=public"
JWT_SECRET="REEMPLAZAR_POR_UN_SECRETO_ALEATORIO_DE_32_CARACTERES_O_MAS"
PORT="3001"
```

Mantén este archivo fuera del instalador y no compartas su contenido. `DATABASE_URL` usa `localhost:5432` porque `5432` es el puerto del **servidor PostgreSQL**; `PORT=3001` es el puerto HTTP del **POS/KDS**. Si PostgreSQL usa otro puerto, cambia únicamente el `5432` de `DATABASE_URL`. Si el puerto 3001 está ocupado, cambia `PORT` a uno libre (por ejemplo `3010`); el POS de escritorio y el KDS usarán automáticamente ese puerto. `PORT` debe ser un entero entre 1 y 65535.

El proyecto también usa el `.env` de la raíz para comandos Prisma durante el desarrollo; ese archivo no se empaqueta. `.env.example` es solo una plantilla: no pegues contraseñas reales en ella.

## POS y KDS en la red local

El servidor HTTP escucha en las interfaces de red para permitir el KDS móvil. En la misma Wi-Fi, abre `http://<IP-LAN-de-esta-PC>:<PORT>/cocina` o usa **POS y pedidos → Conectar Cocina (QR)**. Con el puerto predeterminado, permite TCP entrante `3001` en el Firewall de Windows únicamente para redes privadas; si configuraste otro `PORT`, autoriza ese puerto. No expongas el POS a Internet. PostgreSQL debe seguir accesible solo localmente (`localhost:5432`) salvo que deliberadamente se configure otra topología.
El puerto del `.exe` se configura mediante `PORT` en `%APPDATA%\@lared\desktop\.env`. Por defecto usa `3001`; si el puerto está ocupado, cambia el valor (por ejemplo, `PORT=3010`) y reinicia el POS. La ventana local y la URL del KDS usarán ese puerto. Si se usa otro puerto, permite TCP entrante a ese puerto en el Firewall de Windows para la red privada.

El KDS se puede conectar desde un celular en la misma Wi-Fi/LAN mediante **POS y pedidos → Conectar Cocina (QR)** o abriendo `http://<IP-LAN-de-la-PC>:<PORT>/cocina` (por defecto `http://<IP-LAN-de-la-PC>:3001/cocina`). No expongas el puerto a Internet.

Para crear respaldos, el usuario con permiso debe entrar a **Caja y reportes → Backups → Respaldar ahora**. Se necesita `pg_dump` en `PATH` o configurar `PG_DUMP_PATH`; la carpeta se define desde Configuración en `rutaBackupDrive` (confirma la ruta activa en la instalación). Los archivos son `.sql.gz`; al usar Google Drive, la carpeta debe sincronizarse con Google Drive for Desktop. La aplicación no inicia sesión ni transmite respaldos a Google Drive por una API.

Para restaurar: detén la aplicación, conserva una copia de la base actual, extrae el `.sql.gz` con 7-Zip y ejecuta `psql -v ON_ERROR_STOP=1 -d lared_pos -f <archivo.sql>` contra la base de destino verificada. Esto modifica la base destino; nunca restaures sin comprobar que elegiste la base correcta.

Comandos útiles: `pnpm dev` para desarrollo; `pnpm prisma:validate`, `pnpm typecheck` y `pnpm test` para validación; `pnpm build:exe` para crear el instalador. El proceso de build no aplica migraciones ni ejecuta el seed.

