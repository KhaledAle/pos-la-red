# POS La Red

Sistema POS local-first para Restaurant - Marisquería **LA RED**, Huancayo. El alcance actual entrega la **Fase 1: núcleo administrativo, autenticación/RBAC, salón, carta híbrida e importación CSV**.

Repositorio: [KhaledAle/pos-la-red](https://github.com/KhaledAle/pos-la-red)

## Alcance implementado

- Monorepo pnpm con `apps/server`, `apps/web-pos`, `apps/desktop` (la aplicación de escritorio/`.exe` se incorpora en Fase 3) y `packages/shared`.
- API Fastify + TypeScript + Zod + JWT + Prisma/PostgreSQL.
- Login con contraseña, cambio rápido de operador por PIN táctil y autorización de supervisor.
- RBAC con cinco roles; `ADMIN`, `MOZO_CAJERO` y `COCINA` habilitados en Fase 1.
- Seed idempotente para organización, sede, pisos, mesas, roles/permisos, usuarios, modificadores, notas rápidas y catálogo CSV.
- Editor táctil del plano con arrastre, ajuste de tamaño/forma/capacidad, control de colisiones y guardado transaccional.
- Catálogo híbrido, control diario de disponibilidad, productos estacionales, combos, categorías protegidas e importador CSV con previsualización.
- Tema día/noche persistido localmente, paleta La Red y logo incluido en la app web. No se descargan fuentes, scripts ni iconos desde CDNs.

La toma de pedidos, envío de rondas/KDS en tiempo real, cobro, cierre de caja y el instalador Electron quedan fuera de esta fase.

## Requisitos

- Node.js 20+ (probado en Node 24).
- pnpm 9+.
- PostgreSQL local 15+ disponible en `localhost:5432`.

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
   - API: <http://localhost:3001/api/health>

   La API escucha en `0.0.0.0:3001`; PostgreSQL y el backend permanecen en la red local. En desarrollo, Vite reenvía `/api` al servidor.

## Cuentas iniciales de prueba

| Usuario | Contraseña inicial | PIN |
| --- | --- | --- |
| `admin` | `admin123` | `1234` |
| `caja1` | `caja123` | `2222` |
| `cocina1` | `cocina123` | `3333` |

Son credenciales **solo para desarrollo/pruebas locales**. El seed guarda hashes bcrypt, y no reemplaza contraseñas ya existentes al volver a ejecutarse. Cámbialas antes de usar el sistema con datos reales. La contraseña de PostgreSQL se configura localmente en `.env`; no se documenta ni se almacena en el repositorio.

## Comandos de validación

```powershell
pnpm prisma:validate
pnpm typecheck
pnpm test
pnpm build
```

Los tests verifican la integridad del CSV maestro (78 productos, 9 estacionales y 8 de stock unitario) y el rechazo de SKUs duplicados. Para una prueba completa de persistencia, la base local debe estar configurada y migrada.

## Organización del repositorio

```text
apps/
  server/       API Fastify, autenticación, RBAC y módulos Fase 1
  web-pos/      POS administrativo React/Vite para pantalla táctil
  desktop/      Reserva para el contenedor Electron de Fase 3
packages/
  shared/       Permisos y tipos compartidos
prisma/
  data/         CSV maestro de 78 productos
  schema.prisma Modelo PostgreSQL/Prisma
  seed.ts       Seed inicial idempotente
docs/           Arquitectura, esquema, entorno y especificación de Fase 1
```

## Seguridad y operación

- Cambia las credenciales iniciales antes de operar con información real.
- Mantén `.env` fuera de Git; `DATABASE_URL` y `JWT_SECRET` son configuración local.
- Las respuestas de autenticación y usuarios nunca incluyen los hashes de contraseña ni PIN.
- La eliminación de categorías en uso se bloquea, y el guardado del mapa rechaza colisiones y elementos fuera del piso.
- Los permisos se reevalúan en cada solicitud autenticada; los cambios de roles tienen efecto al instante.
