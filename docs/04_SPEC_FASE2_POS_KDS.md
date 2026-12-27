# Especificación Fase 2 — POS Táctil, KDS Móvil Wi-Fi y Pulido UI

**Proyecto:** Sistema POS Gastronómico & KDS Móvil — Restaurant - Marisquería "LA RED"  
**Alcance:**
1. **Pulido UI/UX de Fase 1:** Mejora táctil y responsiva del Editor de Salón + simplificación del Panel de Inicio.
2. **Core POS Táctil:** Tablero vivo de mesas, toma de pedidos (Mesa, Para Llevar, Delivery, Venta Libre), rondas incrementales, unir/cambiar mesas y flujo de anulación/modificación según estado de cocina.
3. **KDS Móvil Wi-Fi (Redmi Note 14 Pro+):** Comunicación en tiempo real por Socket.IO sobre LAN sin internet, timbre automático, pantalla activa, resumen consolidado y alertas `Antes → Después`.
4. **Impresión Dual Windows:** Impresión opcional de comandas desde Mozo/Cajero y desde Cocina mediante diálogo nativo de Windows.

> **Límite de alcance (Qué NO va en Fase 2):** El cobro con pagos mixtos, botón `+ Envase Extra` en cobro, notas de venta correlativas, arqueo de caja Z, stock de bebidas, backups Drive y compilación `.exe` corresponden a **Fase 3**.

---

## 0. Sub-módulo 2.0: Ajustes UI/UX de Fase 1 (Ejecutar Primero)

Antes de construir los módulos de Fase 2, aplicar estos 3 ajustes exactos sobre la UI existente en `apps/web-pos`:

### 0.1 Editor de Salón Táctil y 100% Responsive
- **Feedback visual en vivo al arrastrar (Touch & Mouse):**
  - Usar **Pointer Events** (`onPointerDown`, `onPointerMove`, `onPointerUp`) con `touch-action: none` en los ítems arrastrables para evitar que el navegador haga scroll mientras se mueve una mesa con el dedo.
  - Mientras una mesa o elemento arquitectónico se está arrastrando, mostrar claramente su movimiento en tiempo real: elevación visual (`shadow-2xl scale-105 ring-2 ring-[#1D6F8A] z-50 opacity-90`) y una **celda fantasma / indicador de destino** (*drop preview*) sobre la cuadrícula para que el operador vea exactamente dónde caerá al soltar.
- **Contenedor sin bordes ni espacios blancos feos:**
  - El layout del Editor de Salón y el contenedor del mapa deben ocupar todo el espacio disponible (`w-full h-full min-h-0 flex-1 overflow-auto`) con el fondo de tema activo (`bg-[#F4F7FA] dark:bg-[#081C30]`), evitando desbordamientos horizontales o franjas blancas al redimensionar la ventana o girar la pantalla.
  - Calcular el tamaño de las celdas de forma fluida (`aspect-ratio` o `ResizeObserver`) para que el lienzo se adapte limpiamente a `1366x768`, `1920x1080` y pantallas táctiles medianas.

### 0.2 Panel de Inicio Simplificado (Color Sólido + Texto Corto)
- **Fondo sin degradado:** Eliminar cualquier clase `bg-gradient-*` del encabezado/banner del Panel de Inicio. Usar un **color entero semi-claro** de la paleta oficial de La Red:
  - Modo Día: `bg-[#E6EEF5]` con borde sutil `border-[#C5D6E6]` y texto `#0C3359`.
  - Modo Noche: `dark:bg-[#0F2740]` con borde `dark:border-[#1D6F8A]/40` y texto blanco.
- **Texto exacto (corto y limpio):** Mostrar únicamente estas dos líneas (sin párrafos ni subtítulos adicionales):
  ```text
  Panel de {Rol}
  Hola, {Nombre}
  ```
  *(Ejemplo: `Panel de Administrador` / `Hola, Jesús Janampa Guzmán` o `Panel de Mozo / Cajero` / `Hola, Mozo / Cajero 1`).*

---

## 1. Sub-módulo 2.1: Backend POS — Órdenes, Rondas Incrementales y Salón

### 1.1 Reglas de Negocio
- **Tipos de orden (`TipoOrden`):**
  - `MESA`: Asociada a `mesaPrincipalId` (y opcionalmente `mesasUnidas`). Al crearla, la mesa pasa de `LIBRE` a `OCUPADA`.
  - `PARA_LLEVAR`: Sin mesa. Permite `clienteNombre` y `costoEnvase` (variable desde `S/. 1.00`, editable o `0.00`).
  - `DELIVERY`: Sin mesa. Permite `clienteNombre`, `clienteTel`, `direccionDelivery` y `costoDelivery` (monto manual variable, habilitado en `0.00` para envío gratis según criterio).
