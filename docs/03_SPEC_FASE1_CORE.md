# Especificación Fase 1 — Core, Seguridad, Carta y Mapa Dinámico

**Proyecto:** Sistema POS Gastronómico & KDS Móvil — Restaurant - Marisquería "LA RED"  
**Alcance:** Construcción del núcleo administrativo, seguridad RBAC con PIN táctil, editor visual de salón (`Sede → Piso → Mesa`) y gestión completa de carta híbrida (78 productos, combos en 2 toques, platos estacionales e importador CSV).

> **Límite de alcance (Qué NO va en Fase 1):** La toma de pedidos en vivo, envío de rondas al KDS móvil por Socket.IO y modificaciones en cocina corresponden a **Fase 2**. El cobro con pagos mixtos, arqueo Z, notas de venta y compilación `.exe` corresponden a **Fase 3**.

---

## 1. Sub-módulo 1.1: Autenticación, PIN Táctil y RBAC

### 1.1 Reglas de Negocio
- **Doble modo de acceso:**
  1. **Login tradicional (`username` + `password`)** para acceso inicial o administración.
  2. **Cambio rápido por PIN táctil (4 dígitos):** Pantalla con teclado numérico grande (`>= 56x56 px` por botón) que permite alternar entre operadores (`ADMIN`, `MOZO_CAJERO`, `COCINA`) en menos de 3 segundos sin teclado físico.
- **5 Roles preconfigurados en BD:**
  - Activos en Fase 1: `ADMIN`, `MOZO_CAJERO` (unificado), `COCINA`.
  - Preconfigurados y listos para Fase 2: `MOZO`, `CAJERO`.
- **Autorización In Situ de Supervisor:** Modal reutilizable `<SupervisorPinModal />` que solicita PIN de un `ADMIN` activo + motivo obligatorio para acciones protegidas, devolviendo `supervisorId` sin cerrar la sesión del operador actual.

### 1.2 Endpoints Backend (`apps/server/src/modules/auth` y `users`)
- `POST /api/auth/login` → Valida `username`/`password`, retorna JWT + perfil + lista de claves de permisos.
- `POST /api/auth/login-pin` → Valida PIN de 4 dígitos contra `pinHash` de usuarios activos, retorna JWT + perfil + permisos.
- `GET /api/auth/me` → Retorna usuario autenticado y permisos vigentes.
- `POST /api/auth/verify-supervisor-pin` → Valida PIN de un `ADMIN` activo y retorna `{ authorized: true, supervisorId, supervisorNombre }`.
- `GET /api/users` | `POST /api/users` | `PATCH /api/users/:id` | `PATCH /api/users/:id/status` → CRUD de usuarios y asignación de rol/PIN (solo `ADMIN`).
- `GET /api/roles` | `PATCH /api/roles/:id/permissions` → Consulta y edición de matriz de permisos (solo `ADMIN`).

---

## 2. Sub-módulo 1.2: Organización, Sedes, Pisos y Editor Visual de Mesas

### 2.1 Reglas de Negocio
- **Jerarquía espacial:** `OrganizacionConfig` → `Sede` → `Piso` → `Mesa` + `ElementoMapa`.
- **Semilla inicial obligatoria:**
  - `1.er Piso` (orden 1): **4 mesas** (`M1` a `M4`) + elementos de referencia (`PUERTA`, `BARRA`, `ESCALERA`).
  - `Mezanine` (orden 2): **6 mesas** (`M5` a `M10`) + elemento de referencia (`ESCALERA`).
- **Editor Visual Drag & Drop (Táctil y Mouse):**
  - Lienzo con cuadrícula (*snap-to-grid*, ej. `12 x 8` celdas configurables).
  - Permite agregar mesas dinámicamente, arrastrarlas con el dedo o mouse, redimensionarlas (`ancho`, `alto`), cambiar forma (`CUADRADA`, `RECTANGULAR`, `CIRCULAR`), código (`M1`, `M2`...) y capacidad de comensales.
  - Permite agregar/mover elementos arquitectónicos no vendibles (`ESCALERA`, `BARRA`, `PUERTA`, `COCINA`, `BANO`, `PARED`).
  - Validación de colisiones básica (advertir o impedir superposición exacta) y botón **"Guardar Distribución"**.
- **Protección de integridad:** No se puede eliminar un piso ni una mesa que tenga órdenes activas asociadas (en Fase 1 validar contra la tabla `Orden`).
- **Asistente Inicial (Setup Wizard):** Si `OrganizacionConfig.onboardingCompleto === false`, mostrar flujo guiado de 4 pasos: (1) Datos de La Red, (2) Revisar/ajustar 1.er Piso y Mezanine, (3) Verificar/importar carta de 78 productos, (4) Confirmar PINs de usuarios.

