# Especificación Fase 3 — Correcciones UI, Cobro, Caja Z, Bebidas, Backups y Build `.exe`

**Proyecto:** Sistema POS Gastronómico & KDS Móvil — Restaurant - Marisquería "LA RED"  
**Alcance:**
1. **Correcciones UI/UX y Seguridad (Sub-módulo 3.0):** Checkbox *Ver contraseña* en Login, logo rectangular completo en Sidebar, arreglo de arrastre en tiempo real + bug de altura 1 + coordenadas X/Y en Editor de Salón, y protección con contraseña de administrador en Configuración.
2. **Cobro y Notas de Venta:** Precuenta, `+ Envase / Táper Extra` al cobrar, División de Cuentas, Descuentos auditados, Pagos Mixtos y Nota de Venta correlativa (`NV01-000001`) con IGV 18% incluido.
3. **Gestión de Caja:** Apertura de turno (con reinicio diario de disponibilidad), Caja Chica, Corte Parcial (X) y Cierre de Caja (Arqueo Z).
4. **Inventario de Bebidas, Dashboard y Reportes:** Stock unitario exclusivo para Gaseosas/Cervezas, Proveedores, Dashboard gastronómico y exportación a Excel/PDF.
5. **Backups Automáticos y Empaquetado `.exe`:** Servicio `pg_dump` hacia carpeta de Google Drive (`lared.marisqueria.hyo@gmail.com`) y compilación de instalador Windows 64-bit (`electron-builder`).

---

## 0. Sub-módulo 3.0: Correcciones Puntuales de UI/UX y Seguridad (Ejecutar Primero)

Antes de construir los módulos de Fase 3, aplicar exactamente estos 4 ajustes en `apps/web-pos` y `apps/server`:

### 0.1 Login — Checkbox "Ver contraseña"
- En el formulario de inicio de sesión (`username` + `password`), colocar un checkbox simple **debajo del campo Contraseña y arriba del botón Ingresar** con la etiqueta exacta: **`Ver contraseña`**.
- Al marcarlo cambia el input de `type="password"` a `type="text"`.

### 0.2 Sidebar — Logo Rectangular Completo de La Red
- En la cabecera superior izquierda del Sidebar, **eliminar** el ícono cuadrado pequeño y el texto `"LA RED"`.
- Mostrar la imagen rectangular completa `/logo-la-red.jpeg` ocupando todo el ancho superior disponible del Sidebar (con `object-contain`, fondo blanco o borde redondeado limpio para máxima legibilidad del logo) manteniendo el botón de colapsar el sidebar alineado correctamente. Cuando el sidebar esté colapsado, mostrar una versión compacta centrada.

### 0.3 Editor de Salón — Arrastre Fluido en Tiempo Real, Bug de Altura 1 y Plan B (X / Y)
- **Corrección del bug de límites en altura 1:** Actualmente los elementos arquitectónicos amarillos (`PUERTA`, `BARRA`, `ESCALERA` con `alto = 1`) no llegan hasta la última fila inferior porque el cálculo de límites está tomando altura fija `2`. Corregir el clamping para usar siempre las dimensiones reales de cada ítem:
  - `maxX = piso.anchoGrid - item.ancho`
  - `maxY = piso.altoGrid - item.alto`
- **Arrastre visual en tiempo real (sin "teletransporte"):**
  - Al mantener click o tap (`onPointerDown` + `setPointerCapture`), el ítem (tanto mesas como elementos amarillos) debe **seguir el cursor/dedo suavemente en píxeles en tiempo real** mediante `transform: translate3d(deltaX, deltaY, 0)` con `z-50` y sombra elevada.
  - Simultáneamente, mostrar un recuadro fantasma (*drop preview*) en la celda de la cuadrícula donde caerá al soltar, haciendo *snap* a `(posX, posY)` en `onPointerUp`.
  - Los elementos amarillos (`ElementoMapa`) deben poder arrastrarse exactamente igual con click/tap sin requerir selección previa.
- **Plan B en Panel Derecho (Coordenadas X / Y):**
  - En el panel inspector de la derecha (junto a `Ancho` y `Alto`), agregar dos campos numéricos: **`Posición X`** y **`Posición Y`** (validados entre `0` y `maxX` / `maxY`) para permitir posicionar cualquier mesa seleccionada con precisión manual.