- **Rondas Incrementales (`OrdenRonda`):**
  - Los ítems agregados al carrito antes de enviar se guardan como borrador (`rondaId = null`) o en estado local hasta presionar **"Enviar a Cocina"**.
  - Al enviar a cocina, el backend crea una nueva `OrdenRonda` (`nroRonda = última + 1`, `estadoKds = PENDIENTE`) agrupando **exclusivamente los ítems nuevos** cuyo `enviarAKds === true`.
  - Los productos de `BARRA_CAJA` (Gaseosas y Cervezas) se registran en `OrdenDetalle` con `enviarAKds = false` y **no** generan tarjeta en el KDS de Cocina.
- **Venta Libre / Ítem Personalizado (`RF-16`):**
  - Permite agregar ítems con `productoId = null`, `esPersonalizado = true`, `nombrePersonalizado`, `cantidad`, `precioUnitSnap` (manual), `notaCocina` y `enviarAKds` (`true`/`false`).
  - Cada creación de ítem personalizado registra automáticamente un evento `VENTA_LIBRE` en `AuditoriaEvento`.
- **Unir Mesas y Cambiar de Mesa (`RF-20`):**
  - **Cambiar de mesa:** Mueve `mesaPrincipalId` a otra mesa `LIBRE` (incluso entre 1.er Piso y Mezanine), libera la anterior y emite evento Socket.IO para que el KDS actualice la etiqueta (`MOVIDO A MESA X`).
  - **Unir mesas:** Agrega una o más mesas libres a `OrdenMesa` marcándolas como `OCUPADA` bajo la misma orden.
- **Control de Concurrencia:** Incrementar `Orden.version` en cada mutación relevante para evitar ediciones simultáneas conflictivas.

### 1.2 Endpoints Backend (`apps/server/src/modules/orders`)
- `GET /api/orders/active` → Lista órdenes activas (`ABIERTA`, `PRECUENTA`) con mesas, rondas, detalles y totales (para pintar el tablero vivo).
- `GET /api/orders/:id` → Detalle completo de una orden con todas sus rondas e ítems.
- `POST /api/orders` → Crea orden (`MESA`, `PARA_LLEVAR` o `DELIVERY`).
- `POST /api/orders/:id/items` → Agrega ítems de catálogo (con `modificadoresJson` y `notaCocina`) o ítems personalizados (`esPersonalizado: true`).
- `POST /api/orders/:id/send-round` → Crea nueva `OrdenRonda` con los ítems pendientes de envío, recalcula total y emite evento Socket.IO `kds:new-round`.
- `POST /api/orders/:id/move-table` → Cambia la orden a otra mesa libre y emite `kds:table-moved` + `salon:updated`.
- `POST /api/orders/:id/merge-tables` → Une mesas adicionales a la orden activa.

---

## 2. Sub-módulo 2.2: Anulación y Modificación / Sustitución de Platos Comandados

### 2.1 Regla Dinámica Vinculada al Estado de Cocina (`RF-21`)
Esta regla aplica tanto para **ANULAR** un plato ya enviado a cocina como para **MODIFICAR / SUSTITUIR** un plato (por ejemplo, cambiar `1x Chita a lo Macho` por `1x Tacu Tacu a lo Macho`, cambiar cantidad o notas):
1. **Si la ronda está en estado `PENDIENTE` en KDS:**
   - `ADMIN` y `MOZO_CAJERO` pueden anular o modificar **sin PIN de supervisor**, pero **siempre exigiendo un motivo obligatorio** que queda registrado en `AuditoriaEvento`.
2. **Si la ronda ya pasó a `EN_PREPARACION` o `LISTO` en KDS:**
   - `MOZO_CAJERO` **DEBE** autorizar la acción mediante `<SupervisorPinModal />` (PIN válido de un `ADMIN` activo) + motivo obligatorio.
3. **Trazabilidad `Antes → Después`:**
   - Al modificar/sustituir un ítem, guardar en `reemplazadoDeJson` el snapshot anterior (`{ nombreAnterior, cantidadAnterior, modificadoresAnteriores, notaAnterior }`), marcar `OrdenRonda.alertaModificado = true` y `estadoItem = MODIFICADO` (o `ANULADO` si fue anulación).
   - Recalcular automáticamente `Orden.total` y emitir evento Socket.IO `kds:round-modified` o `kds:item-cancelled`.

