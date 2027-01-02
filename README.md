# POS La Red

Sistema POS local-first para Restaurant - Marisquería **LA RED**, Huancayo. Están implementadas las **Fases 1, 2 y 3**: núcleo administrativo, POS táctil, KDS en tiempo real, ventas y Caja, inventario, reportes, respaldos y aplicación de escritorio Windows.

Repositorio: [KhaledAle/pos-la-red](https://github.com/KhaledAle/pos-la-red)

## Alcance implementado

- Monorepo pnpm con `apps/server`, `apps/web-pos`, `apps/desktop` y `packages/shared`.
- API Fastify + TypeScript + Zod + JWT + Prisma/PostgreSQL.
- Login con contraseña, cambio rápido de operador por PIN táctil y autorización de supervisor.
- RBAC con cinco roles; `ADMIN`, `MOZO_CAJERO` y `COCINA` habilitados.
- Seed idempotente para organización, sede, pisos, mesas, roles/permisos, usuarios, modificadores, notas rápidas y catálogo CSV.
- Editor táctil del plano con arrastre, ajuste de tamaño/forma/capacidad, control de colisiones y guardado transaccional.
- Catálogo híbrido, control diario de disponibilidad, productos estacionales, combos, categorías protegidas e importador CSV con previsualización.
- Tema día/noche persistido localmente, paleta La Red y logo incluido en la app web. No se descargan fuentes, scripts ni iconos desde CDNs.
- Órdenes de mesa, para llevar y delivery; rondas incrementales, venta libre auditada, cambios/unión de mesas e impresión de comandas.
- KDS mobile-first con estados FIFO, resumen de platos, alertas en tiempo real, disponibilidad de productos y acceso local mediante QR.
- Cambios/anulaciones de ítems con motivo; se solicita PIN de supervisor cuando la preparación ya comenzó.
- Precuenta e impresión de comprobantes internos, cobro con varios medios, pagos parciales, división de cuenta y descuentos/cortesías auditados.
- Apertura y cierre de Caja, movimientos de caja chica, cortes X/Z, anulación de ventas con reversión de inventario y stock unitario de bebidas.
- Administración de proveedores, reportes filtrables y exportación CSV.
- Respaldos PostgreSQL comprimidos y con rotación. Para Google Drive, la carpeta de destino debe estar sincronizada localmente por Google Drive for Desktop; el sistema no se autentica ni sube archivos a Drive mediante una API.
- Aplicación Electron para Windows x64, con Fastify/Socket.IO local y la web compilada servida en el puerto `3001`.

## Requisitos

- Node.js 20+ (probado en Node 24).
- pnpm 12.30.1 (versión fijada en `package.json`).
- PostgreSQL local 15+ disponible en `localhost:5432`.
- `pg_dump` en el `PATH` o definido mediante `PG_DUMP_PATH` para crear respaldos.
- Windows x64 para generar o instalar el ejecutable Electron.

## Preparar el entorno en Windows

1. Instala las dependencias desde la raíz:

   ```powershell
   pnpm install
   ```

2. Crea la configuración local (este archivo está excluido de Git) y edítala:

   ```powershell
   Copy-Item .env.example .env
   ```

   Configura `DATABASE_URL` con la base `lared_pos` y la contraseña de tu PostgreSQL local; codifica caracteres reservados de la contraseña como URL encoding. Configura también `JWT_SECRET` con un valor aleatorio de al menos 32 caracteres. No compartas ni subas `.env`.

3. Si la base todavía no existe, créala desde pgAdmin o con `psql`:

   ```sql
   CREATE DATABASE lared_pos;
   ```

4. Valida el modelo, crea la migración y carga los datos iniciales:

   ```powershell
   pnpm prisma:validate
   pnpm prisma:migrate
   pnpm prisma:seed
   ```

   El seed espera el archivo `prisma/data/Productos_Marisqueria_La_Red_Seed_v2.csv` y comprueba que contenga 78 productos válidos en 16 categorías.

5. Inicia el servidor y la interfaz web:

   ```powershell
   pnpm dev
   ```

   - POS web: <http://localhost:5173>
   - API (desarrollo): <http://localhost:3002/api/health>

   En desarrollo, Vite en `5173` reenvía `/api` y `/socket.io` al backend en `3002`; el `.exe` usa `3001` para evitar conflictos si se ejecutan juntos. Para usar Cocina en un teléfono durante desarrollo, conecta ambos dispositivos a la misma Wi-Fi y abre en Caja **Conectar Cocina (QR)**. El QR lleva a `http://<IP-LAN>:5173/cocina`; permite el acceso al puerto `5173` en el firewall de Windows si se solicita.

## Caja y aplicación Windows

Las operaciones de Caja requieren un turno abierto. Antes de cobrar, abrir/cerrar turnos o usar reportes, migra la base y actualiza los permisos con los comandos anteriores. Para generar el instalador NSIS x64:

```powershell
pnpm build:exe
```

El instalador queda en `apps/desktop/release/`. Electron sirve POS y KDS por el puerto `3001` de forma predeterminada; para cambiarlo, edita `PORT` en `%APPDATA%\@lared\desktop\.env` (por ejemplo, `PORT=3010`) y reinicia la aplicación. Si usas otro puerto, permite TCP entrante por ese puerto en el Firewall de Windows para la red privada. PostgreSQL no se incluye en el instalador y debe estar iniciado en la PC. Crea `%APPDATA%\@lared\desktop\.env` con `DATABASE_URL` y `JWT_SECRET` antes del primer inicio. No copies credenciales reales al repositorio ni al instalador.

### Conectar Cocina desde un celular

1. Inicia el `.exe` en la PC donde corre PostgreSQL y el servidor POS.
2. Conecta el celular a la misma red Wi-Fi/LAN de la PC.
3. En **POS y pedidos**, pulsa **Conectar Cocina (QR)** y escanea el código. También puedes abrir `http://<IP-LAN-de-la-PC>:3001/cocina` en el celular.
4. Si no conecta, permite conexiones TCP entrantes al puerto `3001` en el Firewall de Windows y comprueba que la red esté configurada como privada. No publiques ese puerto directamente en Internet.

### Acceder y restaurar respaldos

En **Caja y reportes → Backups**, un usuario con permiso de respaldos puede pulsar **Respaldar ahora** y consultar los archivos recientes. La ruta se configura en **Configuración** (`rutaBackupDrive`); el valor inicial es `C:\Backups_LaRed_Drive`, pero confirma la ruta configurada en esta instalación. El proceso usa `pg_dump` (en `PATH` o `PG_DUMP_PATH`) y crea archivos `.sql.gz`; una carpeta de Google Drive debe estar sincronizada localmente por Google Drive for Desktop.

Para restaurar en Windows: detén POS La Red, conserva primero una copia de la base actual, extrae el `.sql.gz` con 7-Zip y ejecuta `psql` apuntando a la base correcta con `-v ON_ERROR_STOP=1 -d lared_pos -f <archivo.sql>`. La restauración reemplaza datos de la base destino; verifica cuidadosamente la base antes de ejecutarla. No compartas el `.env` ni incluyas sus credenciales en comandos, capturas o tickets.

Consulta [la guía de escritorio](apps/desktop/README.md) y [la especificación de Fase 3](docs/05_SPEC_FASE3_CAJA_BUILD.md).

## Cuentas iniciales de prueba

| Usuario | Contraseña inicial | PIN |
| --- | --- | --- |
| `admin` | `admin123` | `1234` |
| `caja1` | `caja123` | `2222` |
| `cocina1` | `cocina123` | `3333` |

Las cuentas corresponden a `ADMIN`, `MOZO_CAJERO` y `COCINA`, respectivamente; los otros dos roles no tienen usuario seed habilitado. Son credenciales **solo para desarrollo/pruebas locales**. El seed guarda hashes bcrypt y no reemplaza contraseñas ni restablece la disponibilidad diaria que un operador haya cambiado. Cámbialas antes de usar el sistema con datos reales. La contraseña de PostgreSQL se configura localmente en `.env`; no se documenta ni se almacena en el repositorio.

## Comandos de validación

```powershell
pnpm prisma:validate
pnpm typecheck
pnpm test
pnpm build
pnpm build:exe
```

Los tests verifican la integridad del CSV maestro (78 productos, 9 estacionales y 8 de stock unitario), la validación de rondas KDS y cuándo se requiere PIN de supervisor. Para probar persistencia y el flujo de Caja/Cocina, la base local debe estar configurada, migrada y sembrada.

## Organización del repositorio

```text
apps/
  server/       API Fastify, autenticación, RBAC, órdenes, red local y KDS
  web-pos/      POS y KDS React/Vite para pantalla táctil/móvil
  desktop/      Contenedor Electron y scripts del instalador Windows
packages/
  shared/       Permisos y tipos compartidos
prisma/
  data/         CSV maestro de 78 productos
  schema.prisma Modelo PostgreSQL/Prisma
  seed.ts       Seed inicial idempotente
docs/           Arquitectura, esquema, entorno y especificaciones de Fases 1, 2 y 3
```

## Seguridad y operación

- Cambia las credenciales iniciales antes de operar con información real.
- Mantén `.env` fuera de Git; `DATABASE_URL` y `JWT_SECRET` son configuración local.
- Las respuestas de autenticación y usuarios nunca incluyen los hashes de contraseña ni PIN.
- La eliminación de categorías en uso se bloquea, y el guardado del mapa rechaza colisiones y elementos fuera del piso.
- Los permisos se reevalúan en cada solicitud autenticada; los cambios de roles tienen efecto al instante.
- Socket.IO conecta Caja y Cocina dentro de la LAN; no se necesita internet para el flujo local.
- Los cobros y cierres se procesan transaccionalmente; los movimientos sensibles de Caja y los descuentos quedan auditados.
