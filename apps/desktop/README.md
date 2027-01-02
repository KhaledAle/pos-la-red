# Aplicación de escritorio (Fase 3)

El instalador Windows x64 se genera desde la raíz con `pnpm build:exe`. El resultado queda en `apps/desktop/release/`. La aplicación abre el POS desde `http://localhost:3001`, inicia Fastify/Socket.IO local y sirve la web compilada de `apps/web-pos/dist`. En el primer inicio de cada versión, copia el runtime del servidor al directorio de datos de la aplicación.

Antes del primer inicio, PostgreSQL debe estar instalado, la base `lared_pos` debe existir y las migraciones/seed deben haberse aplicado desde el proyecto. Crea `%APPDATA%\@lared\desktop\.env` con las variables `DATABASE_URL` y `JWT_SECRET` de `.env.example`, reemplazando los valores de ejemplo. No guardes ese archivo en el instalador ni lo compartas. El servicio PostgreSQL debe estar encendido para iniciar la aplicación.

El puerto del `.exe` se configura mediante `PORT` en `%APPDATA%\@lared\desktop\.env`. Por defecto usa `3001`; si el puerto está ocupado, cambia el valor (por ejemplo, `PORT=3010`) y reinicia el POS. La ventana local y la URL del KDS usarán ese puerto. Si se usa otro puerto, permite TCP entrante a ese puerto en el Firewall de Windows para la red privada.

El KDS se puede conectar desde un celular en la misma Wi-Fi/LAN mediante **POS y pedidos → Conectar Cocina (QR)** o abriendo `http://<IP-LAN-de-la-PC>:<PORT>/cocina` (por defecto `http://<IP-LAN-de-la-PC>:3001/cocina`). No expongas el puerto a Internet.

Para crear respaldos, el usuario con permiso debe entrar a **Caja y reportes → Backups → Respaldar ahora**. Se necesita `pg_dump` en `PATH` o configurar `PG_DUMP_PATH`; la carpeta se define desde Configuración en `rutaBackupDrive` (confirma la ruta activa en la instalación). Los archivos son `.sql.gz`; al usar Google Drive, la carpeta debe sincronizarse con Google Drive for Desktop. La aplicación no inicia sesión ni transmite respaldos a Google Drive por una API.

Para restaurar: detén la aplicación, conserva una copia de la base actual, extrae el `.sql.gz` con 7-Zip y ejecuta `psql -v ON_ERROR_STOP=1 -d lared_pos -f <archivo.sql>` contra la base de destino verificada. Esto modifica la base destino; nunca restaures sin comprobar que elegiste la base correcta.

Comandos de desarrollo: `pnpm dev`. El instalador no incluye PostgreSQL; el motor y la base de datos se administran localmente. Ejecuta `pnpm prisma:validate`, `pnpm typecheck`, `pnpm test` y `pnpm build:exe` para validar el proyecto y crear el instalador.
