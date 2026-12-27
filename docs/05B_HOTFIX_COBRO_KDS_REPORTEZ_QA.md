# 05B — Hotfix Post-Fase 3: KDS en Rol Cocina, Flujo de Cobro, Reporte Z Profesional, Bloqueo sin Caja y QA Integral

> **Propósito:** Corregir los 5 defectos detectados en pruebas reales del `.exe` de **POS La Red**, incorporar la regla de bloqueo de pedidos sin turno de caja abierto y ejecutar la suite de verificación integral pendiente antes de pasar a Marcha Blanca (Fase 4).
> **Base de referencia:** `Plan_Proyecto_SRS_POS_La_Red-v3.docx`, `docs/04_SPEC_FASE2_POS_KDS.md`, `docs/05_SPEC_FASE3_CAJA_BUILD.md`.

---

## 1. Corrección Crítica: Acceso a Comandas (KDS) en el Rol `COCINA`

### Problema detectado
El rol `COCINA` tiene activos los permisos `Ver comandas de cocina` y `Avanzar el estado de las comandas`, pero al iniciar sesión o cambiar por PIN a un usuario de Cocina dentro de la app de escritorio, el Sidebar solo muestra **Inicio** y **Carta y disponibilidad**; no existe forma de abrir la vista de comandas enviadas.

### Requisitos de corrección
1. **Ítem en Sidebar y navegación interna:**
   - Agregar la entrada **"Cocina (KDS)"** en el menú lateral (`Sidebar`) para todo usuario cuyo rol tenga el permiso `kds:view` (`Ver comandas de cocina`), incluyendo **Cocina** y **Administrador**.
   - Agregar también un botón de acceso directo destacado **"Abrir Comandas de Cocina (KDS)"** en la vista **Inicio** para el rol Cocina.
2. **Redirección inteligente al entrar como Cocina:**
   - Al iniciar sesión o cambiar por PIN a un usuario con rol `COCINA`, redirigir por defecto a la vista de comandas KDS (manteniendo acceso a *Inicio* y *Carta y disponibilidad* en el Sidebar para marcar platos agotados `86`).
3. **Verificación de recepción en tiempo real:**
   - Confirmar que al pulsar **"Enviar a Cocina"** desde `POS y pedidos`, las rondas creadas se carguen inmediatamente al abrir la vista KDS tanto desde `/cocina` (navegador móvil Wi-Fi) como desde la app de escritorio (al cambiar de usuario por PIN).
   - Al montar el componente KDS, debe ejecutar siempre un `GET` inicial de rondas activas (`PENDIENTE`, `EN_PREPARACION`, `LISTO`) antes/además de suscribirse a Socket.IO, para que nunca salga vacío tras un cambio de sesión por PIN.

---

## 2. Regla de Negocio Nueva: Bloquear Pedidos si la Caja está Cerrada

### Regla obligatoria (Backend + Frontend)
No se debe permitir abrir pedidos en mesas, ni crear pedidos **Para Llevar** o **Delivery**, si no existe un turno de caja en estado `ABIERTO`.

### Implementación requerida
1. **Validación estricta en Backend (`apps/server`):**
   - En los endpoints de creación de órdenes (`POST /api/orders` y creación/envío de nuevas comandas en mesa nueva), consultar si existe un `TurnoCaja` activo (`estado === 'ABIERTO'`).
   - Si no existe turno abierto, responder con HTTP **`409 Conflict`** y código/mensaje claro:
     `{ code: "CAJA_CERRADA", message: "Debes abrir un turno de caja antes de registrar pedidos." }`.
2. **Bloqueo claro en Frontend (`POS y pedidos` y tablero de mesas):**
   - Si no hay turno de caja abierto, mostrar un banner destacado en la parte superior del tablero de salón:
     **"Caja cerrada — Abre un turno de caja para tomar pedidos en mesas, para llevar o delivery."** con un botón directo **"Abrir caja ahora"** (visible si el rol tiene permiso de caja).
   - Deshabilitar el inicio de nuevas órdenes en mesas libres y en las pestañas *Para Llevar* y *Delivery* hasta que la caja esté abierta (las mesas que ya tuvieran una orden abierta por alguna razón excepcional sí deben poder consultarse/cerrarse).

---

## 3. Rediseño y Corrección del Modal de Cobro y División de Cuenta

