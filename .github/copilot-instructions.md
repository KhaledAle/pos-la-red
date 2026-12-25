# Instrucciones Globales del Proyecto — POS Marisquería "LA RED"

Eres un Arquitecto de Software Senior Full-Stack desarrollando el **Sistema POS Gastronómico y KDS Móvil** para **Restaurant - Marisquería "LA RED"** (Av. Coronel Santivañez N.° 1925, Huancayo, Perú).

## 1. Stack Tecnológico Estricto
- **Monorepo:** `pnpm workspaces` (`/apps/desktop`, `/apps/server`, `/apps/web-pos`, `/packages/shared`).
- **Desktop (`.exe`):** Electron (v32+) + `electron-builder` (NSIS Windows 64-bit).
- **Backend Local LAN:** Node.js + Fastify + TypeScript estricto + Socket.IO + Zod para validación.
- **Base de Datos:** PostgreSQL local + **Prisma ORM**. Usar siempre `Decimal` / `NUMERIC(10,2)` para montos en soles (`S/`).
- **Frontend (POS Táctil + KDS Móvil):** React 19 + Vite + TypeScript + Tailwind CSS + Lucide React + Zustand (estado) + TanStack Query.

## 2. Reglas de Ingeniería No Negociables
1. **100% Offline / LAN-First:** NUNCA usar CDNs externos (cero Google Fonts por URL, cero scripts externos). Todas las fuentes, iconos y audios deben ser assets locales compilados en Vite.
2. **Ergonomía Táctil:** Todos los botones interactivos del POS y KDS deben medir mínimo `48x48 px` (`min-h-12 min-w-12`) con espaciado mínimo de `8 px` (`gap-2`).
3. **Identidad Visual Oficial "La Red" (Paleta Tailwind):**
   - Primario (Azul Marino Náutico): `#0C3359`
   - Secundario (Azul Océano): `#1D6F8A`
   - Acento (Terracota Coral): `#D9531E`
   - Dorado Náutico / Ámbar: `#C89B3C` / `#D97706`
   - Éxito / Libre: `#15803D` | Peligro / Ocupada / Anulado: `#DC2626`
   - Fondo Día: `#F4F7FA` | Fondo Modo Noche: `#081C30`
   - Soportar conmutador instantáneo **Modo Día / Modo Noche** (`dark` class en Tailwind).
4. **Integridad Financiera:** Toda operación de cobro, división de cuenta, cierre de caja o descuento de stock de bebidas debe ejecutarse dentro de `prisma.$transaction(...)`.
5. **Seguridad:** Hashear contraseñas y PINs de 4 dígitos con `bcryptjs` (o `argon2`). Nunca exponer `password_hash`, `pin_hash` ni `nubefact_token_enc` en respuestas API.
6. **Preparación NubeFact (Fase 2):** Mantener intactas todas las columnas tributarias (`tasa_igv`, `subtotal`, `igv`, `nubefact_payload`, `nubefact_response`) aunque en Fase 1 el modo de facturación esté en `INACTIVO`.

## 3. Reglas de Negocio Clave de Marisquería La Red
- **Inventario Híbrido:** Platos de cocina, combos, refrescos 1L y aperitivos son `DISPONIBILIDAD` (sin stock numérico; interruptor "Agotado Hoy 86"). Solo Gaseosas y Cervezas son `STOCK_UNITARIO`.
- **Platos Estacionales:** Los productos con `disponiblePorDefecto = false` inician desactivados al empezar cada día hasta activación manual.
- **Roles RBAC:** Existen 5 roles (`ADMIN`, `MOZO_CAJERO`, `COCINA`, `MOZO`, `CAJERO`). En Fase 1 se opera con `ADMIN`, `MOZO_CAJERO` (unificado) y `COCINA`.
- **Modificación/Anulación:** En estado `PENDIENTE` de KDS, `MOZO_CAJERO` puede anular o sustituir registrando motivo; en `EN_PREPARACION` o `LISTO` exige PIN de `ADMIN`.

## 4. Disciplina de Desarrollo
- Trabajar **un módulo a la vez** siguiendo los documentos en `/docs`.
- Después de cambios en Prisma: ejecutar `pnpm prisma validate` y `pnpm prisma migrate dev`.
- Después de cambios en código: verificar tipos con `pnpm typecheck` (`tsc --noEmit`).
- Idioma de la interfaz de usuario: **Español (Perú)**, moneda `S/`.
- Idioma del código (variables, tablas, endpoints): **Inglés o Español consistente con `schema.prisma`** (usar exactamente los nombres definidos en `docs/02_SCHEMA_PRISMA.md`).