### 0.4 Configuración — Protección con Contraseña de Administrador (No PIN)
- En la pantalla **Configuración** (datos del restaurante: Nombre, Titular, Razón Social, RUC, Teléfono, Dirección, Logo, Pie de ticket):
  - **No mostrar** el botón directo `"Guardar configuración"` libremente.
  - Los campos de datos del restaurante deben iniciar en modo **bloqueado / solo lectura** (o exigir confirmación de contraseña al guardar) con un botón **`Desbloquear / Guardar con contraseña de administrador`**.
  - Al intentar guardar cambios, abrir un modal que solicite la **contraseña real del Administrador** (`password`, **NO el PIN de 4 dígitos**).
- **Backend (`PATCH /api/organization`):** Exigir `adminPassword` en el body, validarlo contra `passwordHash` del usuario `ADMIN` autenticado usando `bcryptjs.compare(...)`, retornar `403 Forbidden` si es incorrecta, y registrar la modificación en `AuditoriaEvento` (`accion: "ACTUALIZAR_CONFIG_ORG"`).

---

## 1. Sub-módulo 3.1: Precuenta, Envase Extra en Cobro, Split Bill y Descuentos

### 1.1 Reglas de Negocio
- **Precuenta (`RF-28`):**
  - Endpoint `POST /api/orders/:id/precuenta` cambia `Orden.estado` a `PRECUENTA` y `Mesa.estado` a `PRECUENTA` (emitiendo `salon:updated`).
  - Vista `<PrintablePrecuenta />` con `@media print` (impresión vía diálogo Windows o Guardar como PDF para enviar por WhatsApp) mostrando ítems, cantidades, subtotales, envases/delivery y total.
- **Botón `+ Envase / Táper Extra` en Pantalla de Cobro (`RF-29`):**
  - Disponible directamente en el modal/pantalla de cobro (incluso para órdenes de `MESA`).
  - Permite sumar un cargo rápido sugerido de **`S/ 1.00`** o un monto manual variable a `Orden.costoEnvaseExtra` (recalculando `Orden.total`), **sin enviar comanda a Cocina**.
- **División de Cuentas — Split Bill (`RF-30`):**
  - Dos modos en la pantalla de cobro:
    1. **Por ítems:** Seleccionar qué ítems (y cantidades) paga cada cliente para generar cobros/Notas de Venta parciales hasta liquidar el 100% de la orden.
    2. **En partes iguales:** Dividir el saldo pendiente entre $N$ personas (ej. 2, 3, 4) mostrando el monto por persona.
- **Descuentos y Cortesías Auditadas (`RF-32`):**
  - Aplicar descuento por porcentaje (`%`) o monto fijo (`S/`), o marcar cortesía (`100%`), exigiendo **motivo obligatorio + PIN de Administrador** (`<SupervisorPinModal />`) y registrando en `AuditoriaEvento`.

---

## 2. Sub-módulo 3.2: Cobro con Pagos Mixtos y Nota de Venta Correlativa

### 2.1 Reglas de Negocio (`RF-31`, `RF-32`)
- **Requisitos previos:** No se puede cobrar si el operador no tiene un `TurnoCaja` en estado `ABIERTO`.
- **Pagos Mixtos:** Una misma venta puede liquidarse combinando 1 o más registros en `Pago`:
  - `EFECTIVO`: Botones táctiles rápidos (`S/ 10`, `S/ 20`, `S/ 50`, `S/ 100`, `S/ 200`, `Monto Exacto`) con cálculo automático de `recibido` y `vuelto`.
  - `YAPE`, `PLIN`, `VISA`, `MASTERCARD`, `TRANSFERENCIA`: Campo opcional para `nroOperacion` / titular.
  - La suma de los montos aplicados debe igualar el total a cobrar.
- **Cálculo Interno Compatible con NubeFact (IGV 18% incluido):**
  - `total = montoFinalACobrar`
  - `subtotal = Number((total / 1.18).toFixed(2))`
  - `igv = Number((total - subtotal).toFixed(2))`
- **Transacción Atómica (`prisma.$transaction`):**
  1. Obtener siguiente `correlativo` para `serieNotaVenta` (ej. `NV01-000001`).
  2. Crear `VentaDocumento` (`tipoDoc: NOTA_VENTA`, `estadoSunat: NO_APLICA`) y sus `Pago[]`.
  3. Descontar `stockActual` únicamente de los ítems cuyo producto tenga `tipoControl === STOCK_UNITARIO` (Gaseosas y Cervezas) y registrar `MovimientoInventario` (`tipo: VENTA`).
  4. Si la orden quedó 100% pagada: actualizar `Orden.estado = PAGADA` y liberar `mesaPrincipal` + `mesasUnidas` a `LIBRE`.
  5. Emitir `salon:updated` por Socket.IO.