### Problemas detectados en pruebas reales
1. Al agregar **+ Envase / Táper Extra** o aplicar un **Descuento con PIN**, el `Total` de la orden cambia, pero el campo `Monto` del medio de pago (EFECTIVO) se queda congelado en el precio original.
2. Debido a ese congelamiento, el **Vuelto** se calcula mal (`Recibido - MontoCongelado` en lugar de `Recibido - TotalReal`) y el botón **"Cobrar y emitir Nota de Venta"** queda bloqueado hasta que el cajero agrega artificialmente un 2.º medio de pago.
3. El campo `Monto` del único medio de pago no debería ser editable a mano para rebajar el total (cualquier rebaja debe hacerse exclusivamente mediante **Descuento/Cortesía con PIN Admin**).
4. En **División por ítems**, los inputs de cantidad/selección se ven como cajas oscuras vacías sin contraste ni claridad, y todo el modal está apilado en una sola columna difícil de usar en pantalla táctil.

### Especificación corregida del Modal de Cobro

#### A. Estructura limpia y táctil (sin confusión visual)
1. **Resumen financiero fijo arriba (siempre visible):**
   - `Subtotal platos` + `Envases / Tápers extra` − `Descuento autorizado` = **`TOTAL A COBRAR (S/ XX.XX)`** (o `Total de esta parte` si está dividiendo).
   - Si se agrega un **+ Envase / Táper Extra** (con botón rápido `S/ 1.00`, `S/ 2.00` o monto manual) o se autoriza un **Descuento con PIN**, este resumen y el monto a cobrar se recalculan **inmediatamente**.
2. **Selector de modo de cobro en 3 pestañas claras:**
   - **`Cuenta completa`** *(seleccionada por defecto — oculta las secciones de división para cobrar rápido en 2 toques)*.
   - **`Dividir por ítems`**.
   - **`Partes iguales`**.

#### B. Rediseño de `Dividir por ítems`
- Cada ítem pendiente de la orden se muestra en una tarjeta/fila legible de alto contraste con:
  - **Nombre del plato** + **Precio unitario** (`S/ 35.00`) + indicador **`Pendientes: X`**.
  - **Controles táctiles grandes (`44×44 px`):**
    - Si `pendientes === 1`: un checkbox/toggle grande y visible (`[✓] Pagar este plato`) con contraste claro (borde brillante y check blanco/esmeralda al activar).
    - Si `pendientes > 1`: selector stepper táctil **`[ - ]  0  [ + ]`** con número grande y legible (texto blanco en modo noche / azul marino en modo día).
- Debajo de la lista, barra de resumen en tiempo real:
  **"Seleccionado para esta Nota de Venta: S/ XX.XX (quedarán S/ YY.YY pendientes en la mesa)"**.

#### C. Reglas exactas de Pagos Mixtos, Monto, Recibido y Vuelto
1. **Con 1 solo medio de pago (caso más frecuente):**
   - El campo **`Monto`** es **de solo lectura (`readOnly`)** y **siempre está sincronizado automáticamente con el `Total a cobrar` actual** (incluyendo envases extra y descuentos). El cajero **NO** puede editarlo manualmente para cobrar menos.
   - Si el medio es **`EFECTIVO`**:
     - El campo **`Recibido`** inicia igual al `Total a cobrar` (o se edita con los botones táctiles `S/ 10`, `S/ 20`, `S/ 50`, `S/ 100`, `S/ 200`, `Monto exacto`, o teclado).
     - Al cambiar el `Total a cobrar` (por ejemplo al agregar un táper extra o un descuento), `Monto` se actualiza al nuevo total automáticamente; si `Recibido` no había sido editado manualmente por el usuario (o se pulsa `Monto exacto`), se sincroniza también al nuevo total. Si el usuario ya había escrito un billete (ej. `S/ 200`), se mantiene `200` y el vuelto se recalcula sobre el **nuevo total real**.
     - **Fórmula obligatoria de vuelto:** `vuelto = Math.max(0, round2(recibido - montoEfectivo))`.
   - Si el medio es digital/tarjeta (`YAPE`, `PLIN`, `VISA`, `MASTERCARD`, `TRANSFERENCIA`):
     - `Monto` = `Total a cobrar` (solo lectura), sin campo `Recibido` ni vuelto; se muestra el campo opcional `Operación / titular`.
2. **Con 2 o más medios de pago (Pago Mixto):**
   - Al pulsar **`Agregar medio de pago`**, se agrega una nueva fila (por ejemplo `YAPE`).
   - Los campos `Monto` de los medios pasan a ser editables **solo para repartir el total**, pero con autocompletado inteligente: al editar el monto de una fila, el sistema sugiere/actualiza el saldo restante en la otra fila (o muestra un botón rápido **"Completar saldo (S/ X.XX)"**).
   - Al agregar un **táper extra** o aplicar un **descuento** mientras hay pagos mixtos, el saldo faltante o excedente se muestra con claridad y se ofrece un clic para ajustar la última fila automáticamente.