### 2.2 Endpoints Backend (`apps/server/src/modules/organization` y `floors`)
- `GET /api/organization` | `PATCH /api/organization` → Leer/actualizar datos de La Red, logo, pie de ticket y configuración NubeFact (inactiva por defecto).
- `GET /api/sedes` | `POST /api/sedes` | `PATCH /api/sedes/:id`
- `GET /api/pisos?sedeId=...` | `POST /api/pisos` | `PATCH /api/pisos/:id` | `DELETE /api/pisos/:id`
- `POST /api/pisos/:pisoId/mesas` | `PATCH /api/mesas/:id` | `DELETE /api/mesas/:id`
- `PUT /api/pisos/:pisoId/layout` → Guardado masivo en transacción de posiciones (`posX`, `posY`, `ancho`, `alto`) de mesas y elementos arquitectónicos del piso.

---

## 3. Sub-módulo 1.3: Carta Híbrida, Combos en 2 Toques, Estacionales y CSV

### 3.1 Reglas de Negocio
- **Categorías (16 categorías):**
  - Regla de protección heredada de v1: **NO se puede eliminar una categoría si tiene productos asociados** (mostrar candado *"Protegida (En uso)"*).
  - Cada categoría tiene `colorHex` (paleta La Red), `orden` y `destinoKds` (`COCINA` para platos, combos, refrescos 1L y aperitivos; `BARRA_CAJA` para gaseosas y cervezas).
- **Catálogo Híbrido (78 productos del seed):**
  - `DISPONIBILIDAD` (70 productos: platos, combos, refrescos 1L, aperitivos): **sin stock numérico**. Solo interruptor rápido `Disponible / Agotado Hoy (86)`.
  - `STOCK_UNITARIO` (8 productos: Gaseosas y Cervezas): control de `stockActual` y `stockMinimo`.
- **Platos Desactivados por Defecto (9 estacionales):**
  - Los productos con `disponiblePorDefecto = false` (`SKU-006`, `SKU-007`, `SKU-009`, `SKU-026`, `SKU-028`, `SKU-029`, `SKU-042`, `SKU-044`, `SKU-046`) inician con `disponibleHoy = false`.
  - Incluir botón/acción **"Reiniciar Disponibilidad del Día"** (que también se invocará automáticamente al abrir el primer turno de caja en Fase 3): restablece `disponibleHoy = disponiblePorDefecto` en todos los platos.
  - Panel rápido **"Control del Día (86 / Estacionales)"** accesible para `ADMIN`, `MOZO_CAJERO` y `COCINA` para encender/apagar platos en 2 toques.
- **Constructor Táctil de Combos (Componente `<ComboSelectorModal />`):**
  - Al probar o seleccionar un Combo Marino (`C1` a `C6`), abre un modal táctil de máximo 2 pasos:
    - **Paso 1 (Obligatorio):** Elegir 1 entrada (`Ceviche`, `Chilcano` o `Leche de Tigre`).
    - **Paso 2 (Solo en C2):** Elegir 1 fondo (`Arroz con Mariscos` o `Chaufa de Mariscos`).
  - `MT1` y `MT2` (Combos Mar y Tierra) no requieren modal obligatorio (Ceviche fijo).
- **Chips Táctiles de Notas de Cocina:** CRUD simple para administrar los botones de 1 toque (`+ Ají`, `Sin Ají`, `Poco Picante`, `+ Cebolla`, `Sin Cebolla`, `Sin Cebollita China`, `Con Pota / Chicharrón de Pota`, `Sin Culantro`, `Para Llevar`, `+ Cancha/Chifle`).
- **Importador Masivo CSV:** Subir archivo CSV con el formato de `Productos_Marisqueria_La_Red_Seed_v2.csv`, mostrar **vista previa con validación de errores** antes de confirmar, y ejecutar `upsert` por `sku` en transacción.

### 3.2 Endpoints Backend (`apps/server/src/modules/catalog`)
- `GET /api/categories` | `POST /api/categories` | `PATCH /api/categories/:id` | `DELETE /api/categories/:id`
- `GET /api/products` (filtros: `categoryId`, `search`, `tipoControl`, `disponibleHoy`) | `POST /api/products` | `PATCH /api/products/:id`
- `PATCH /api/products/:id/availability` → Toggle rápido `disponibleHoy` (permitido a `ADMIN`, `MOZO_CAJERO`, `COCINA`).
- `POST /api/products/reset-daily-availability` → Restablece `disponibleHoy = disponiblePorDefecto`.
- `GET /api/modifiers` | `POST /api/modifiers` | `PATCH /api/modifiers/:id`
- `GET /api/quick-notes` | `POST /api/quick-notes` | `PATCH /api/quick-notes/:id` | `DELETE /api/quick-notes/:id`
- `POST /api/catalog/import-csv` → Recibe CSV, valida y hace `upsert` de categorías, productos y modificadores.

---

## 4. Sub-módulo 1.4: Identidad Visual La Red y Layout Táctil

- **Paleta oficial configurada en Tailwind:** `#0C3359` (Azul Marino), `#1D6F8A` (Azul Océano), `#D9531E` (Terracota Coral), `#C89B3C` (Dorado Náutico), `#15803D` (Verde), `#DC2626` (Rojo), `#F4F7FA` (Fondo Día), `#081C30` (Fondo Noche).
- **Layout principal:** Sidebar retráctil con logo de Marisquería La Red (`/logo-la-red.jpeg`), indicador del usuario/rol activo con botón de **Cambio Rápido de PIN**, y conmutador **Modo Día / Modo Noche** persistido en `localStorage`.
- **Ergonomía táctil:** Todos los botones, inputs principales y tarjetas de selección con altura mínima de `48 px` (`min-h-12`) y `gap-2` o superior. Cero CDNs externos.