- **Impresión de Nota de Venta:** Componente `<PrintableNotaVenta />` limpio (`@media print`) con logo de La Red, dirección, teléfono, `NV01-000001`, detalle de consumo, medios de pago, vuelto y pie de ticket.
- **Anulación de Nota de Venta:** Exige **PIN de Administrador + motivo**, marca `estadoSunat = ANULADO`, guarda `motivoAnulacion`, revierte el stock de bebidas embotelladas (`MovimientoInventario` tipo `ANULACION`) y registra en `AuditoriaEvento`.

### 2.2 Endpoints Backend (`apps/server/src/modules/sales`)
- `POST /api/sales/checkout` → Procesa cobro total o parcial (Split Bill) con pagos mixtos, envase extra y descuentos.
- `GET /api/sales` → Historial de ventas filtrado por fecha, turno y medio de pago.
- `GET /api/sales/:id` → Detalle completo para reimpresión de Nota de Venta.
- `POST /api/sales/:id/cancel` → Anulación auditada con PIN de Administrador y reversión de stock.

---

## 3. Sub-módulo 3.3: Gestión de Caja (Apertura, Caja Chica, Corte X y Arqueo Z)

### 3.1 Reglas de Negocio (`RF-33`, `RF-34`)
- **Apertura de Turno (`POST /api/cash-shifts/open`):**
  - Registra `usuarioId` y `montoInicial` (fondo de sencillo). Solo puede haber 1 turno `ABIERTO` a la vez.
  - **Reinicio Automático Diario:** Si es el **primer turno abierto del día calendario**, ejecutar automáticamente `disponibleHoy = disponiblePorDefecto` en todos los productos (apagando los 9 platos estacionales y reactivando los platos normales que se agotaron ayer).
- **Movimientos de Caja Chica (`POST /api/cash-shifts/:id/movements`):**
  - Registrar `INGRESO` o `EGRESO` de efectivo (ej. compra de limones, hielo, pago menor) con `monto` y `concepto` obligatorio.
- **Corte Parcial — Reporte X (`GET /api/cash-shifts/current/summary`):**
  - Muestra avance en vivo del turno sin cerrarlo: ventas totales, efectivo esperado (`montoInicial + ventasEfectivo + ingresos - egresos`), totales de Yape, Plin, Visa, Mastercard y Transferencia.
- **Cierre de Caja — Arqueo Z (`POST /api/cash-shifts/:id/close`):**
  - Asistente táctil de conteo de billetes (`S/ 200, 100, 50, 20, 10`) y monedas (`S/ 5, 2, 1, 0.50, 0.20, 0.10`) para calcular `efectivoDeclarado`.
  - Calcula automáticamente `diferencia = efectivoDeclarado - efectivoEsperado` (sobrante/faltante), cierra el turno (`estado = CERRADO`) y dispara automáticamente el **Backup de PostgreSQL**.
  - **Resumen de Auditoría en Reporte Z:** Incluir 3 líneas de control rápido para el administrador:
    - *Total ítems fuera de carta (Venta Libre)*
    - *Total modificaciones / anulaciones del turno*
    - *Total recaudado por envases / tápers extra*
  - Imprimible vía diálogo Windows (`@media print`).

---

## 4. Sub-módulo 3.4: Inventario Exclusivo de Bebidas Envasadas y Proveedores

### 4.1 Reglas de Negocio (`RF-35`)
- **Alcance estricto:** Este módulo filtra y muestra **únicamente** los productos con `tipoControl === STOCK_UNITARIO` (las 4 Gaseosas y 4 Cervezas, más cualquier envasado futuro). Nunca mezcla platos de cocina.
- **Operaciones:**
  - CRUD de `Proveedor` (`ruc`, `razonSocial`, `contacto`, `telefono`).
  - Registrar **Entrada de Stock** (`ENTRADA`) o **Ajuste Manual** (`AJUSTE`) actualizando `stockActual` en transacción y guardando `MovimientoInventario` (`stockAntes`, `stockDespues`, `referencia`).
  - Semáforo de alertas: Rojo (`stockActual === 0`), Ámbar (`stockActual <= stockMinimo`), Verde (`stockActual > stockMinimo`).
  - Historial cronológico de movimientos de bebidas.