### 2.2 Endpoints Backend
- `PATCH /api/orders/:orderId/items/:itemId/modify` → Body: `{ nuevoProductoId?, nuevoNombrePersonalizado?, nuevaCantidad, nuevosModificadoresJson?, nuevaNotaCocina?, motivo, supervisorPin? }`.
- `PATCH /api/orders/:orderId/items/:itemId/cancel` → Body: `{ motivo, supervisorPin? }`.

---

## 3. Sub-módulo 2.3: Servidor Real-Time Socket.IO LAN + QR de Conexión

### 3.1 Detección de IP LAN y QR (`apps/server/src/modules/network`)
- `GET /api/network/info` → Detecta automáticamente la IP IPv4 local de la PC de Caja (priorizando adaptadores Wi-Fi/Ethernet activos, descartando `127.0.0.1`) y retorna:
  ```json
  {
    "ip": "192.168.1.50",
    "port": 3001,
    "kdsUrl": "http://192.168.1.50:3001/cocina"
  }
  ```
- En el encabezado de Caja, un botón **"Conectar Cocina (QR)"** abre un modal con el código QR generado localmente (usando librería local como `qrcode`, cero APIs externas) + la URL escrita para que el Redmi Note 14 Pro+ escanee y entre en 2 segundos.

### 3.2 Contrato de Eventos Socket.IO (`apps/server/src/plugins/socket.ts`)
| Evento | Emisor → Receptor | Payload / Propósito |
| :--- | :--- | :--- |
| `kds:new-round` | Server → KDS | Nueva ronda enviada a cocina (dispara timbre normal + vibración). |
| `kds:round-modified` | Server → KDS | Plato sustituido o modificado con `Antes → Después` (dispara timbre de alerta diferenciado). |
| `kds:item-cancelled` | Server → KDS | Ítem anulado en una ronda activa (resalta en rojo `ANULADO`). |
| `kds:table-moved` | Server → KDS | Cambio de mesa (actualiza etiqueta y muestra badge `MOVIDO A MESA X`). |
| `kds:status-changed` | KDS/Server → Caja | Cocina cambió estado (`PENDIENTE` → `EN_PREPARACION` → `LISTO`). Cuando es `LISTO`, Caja muestra notificación visual + sonido suave y marca la mesa con badge `LISTO`. |
| `salon:updated` | Server → Caja | Refresca el tablero vivo de mesas y órdenes activas en tiempo real. |
| `catalog:availability-changed` | Server → Caja & KDS | Sincroniza al instante cuando Cocina o Caja apaga/enciende un plato (`Agotado Hoy 86`). |

---

## 4. Sub-módulo 2.4: Frontend POS Táctil (`apps/web-pos/src/features/pos`)

### 4.1 Tablero Vivo de Salón y Pestañas
- Pestañas superiores grandes (`min-h-12`): **`1.er Piso`** | **`Mezanine`** | **`Para Llevar`** | **`Delivery`**.
- **Mapa vivo de mesas:** Renderiza las mesas en las coordenadas guardadas del Editor de Salón, con semáforo claro:
  - **Libre:** Verde (`#15803D`)
  - **Ocupada:** Rojo (`#DC2626`) mostrando monto acumulado (`S/ 64.00`), tiempo transcurrido (`14 min`) y operador.
  - **Listo en Cocina:** Borde/badge verde brillante pulsante (`LISTO PARA SERVIR`).
  - **Precuenta:** Dorado/Ámbar (`#C89B3C`).

### 4.2 Pantalla de Toma de Pedido Táctil
- **Columna Izquierda (Carta Táctil):**
  - Barra de búsqueda instantánea + botones horizontales de categorías con sus colores.
  - Botón destacado en Terracota (`#D9531E`): **`+ Pedido Manual (Fuera de Carta)`** que abre modal táctil para escribir descripción, cantidad, precio manual, nota e interruptor `Enviar a Cocina`.
  - Cuadrícula de productos con botones `>= 48 px`. Los productos con `disponibleHoy === false` aparecen atenuados con etiqueta `AGOTADO` y bloqueados.
  - Al tocar un Combo (`C1`–`C6`), abrir el `<ComboSelectorModal />` de 2 toques ya creado en Fase 1.
