# Aplicación de escritorio (Fase 3)

El instalador Windows x64 se genera desde la raíz con `pnpm build:exe`. El resultado queda en `apps/desktop/release/`. La aplicación abre el POS desde `http://localhost:3001`, inicia Fastify/Socket.IO local y sirve la web compilada de `apps/web-pos/dist`. En el primer inicio de cada versión, copia el runtime del servidor al directorio de datos de la aplicación.

Antes del primer inicio, PostgreSQL debe estar instalado, la base `lared_pos` debe existir y las migraciones/seed deben haberse aplicado desde el proyecto. Crea `%APPDATA%\@lared\desktop\.env` con las variables `DATABASE_URL` y `JWT_SECRET` de `.env.example`, reemplazando los valores de ejemplo. No guardes ese archivo en el instalador ni lo compartas. El servicio PostgreSQL debe estar encendido para iniciar la aplicación.

El KDS se puede conectar desde la misma LAN por `http://<IP-de-la-PC>:3001/cocina` o mediante el QR de Caja. Para crear respaldos se requiere tener `pg_dump` disponible en `PATH` o configurar `PG_DUMP_PATH`; apunta `rutaBackupDrive` a una carpeta local con espacio suficiente. Si se usa Google Drive, sincroniza esa carpeta con Google Drive for Desktop. El proyecto no inicia sesión en Google Drive ni transmite respaldos a un servicio externo por su cuenta.

Comandos de desarrollo: `pnpm dev`. El instalador no incluye PostgreSQL; el motor y la base de datos se administran localmente. Ejecuta `pnpm prisma:validate`, `pnpm typecheck`, `pnpm test` y `pnpm build:exe` para validar el proyecto y crear el instalador.