3. **Validación estricta del botón `Cobrar y emitir Nota de Venta`:**
   - **Habilitado** únicamente cuando:
     1. `Total a cobrar > 0` (salvo cortesía 100% autorizada con PIN Admin).
     2. `Math.abs(sumaMontosAplicados - totalACobrar) < 0.01`.
     3. Para cualquier fila en `EFECTIVO`: `recibido >= montoEfectivo`.
   - **Deshabilitado** con mensaje explícito y legible en alerta roja/ámbar cuando no se cumple:
     - Si falta cubrir en efectivo: `"El monto recibido (S/ X.XX) no cubre el monto en efectivo a cobrar (S/ Y.YY). Faltan S/ Z.ZZ."`
     - Si los pagos mixtos no cuadran con el total: `"La suma de medios de pago (S/ X.XX) debe coincidir exactamente con el total a cobrar (S/ Y.YY). Diferencia: S/ Z.ZZ."`

---

## 4. Rediseño del Reporte Z (Cierre de Caja en PDF / Impresión)

### Problema detectado
Actualmente el PDF descargado (`reporte 1.pdf`) imprime claves técnicas en `camelCase` (`ventasTotales`, `efectivoEsperado`, `itemsVentaLibre`) y un objeto JSON crudo en la línea de pagos (`{"EFECTIVO":"0","YAPE":"0",...}`).

### Formato profesional requerido para Reporte Z (PDF e Impresión)
Generar el Reporte Z como un documento limpio con identidad visual de **Marisquería La Red** (`#0C3359` Azul Marino, `#1D6F8A` Azul Océano, tipografía legible, montos formateados siempre como **`S/ 0.00`** y cero texto técnico/JSON):

1. **Encabezado corporativo:**
   - **RESTAURANT - MARISQUERÍA "LA RED"** — *Sólo para conocedores*
   - Dirección: *Av. Coronel Santivañez N.° 1925, San Carlos - Huancayo*
   - Título destacado: **CIERRE DE CAJA — REPORTE Z**
   - Metadatos en grilla de 2 columnas: `Turno N.°`, `Responsable de caja`, `Apertura (fecha y hora)`, `Cierre (fecha y hora)`.
2. **Bloque 1 — Resumen de Ventas del Turno (tabla 2 columnas):**
   - Notas de Venta emitidas (cantidad y monto `S/ ...`)
   - Descuentos y cortesías aplicados (`S/ ...`)
   - Ventas anuladas (cantidad y monto `S/ ...`)
   - **Total Ventas Netas del Turno (`S/ ...`)**
3. **Bloque 2 — Desglose por Medio de Pago (tabla limpia, nunca JSON):**
   - Columnas: `Medio de Pago` | `Monto (S/)`
   - Filas legibles: `Efectivo`, `Yape`, `Plin`, `Tarjeta Visa`, `Tarjeta Mastercard`, `Transferencia` + fila final **Total Cobrado**.
4. **Bloque 3 — Arqueo de Efectivo en Caja Física:**
   - (+) Fondo inicial de apertura
   - (+) Cobros en efectivo
   - (+) Ingresos de caja chica
   - (−) Egresos de caja chica
   - **(=) Efectivo esperado en caja**
   - **Efectivo contado / declarado**
   - **Diferencia de arqueo** (etiqueta semántica clara: **`CUADRADO (S/ 0.00)`**, **`SOBRANTE (+S/ X.XX)`** o **`FALTANTE (-S/ X.XX)`**).
5. **Bloque 4 — Movimientos de Caja Chica (si existen):**
   - Tabla con `Hora`, `Tipo (Ingreso/Egreso)`, `Concepto` y `Monto (S/)`.
   - *Validación operativa adicional:* Al registrar un egreso de caja chica cuyo monto deje el efectivo esperado en negativo (`< 0`), mostrar una advertencia de confirmación clara al operador antes de guardar.
6. **Bloque 5 — Control de Auditoría del Turno:**
   - Ítems de Venta Libre / Fuera de Carta (cantidad y total `S/`)
   - Modificaciones y anulaciones de platos en Cocina (cantidad)
   - Envases / Tápers Extra cobrados (cantidad y total `S/`)
7. **Pie de firmas:**
   - Dos líneas de firma: `Firma Cajero / Operador` y `V.° B.° Administración (Jesús Janampa Guzmán)`.

---

## 5. Suite de Verificación Integral Pendiente (QA End-to-End)

Antes de cerrar este hotfix y recompilar el instalador `.exe`, Copilot debe ejecutar (y reportar con evidencia real) una **prueba integral automatizada contra PostgreSQL** (creando datos temporales y limpiándolos al final para dejar la BD limpia) que verifique de principio a fin:

1. **Bloqueo sin caja abierta:** Intentar crear una orden con la caja cerrada → debe responder `409 CAJA_CERRADA`.
2. **Apertura de turno:** Abrir caja con fondo inicial `S/ 100.00` y comprobar que los 9 platos estacionales reinician en `disponibleHoy = false`.
3. **Flujo POS → KDS Cocina:** Crear orden en mesa con:
   - 1× `Combo 2` (Entrada `Ceviche` + Fondo `Arroz con Mariscos`),
   - 1× `Gaseosa Personal` (`STOCK_UNITARIO`, tomando nota de su stock inicial),
   - 1× `Ítem Personalizado / Venta Libre` (`Fuente Especial`, `S/ 45.00`).
   - Enviar a Cocina y confirmar que el usuario con rol `COCINA` recibe la ronda activa en el endpoint/vista KDS.
4. **Modificación y anulación con reglas de estado:**
   - Modificar un plato mientras la ronda está en `PENDIENTE` (sin PIN Admin, con motivo) → éxito + auditoría.
   - Pasar la ronda a `EN_PREPARACION` → intentar anular sin PIN Admin (debe rechazarse `403`) → anular con PIN Admin válido → éxito + auditoría.
5. **Cobro con táper extra, descuento y pagos mixtos:**
   - Agregar `Envase / Táper Extra` (`S/ 2.00`), aplicar descuento con PIN Admin y verificar que el total neto, el monto aplicado, el vuelto en efectivo y el cobro mixto (`EFECTIVO` + `YAPE`) cuadren al centavo.
   - Emitir Nota de Venta correlativa y verificar que la mesa quede `LIBRE` y el stock de `Gaseosa Personal` disminuya en `1`.
6. **Anulación de Nota de Venta:**
   - Anular una venta emitida que contenía bebida embotellada (con PIN Admin y motivo) y verificar que el stock se revierte en `+1` y queda registro en `auditoria_eventos`.
7. **Caja chica, Arqueo Z y PDF Reporte Z:**
   - Registrar un egreso de caja chica (`S/ 10.00`, *"Compra de hielo"*), ejecutar el **Cierre Z**, comprobar que el cuadre matemático de `efectivoEsperado` es exacto y generar el PDF del Reporte Z verificando que **NO contiene claves `camelCase` ni JSON crudo (`{"EFECTIVO"`)**.
8. **Backup `pg_dump`:**
   - Ejecutar el servicio de backup real, verificar que se crea el archivo `.sql.gz` con tamaño > 0 bytes y limpiar el archivo temporal de prueba.
9. **Build y verificación final:**
   - Ejecutar `tsc --noEmit`, `pnpm build` y recompilar el instalador `.exe` (`pnpm build:exe`) verificando el arranque limpio.

---

## 6. Prompts Recomendados para GitHub Copilot (en orden)

### Prompt 1 — KDS en Rol Cocina + Bloqueo sin Caja Abierta
> *"Lee `#file:docs/05B_HOTFIX_COBRO_KDS_REPORTEZ_QA.md` secciones 1 y 2. Implementa: (1) acceso al módulo Cocina (KDS) en el Sidebar e Inicio para roles con permiso `Ver comandas de cocina`, redirección por defecto para el rol `COCINA` y carga inicial garantizada de rondas activas al montar la vista; (2) bloqueo estricto en backend (`409 CAJA_CERRADA`) y en la UI de mesas/Para Llevar/Delivery para impedir crear pedidos si no hay turno de caja abierto, mostrando un banner con botón para abrir caja. Valida con `tsc --noEmit`."*

### Prompt 2 — Corrección Total del Modal de Cobro y División por Ítems
> *"Lee `#file:docs/05B_HOTFIX_COBRO_KDS_REPORTEZ_QA.md` sección 3. Corrige el modal de cobro para que: (1) el `Monto` con 1 medio de pago sea solo lectura y siempre sincronizado al Total real al sumar tápers extra o aplicar descuentos; (2) el vuelto en efectivo se calcule siempre sobre el monto real actualizado y el botón Cobrar se bloquee con mensaje claro solo cuando falte dinero o no cuadren los pagos mixtos; (3) se separen las pestañas `Cuenta completa`, `Dividir por ítems` y `Partes iguales`, corrigiendo el diseño visual y controles táctiles de División por ítems. Valida con `tsc --noEmit`."*

### Prompt 3 — Reporte Z Profesional (PDF/Impresión) + QA Integral + Rebuild `.exe`
> *"Lee `#file:docs/05B_HOTFIX_COBRO_KDS_REPORTEZ_QA.md` secciones 4 y 5. Rediseña el PDF e impresión del Cierre de Caja (Reporte Z) con tablas limpias en español, identidad visual de Marisquería La Red, moneda `S/ 0.00`, desglose tabular por medio de pago (sin JSON crudo ni camelCase) y bloque de firmas. Luego ejecuta la suite completa de verificación integral de la sección 5 (cobro mixto, envase extra, anulación con reversión de stock, cierre Z, verificación del PDF y backup `pg_dump`), limpia los datos de prueba y recompila el instalador `.exe`."*