### 4.2 Endpoints Backend (`apps/server/src/modules/inventory`)
- `GET /api/inventory/beverages` | `POST /api/inventory/movements` | `GET /api/inventory/movements`
- `GET /api/suppliers` | `POST /api/suppliers` | `PATCH /api/suppliers/:id`

---

## 5. Sub-módulo 3.5: Dashboard Gastronómico y Reportes Exportables

### 5.1 Dashboard Diario (`RF-36`)
- Tarjetas KPI con la paleta oficial de La Red:
  - **Ventas del Día (`S/`)**, **Ticket Promedio (`S/`)**, **Órdenes Atendidas**, **Alertas de Anulación/Modificación**.
- Gráfico/desglose visual por **Medio de Pago** (Efectivo vs. Yape vs. Plin vs. Tarjetas).
- **Top 10 Platos Más Vendidos** del día/período.
- Acceso rápido a alertas de stock bajo de bebidas embotelladas.

### 5.2 Centro de Reportes y Exportación
- Filtros por rango de fechas, turno, piso, categoría y medio de pago para:
  1. **Ventas detalladas y consolidadas.**
  2. **Ranking de platos vendidos** (incluyendo ítems de Venta Libre).
  3. **Historial de Cierres de Caja (Arqueos Z)** con sobrantes/faltantes.
  4. **Bitácora de Auditoría** (anulaciones, sustituciones, descuentos, ventas manuales y cambios de configuración).
- Botones de exportación directa: **Exportar Excel (`.xlsx` / `.csv`)** e **Imprimir / PDF (`window.print()`)**.

---

## 6. Sub-módulo 3.6: Backups Automáticos PostgreSQL → Google Drive y Build `.exe`

### 6.1 Servicio de Backups (`apps/server/src/modules/backups`)
- Ejecuta `pg_dump` (usando `DATABASE_URL`) comprimiendo la salida en `.sql.gz` con nombre `lared_pos_YYYY-MM-DD_HHmm.sql.gz` dentro de `OrganizacionConfig.rutaBackupDrive` (por defecto `C:\Backups_LaRed_Drive`, carpeta sincronizada con Google Drive for Desktop de `lared.marisqueria.hyo@gmail.com`).
- **3 Disparadores:**
  1. Automático diario a las **3:00 p. m.** (mediante `node-cron` dentro del servidor).
  2. Automático al confirmar cada **Cierre de Caja (Arqueo Z)**.
  3. Manual mediante botón **`Respaldar Ahora`** en Administración (`POST /api/backups/run`).
- **Retención rotativa:** Mantener los últimos 30 archivos diarios y conservar 1 copia mensual de los últimos 12 meses.
- Mostrar en pantalla el listado de backups recientes, tamaño y fecha del último respaldo exitoso.

### 6.2 Empaquetado de Escritorio Windows `.exe` (`apps/desktop`)
- Configurar `apps/desktop` con **Electron (v32+)** y **`electron-builder`** (target `nsis`, Windows 64-bit):
  - Al iniciar el `.exe`, levanta automáticamente el servidor Fastify + Socket.IO en el puerto `3001` sirviendo los archivos estáticos compilados de `apps/web-pos/dist`.
  - Abre la ventana principal maximizada apuntando a `http://localhost:3001`, con ícono oficial de Marisquería La Red.
  - Verificación de salud al arranque: si PostgreSQL local no responde, muestra pantalla amigable indicando cómo iniciar el servicio de PostgreSQL antes de reintentar.
  - Script raíz `pnpm build:exe` que compila `packages/shared` → `apps/web-pos` → `apps/server` → `apps/desktop` y genera el instalador `.exe` en `apps/desktop/release/`.

---

## 7. Criterios de Aceptación de Fase 3 (Definition of Done)

La Fase 3 se considera **COMPLETA** únicamente cuando se cumplen todos estos puntos:

1. **Correcciones Sub-módulo 3.0 verificadas:**
   - Login tiene checkbox `Ver contraseña` entre el campo contraseña y el botón Ingresar.
   - Sidebar muestra el logo rectangular completo de La Red en la parte superior sin texto redundante.
   - En el Editor de Salón, los elementos amarillos (`alto = 1`) se pueden arrastrar suavemente en tiempo real hasta la última fila inferior, y el panel derecho incluye campos `Posición X` y `Posición Y`.
   - En Configuración, guardar datos del restaurante exige **contraseña de Administrador** (no PIN) validada en backend.