- **Columna Derecha (Comanda / Orden Actual):**
  - Lista agrupada por **Por Enviar (Borrador)** y **Rondas Enviadas (#1, #2...)** con su estado actual en KDS (`PENDIENTE`, `EN PREPARACIÓN`, `LISTO`).
  - Al tocar un ítem en borrador: botones `+` / `-`, selección rápida de **Chips de Notas de Cocina** (`+ Ají`, `Sin Cebollita China`, `Con Pota`, etc.) y campo de nota corta.
  - Al tocar un ítem ya enviado: botones **`Modificar / Sustituir`** y **`Anular`** (aplicando automáticamente la regla de motivo + PIN Admin si ya no está en `PENDIENTE`).
  - Acciones inferiores grandes: **`Enviar a Cocina`**, **`Imprimir Comanda (Windows)`**, **`Unir / Cambiar Mesa`**.

---

## 5. Sub-módulo 2.5: Frontend KDS Mobile-First (`/cocina` — Redmi Note 14 Pro+)

Diseñado específicamente para pantalla vertical/horizontal de celular Android (`~6.67"`) sobre Wi-Fi local, **sin precios** y con alto contraste:

1. **Pantalla de Inicio de Turno Cocina (Obligatoria para Audio y Wake Lock):**
   - Al entrar a `/cocina` (con PIN de `COCINA` o `ADMIN`), mostrar botón grande: **"Iniciar Turno Cocina (Activar Timbre y Pantalla Activa)"**.
   - Al tocarlo:
     - Desbloquea `AudioContext` / `<audio>` local para reproducir timbre automático (`/sounds/campana-pedido.mp3` y `/sounds/alerta-modificado.mp3` — o tonos generados con Web Audio API como fallback 100% offline).
     - Activa vibración (`navigator.vibrate([200, 100, 200])`).
     - Intenta activar `navigator.wakeLock.request('screen')` y, si el navegador bloquea Wake Lock por ser `HTTP` local, muestra un pequeño aviso discreto sugiriendo activar *"Mantener pantalla activa al cargar"* en el Redmi Note 14 Pro+.
2. **Tarjetas de Pedidos (FIFO):**
   - Cabecera clara: **Mesa / Piso** (o `PARA LLEVAR` / `DELIVERY`), **Ronda #**, hora y **cronómetro en vivo** (verde `< 15 min`, ámbar `15–25 min`, rojo `> 25 min`).
   - Lista de platos con cantidad en grande, combos desglosados en líneas claras y notas de cocina resaltadas en fondo ámbar/rojo.
   - **Alertas visuales:**
     - Si la ronda tiene `alertaModificado = true`: banner superior **`PEDIDO MODIFICADO`** y detalle `Antes (tachado rojo) → Después (destacado ámbar)`.
     - Si un ítem fue anulado: tachado rojo con etiqueta **`ANULADO`**.
   - Botón táctil ancho de 1 toque para avanzar estado: `PENDIENTE` → **`EMPEZAR`** (`EN_PREPARACION`) → **`MARCAR LISTO`** (`LISTO`).
3. **Resumen Consolidado de Platos Pendientes (`RF-24`):**
   - Pestaña o cajón superior desplegable **"Resumen (Total Platos)"** que suma todos los platos activos en estado `PENDIENTE` y `EN_PREPARACION` (ej. `4x Ceviche Criollo`, `3x Chaufa de Pescado`, `2x Chicha Morada 1L`).
4. **Acceso Rápido a "Agotado Hoy (86)" y Reconexión:**
   - Botón en barra superior para apagar/encender platos desde cocina.
   - Si se pierde el enlace Socket.IO por más de 5 segundos, mostrar banner rojo fijo **`Reconectando con Caja...`** con reintento automático.

---

## 6. Sub-módulo 2.6: Impresión Dual vía Diálogo Nativo Windows (`RF-26`)

- Disponible tanto en la vista **Mozo/Cajero** como en cada tarjeta de **Cocina (KDS)** mediante botón **`Imprimir Comanda`**.
- Implementación: componente `<PrintableComanda />` con estilos CSS `@media print` limpios (sin barras laterales ni botones, tipografía legible en blanco y negro, adaptable a `80 mm`, `A5` y `A4`), disparando `window.print()`.
- Contenido de la comanda impresa: encabezado `MARISQUERÍA LA RED`, Mesa/Piso (o Llevar/Delivery), Ronda #, Fecha/Hora, Mozo, lista de platos con modificadores y notas en negrita (sin precios).

---

## 7. Criterios de Aceptación de Fase 2 (Definition of Done)

La Fase 2 se considera **COMPLETA** únicamente cuando se cumplen todos estos puntos:

1. **Pulido Fase 1:** En el Editor de Salón se visualiza claramente la mesa moviéndose y su celda destino al arrastrar con dedo o mouse, sin franjas blancas al redimensionar; el Panel de Inicio tiene fondo sólido semi-claro (sin degradado) y solo muestra `Panel de {Rol}` y `Hola, {Nombre}`.
2. **Compilación:** `pnpm typecheck` pasa con **0 errores** en todo el monorepo.
3. **Flujo POS → KDS en Wi-Fi Local:** Al abrir una mesa en Caja, agregar un `Combo 2` (en 2 toques), un plato con chip `+ Ají`, un `+ Pedido Manual (Fuera de Carta)` y una gaseosa, y presionar **Enviar a Cocina**:
   - La comanda aparece en `< 500 ms` en `/cocina` (probado desde celular en la misma red Wi-Fi) con timbre sonoro.
   - La gaseosa **NO** aparece en el KDS de Cocina.
4. **Rondas Incrementales:** Agregar 1 plato más a la misma mesa genera `Ronda #2` mostrando en Cocina solo el plato nuevo, sin duplicar `Ronda #1`.
5. **Modificación y Anulación Inteligente:**
   - En estado `PENDIENTE`, `caja1` (`MOZO_CAJERO`) puede sustituir un plato registrando motivo sin PIN Admin; el KDS suena con alerta diferenciada y muestra `Antes → Después`.
   - Cuando Cocina pasa la ronda a `EN_PREPARACION`, intentar anular o modificar desde `caja1` exige obligatoriamente el PIN de `admin` (`1234`).
6. **Estados y Resumen KDS:** Al marcar `LISTO` en Cocina, Caja recibe notificación visual/sonora; el panel de Resumen Consolidado suma correctamente los platos pendientes.
7. **Impresión Windows:** Tanto Caja como Cocina abren la vista limpia de impresión de comanda mediante `window.print()`.

---

## 8. Secuencia de Prompts Sugeridos para GitHub Copilot (Agent Mode)

Ejecuta estos prompts **uno por uno** en VS Code:

1. **Prompt 1 (Pulido UI Fase 1):**
   > *"Aplica el Sub-módulo 2.0 de `#file:docs/04_SPEC_FASE2_POS_KDS.md` en `apps/web-pos`: mejora el arrastre táctil (Pointer Events + feedback visual + preview de celda) y el diseño 100% responsive sin espacios blancos en el Editor de Salón, y cambia el Panel de Inicio a color sólido semi-claro sin degradado con el texto corto exacto `Panel de {Rol}` / `Hola, {Nombre}`."*

2. **Prompt 2 (Backend Órdenes, Rondas, Venta Libre y Modificación/Anulación):**
   > *"Implementa los Sub-módulos 2.1 y 2.2 de `#file:docs/04_SPEC_FASE2_POS_KDS.md` en `apps/server`: CRUD de órdenes (`MESA`, `PARA_LLEVAR`, `DELIVERY`), venta libre auditada, rondas incrementales, unir/cambiar mesas, y endpoints de modificación/anulación con validación de estado KDS (`PENDIENTE` libre con motivo; `EN_PREPARACION`/`LISTO` exige PIN Admin). Verifica con `pnpm typecheck`."*

3. **Prompt 3 (Socket.IO LAN + Endpoint IP/QR):**
   > *"Implementa el Sub-módulo 2.3 de `#file:docs/04_SPEC_FASE2_POS_KDS.md` en `apps/server`: integra Socket.IO con los eventos definidos (`kds:new-round`, `kds:round-modified`, `kds:item-cancelled`, `kds:table-moved`, `kds:status-changed`, `salon:updated`, `catalog:availability-changed`) y el endpoint `GET /api/network/info` para obtener la IP LAN."*

4. **Prompt 4 (Frontend POS Táctil + Modal QR + Impresión Windows):**
   > *"Implementa el Sub-módulo 2.4 y la parte de Caja del Sub-módulo 2.6 de `#file:docs/04_SPEC_FASE2_POS_KDS.md` en `apps/web-pos`: tablero vivo de mesas (1.er Piso, Mezanine, Para Llevar, Delivery), toma de pedido táctil con combos, chips, `+ Pedido Manual`, rondas, unir/cambiar mesas, modificar/anular con `<SupervisorPinModal />`, modal QR de conexión a Cocina e impresión de comanda con `@media print`."*

5. **Prompt 5 (Frontend KDS Mobile-First para Redmi Note 14 Pro+):**
   > *"Implementa el Sub-módulo 2.5 y la impresión de Cocina del Sub-módulo 2.6 de `#file:docs/04_SPEC_FASE2_POS_KDS.md` en `apps/web-pos` (ruta `/cocina`): diseño Mobile-First, botón de inicio de turno con timbre local (Web Audio API / mp3), vibración y Wake Lock con fallback HTTP, tarjetas FIFO con cronómetro, alertas `PEDIDO MODIFICADO` (`Antes → Después`), resumen consolidado de platos, acceso rápido a `Agotado Hoy (86)` y banner de reconexión. Verifica todos los criterios de la sección 7."*