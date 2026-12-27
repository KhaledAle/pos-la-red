# Arquitectura del Sistema — POS Marisquería "LA RED"

## 1. Visión General (Local-First / LAN-First)

El sistema corre localmente en la laptop/PC con pantalla táctil ubicada en Caja. Al abrir la aplicación de escritorio (`.exe` de Electron), esta levanta automáticamente un servidor local **Fastify + Socket.IO** en el puerto `3001` conectado a **PostgreSQL** (`localhost:5432`).

```text
+-------------------------------------------------------------------+
|                 PC / LAPTOP TÁCTIL DE CAJA (Windows)              |
|                                                                   |
|  +-----------------------------+   +---------------------------+  |
|  |  Electron Desktop (.exe)    |   |  PostgreSQL 16/17 Local   |  |
|  |  - Ventana Principal POS    |   |  (Servicio Windows :5432) |  |
|  |  - Servidor Fastify (:3001) |<->|  - BD: lared_pos          |  |
|  |  - Socket.IO (WebSockets)   |   |  - Prisma ORM             |  |
|  +--------------+--------------+   +-------------+-------------+  |
|                 |                                | pg_dump        |
|                 | Red Wi-Fi Interna (LAN)        v                |
|                 | (Funciona SIN internet)  [Carpeta Drive Local]  |
+-----------------|--------------------------------|----------------+
                  |                                | (Sincroniza
                  v                                |  con internet)
+-----------------------------------+              v
|  CELULAR COCINA (Redmi Note 14+)  |   [Google Drive: La Red]
|  Chrome PWA: http://IP:3001/cocina|
|  - Tarjetas KDS en tiempo real    |
|  - Timbre automático + Wake Lock  |
+-----------------------------------+
```

## 2. Estructura del Monorepo (`pnpm workspaces`)

```text
pos-la-red/
├── .github/
│   └── copilot-instructions.md
├── docs/
│   ├── 00_SETUP_ENTORNO.md
│   ├── 01_ARCHITECTURE.md
│   ├── 02_SCHEMA_PRISMA.md
│   └── 03_SPEC_FASE1_CORE.md
├── prisma/
│   ├── schema.prisma
│   ├── seed.ts
│   └── data/
│       └── Productos_Marisqueria_La_Red_Seed_v2.csv
├── packages/
│   └── shared/                 # Tipos TypeScript compartidos, schemas Zod, constantes de roles/permisos
│       ├── package.json
│       └── src/
│           ├── index.ts
│           ├── permissions.ts
│           └── schemas/
├── apps/
│   ├── server/                 # Backend Fastify + Prisma + Socket.IO + Servicio de Backups
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── app.ts
│   │       ├── config/
│   │       ├── plugins/        # auth (JWT), rbac, prisma, socket
│   │       └── modules/
│   │           ├── auth/
│   │           ├── organization/
│   │           ├── floors/     # sedes, pisos, mesas, elementos_mapa
│   │           ├── catalog/    # categorias, productos, modificadores, chips, csv-import
│   │           └── users/
│   ├── web-pos/                # Frontend React + Vite + Tailwind (Caja Táctil + KDS Móvil)
│   │   ├── package.json
│   │   ├── public/
│   │   │   ├── logo-la-red.jpeg
│   │   │   └── sounds/         # campana-pedido.mp3, alerta-modificado.mp3
│   │   └── src/
│   │       ├── main.tsx
│   │       ├── App.tsx
│   │       ├── styles/
│   │       ├── stores/         # authStore, themeStore
│   │       ├── api/            # cliente fetch/axios + hooks TanStack Query
│   │       ├── components/     # UI táctil reutilizable (PinPad, Modal, Sidebar)
│   │       └── features/
│   │           ├── auth/
│   │           ├── onboarding/
│   │           ├── floor-editor/
│   │           ├── catalog/
│   │           └── settings/
│   └── desktop/                # Contenedor Electron (.exe)
│       ├── package.json
│       └── src/
│           ├── main.ts         # Levanta servidor embebido + abre BrowserWindow
│           └── preload.ts
├── package.json                # Scripts raíz: dev, build, typecheck, prisma:migrate, prisma:seed
├── pnpm-workspace.yaml
└── .env.example
```

## 3. Convenciones de Puertos y Desarrollo
- **Backend Fastify + Socket.IO:** `http://0.0.0.0:3001` (expuesto en LAN para que el celular de Cocina se conecte por IP local).
- **Modo desarrollo:** Vite en `http://localhost:5173` reenvía `/api` y `/socket.io` al servidor en `:3002`; el `.exe` conserva el puerto `:3001`, así pueden ejecutarse ambos sin cruzar las solicitudes.
- **Producción (Electron `.exe`):** Fastify sirve los archivos estáticos compilados de `apps/web-pos/dist` directamente en el puerto `3001`, de modo que:
  - Electron carga `http://localhost:3001`.
  - El celular de Cocina carga `http://<IP-LOCAL-CAJA>:3001/cocina`.

## 4. Seguridad y Autenticación
- **JWT Local:** Firmado con `JWT_SECRET` almacenado en `.env`.
- **Doble modo de acceso:**
  1. Login tradicional (`username` + `password`) para sesiones administrativas.
  2. Cambio rápido por **PIN táctil de 4 dígitos** (`pin`) para cambiar entre `ADMIN`, `MOZO_CAJERO` y `COCINA` sin escribir teclado completo.
- **Autorización de Supervisor In Situ:** Endpoint `POST /api/auth/verify-supervisor-pin` que valida un PIN perteneciente a un usuario con rol `ADMIN` activo y devuelve un `supervisorId` para registrar en `auditoria_eventos`.