2. **Ciclo completo de Caja y Cobro:** Sin turno abierto el cobro está bloqueado; al abrir el primer turno del día se reinicia la disponibilidad de los 9 platos estacionales; se puede emitir Precuenta, agregar `+ Envase / Táper Extra`, dividir una cuenta y cobrar con **Pago Mixto** (Efectivo con vuelto + Yape) emitiendo `NV01-000001` con IGV 18% interno.
3. **Stock de Bebidas:** Vender 2 Cervezas Pilsen descuenta 2 unidades de su stock; anular esa Nota de Venta con PIN Admin restaura las 2 unidades y registra auditoría.
4. **Arqueo Z y Backups:** El Cierre Z calcula sobrante/faltante exacto, muestra el resumen de 3 líneas de auditoría y genera automáticamente un archivo `.sql.gz` en la carpeta de backups.
5. **Reportes y Build `.exe`:** El Dashboard muestra KPIs reales, los reportes exportan a Excel/CSV sin errores, `pnpm typecheck` pasa con **0 errores** y `pnpm build:exe` genera el instalador Windows `.exe` funcional.

---

## 8. Secuencia de Prompts Sugeridos para GitHub Copilot (Agent Mode)

Ejecuta estos prompts **uno por uno** en VS Code:

1. **Prompt 1 (Correcciones Sub-módulo 3.0):**
   > *"Aplica primero las 4 correcciones del Sub-módulo 3.0 de `#file:docs/05_SPEC_FASE3_CAJA_BUILD.md`: (1) checkbox `Ver contraseña` en Login, (2) logo rectangular completo en la cabecera del Sidebar, (3) arrastre suave en tiempo real con `translate3d`, corrección del límite de altura `altoGrid - item.alto` para elementos amarillos y campos `Posición X`/`Y` en el panel derecho del Editor de Salón, y (4) protección con contraseña de Administrador (no PIN) en `PATCH /api/organization` y pantalla de Configuración. Verifica con `pnpm typecheck`."*

2. **Prompt 2 (Backend Caja, Cobros Mixtos, Split Bill y Notas de Venta):**
   > *"Implementa los Sub-módulos 3.1, 3.2 y 3.3 en `apps/server` según `#file:docs/05_SPEC_FASE3_CAJA_BUILD.md`: apertura de turno (con reinicio diario de disponibilidad), caja chica, corte X, arqueo Z, precuenta, envase extra, división de cuentas, cobro con pagos mixtos en transacción ACID (`NV01-000001`, IGV 18% incluido, descuento automático de stock unitario) y anulación auditada con reversión de stock."*

3. **Prompt 3 (Frontend Cobro Táctil, Precuenta, Nota de Venta y Gestión de Caja):**
   > *"Implementa en `apps/web-pos` las pantallas táctiles de Cobro (pagos mixtos, billetes rápidos, vuelto, botón `+ Envase / Táper Extra`, Split Bill, descuentos con `<SupervisorPinModal />`), impresión `@media print` de Precuenta y Nota de Venta, y el módulo completo de Caja (Apertura, Caja Chica, Corte X y Arqueo Z con conteo de billetes/monedas)."*

4. **Prompt 4 (Inventario de Bebidas, Dashboard Gastronómico y Reportes Excel/PDF):**
   > *"Implementa los Sub-módulos 3.4 y 3.5 de `#file:docs/05_SPEC_FASE3_CAJA_BUILD.md` en `apps/server` y `apps/web-pos`: inventario exclusivo de bebidas `STOCK_UNITARIO` con proveedores y alertas, Dashboard diario con KPIs de La Red, y Centro de Reportes con exportación a Excel/CSV e impresión PDF."*

5. **Prompt 5 (Backups `pg_dump` a Google Drive + Empaquetado Electron `.exe`):**
   > *"Implementa el Sub-módulo 3.6 de `#file:docs/05_SPEC_FASE3_CAJA_BUILD.md`: servicio de backups automáticos `pg_dump` (`.sql.gz` a las 3:00 p. m., al Cierre Z y manual con retención de 30 días) y configura `apps/desktop` con Electron + `electron-builder` (NSIS Windows 64-bit) sirviendo `apps/web-pos/dist` desde Fastify en `:3001`. Verifica todos los criterios de la sección 7."*