---

## 5. Criterios de Aceptación de Fase 1 (Definition of Done)

La Fase 1 se considera **COMPLETA** únicamente cuando se cumplen todos estos puntos:

1. **Base de Datos y Seed:** `pnpm prisma validate`, `pnpm prisma migrate dev` y `pnpm prisma db seed` ejecutan sin errores en PostgreSQL local (`lared_pos`), cargando los 78 productos, 16 categorías, 2 grupos modificadores, 10 chips, 5 roles, 3 usuarios y 10 mesas iniciales (4 en 1.er Piso + 6 en Mezanine).
2. **Compilación y Tipos:** `pnpm typecheck` (`tsc --noEmit`) pasa con **0 errores** en todo el monorepo.
3. **Seguridad y PIN:** Se puede iniciar sesión con `admin`/`admin123`, cambiar rápidamente al usuario `caja1` usando el teclado táctil con PIN `2222`, y verificar que `caja1` **no** puede editar precios ni usuarios mientras `admin` sí puede.
4. **Mapa Dinámico:** Se visualizan el `1.er Piso` (4 mesas) y `Mezanine` (6 mesas), se puede agregar una mesa nueva, arrastrarla, guardar la distribución, recargar la página y confirmar que las coordenadas persisten en PostgreSQL.
5. **Carta Híbrida y Estacionales:** Al abrir el catálogo o el panel "Control del Día", los **9 platos estacionales** aparecen desactivados (`disponibleHoy = false`), se pueden activar con un toque, y el botón *"Reiniciar Disponibilidad del Día"* los vuelve a apagar.
6. **Combos y Categorías Protegidas:** Al probar el selector de `Combo 2 (C2)` exige elegir Entrada + Fondo (Arroz o Chaufa de Mariscos) en 2 toques. Intentar eliminar una categoría con productos muestra bloqueo protegido.
7. **Importador CSV y Tema:** El importador CSV muestra vista previa y actualiza productos sin duplicar SKUs; el Modo Día y Modo Noche alternan correctamente con la paleta oficial de La Red.

---

## 6. Secuencia de Prompts Sugeridos para GitHub Copilot (Agent Mode)

Ejecuta estos prompts **uno por uno** en VS Code (verificando que cada paso compile antes de pasar al siguiente):

1. **Prompt 1 (Monorepo + Prisma + Seed):**
   > *"Usando `#file:docs/01_ARCHITECTURE.md` y `#file:docs/02_SCHEMA_PRISMA.md`, inicializa el monorepo pnpm (`apps/server`, `apps/web-pos`, `apps/desktop`, `packages/shared`), crea `prisma/schema.prisma`, el `.env.example` y el script idempotente `prisma/seed.ts` que lea `prisma/data/Productos_Marisqueria_La_Red_Seed_v2.csv`. Luego ejecuta `prisma validate`, `prisma migrate dev` y `prisma db seed`."*
2. **Prompt 2 (Backend Auth, RBAC y Usuarios):**
   > *"Implementa el Sub-módulo 1.1 de `#file:docs/03_SPEC_FASE1_CORE.md` en `apps/server` (Fastify + JWT + bcryptjs + middleware RBAC + endpoints de login, login-pin, verify-supervisor-pin y CRUD de usuarios/roles) y verifica tipos con `pnpm typecheck`."*
3. **Prompt 3 (Backend Pisos/Mesas y Catálogo/CSV):**
   > *"Implementa los Sub-módulos 1.2 y 1.3 de `#file:docs/03_SPEC_FASE1_CORE.md` en `apps/server` (organización, sedes, pisos, mesas, guardado de layout, categorías protegidas, productos híbridos, toggle de disponibilidad, reinicio diario, modificadores, chips e importador CSV)."*
4. **Prompt 4 (Frontend Layout La Red + Login/PIN + Setup Wizard):**
   > *"Implementa el frontend base en `apps/web-pos` (React + Vite + Tailwind con la paleta oficial La Red y Modo Día/Noche, 100% offline), incluyendo Login, pantalla táctil de Cambio Rápido por PIN, `<SupervisorPinModal />` y Sidebar retráctil según permisos RBAC."*
5. **Prompt 5 (Frontend Editor Drag & Drop + Carta + Combos + CSV):**
   > *"Implementa en `apps/web-pos` el Editor Visual de Mapa de Mesas Drag & Drop (1.er Piso y Mezanine), la gestión de Categorías/Productos Híbridos, el panel rápido 'Control del Día (86 / Estacionales)', el `<ComboSelectorModal />` de 2 toques y el Importador CSV con vista previa. Verifica todos los criterios de aceptación de la sección 5 de `#file:docs/03_SPEC_FASE1_CORE.md`."*