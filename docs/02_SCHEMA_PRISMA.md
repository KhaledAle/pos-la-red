# Esquema de Base de Datos PostgreSQL (Prisma ORM) y Seed Inicial

Copia el siguiente esquema en `prisma/schema.prisma`. Ya incluye las tablas de Fase 1, Fase 2, Fase 3 y los campos preparados para NubeFact (Fase 5) para evitar migraciones destructivas en el futuro.

## 1. Archivo `prisma/schema.prisma`

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ==================== ENUMS ====================

enum ModoFacturacion {
  INACTIVO
  DEMO
  PRODUCCION
}

enum RolCodigo {
  ADMIN
  MOZO_CAJERO
  COCINA
  MOZO
  CAJERO
}

enum FormaMesa {
  CUADRADA
  RECTANGULAR
  CIRCULAR
}

enum EstadoMesa {
  LIBRE
  OCUPADA
  PRECUENTA
  LISTO_COCINA
  LIMPIEZA
}

enum TipoElementoMapa {
  ESCALERA
  BARRA
  PUERTA
  COCINA
  BANO
  PARED
}

enum DestinoKds {
  COCINA
  BARRA_CAJA
  NINGUNO
}

enum TipoControlInventario {
  DISPONIBILIDAD
  STOCK_UNITARIO
}

enum TipoOrden {
  MESA
  PARA_LLEVAR
  DELIVERY
}

enum EstadoOrden {
  ABIERTA
  PRECUENTA
  PAGADA
  ANULADA
}

enum EstadoKds {
  PENDIENTE
  EN_PREPARACION
  LISTO
  ENTREGADO
}

enum EstadoItemOrden {
  ACTIVO
  MODIFICADO
  ANULADO
}

enum TipoDocumentoVenta {
  NOTA_VENTA
  BOLETA
  FACTURA
  NOTA_CREDITO
}

enum MetodoPago {
  EFECTIVO
  YAPE
  PLIN
  VISA
  MASTERCARD
  TRANSFERENCIA
}

enum TipoMovimientoCaja {
  INGRESO
  EGRESO
}

enum TipoMovimientoInventario {
  ENTRADA
  VENTA
  ANULACION
  AJUSTE
}

// ==================== ORGANIZACIÓN Y SEDES ====================

model OrganizacionConfig {
  id                  Int             @id @default(1)
  nombreComercial     String          @default("Restaurant - Marisquería LA RED")
  eslogan             String          @default("Sólo para conocedores")
  titularAdmin        String          @default("Jesús Janampa Guzmán")
  razonSocial         String?
  ruc                 String?
  direccion           String          @default("Av. Coronel Santivañez N.° 1925, San Carlos - Huancayo")
  telefono            String          @default("936335981")
  logoPath            String?         @default("/logo-la-red.jpeg")
  pieTicket           String          @default("¡Gracias por su preferencia! Síguenos en @lared_marisqueria")
  modoFacturacion     ModoFacturacion @default(INACTIVO)
  nubefactUrl         String?
  nubefactTokenEnc    String?
  tasaIgv             Decimal         @default(0.18) @db.Decimal(5, 4)
  preciosIncluyenIgv  Boolean         @default(true)
  serieNotaVenta      String          @default("NV01")
  serieBoleta         String          @default("B001")
  serieFactura        String          @default("F001")
  rutaBackupDrive     String          @default("C:\\Backups_LaRed_Drive")
  correoBackup        String          @default("lared.marisqueria.hyo@gmail.com")
  onboardingCompleto  Boolean         @default(false)
  updatedAt           DateTime        @updatedAt
}

model Sede {
  id        Int      @id @default(autoincrement())
  nombre    String
  direccion String
  activo    Boolean  @default(true)
  pisos     Piso[]
  createdAt DateTime @default(now())
}

model Piso {
  id            Int            @id @default(autoincrement())
  sedeId        Int
  sede          Sede           @relation(fields: [sedeId], references: [id])
  nombre        String
  anchoGrid     Int            @default(12)
  altoGrid      Int            @default(8)
  orden         Int            @default(1)
  activo        Boolean        @default(true)
  mesas         Mesa[]
  elementosMapa ElementoMapa[]
}

model Mesa {
  id               Int          @id @default(autoincrement())
  pisoId           Int
  piso             Piso         @relation(fields: [pisoId], references: [id])
  codigo           String       // Ej: "M1", "M2"
  capacidad        Int          @default(4)
  forma            FormaMesa    @default(CUADRADA)
  posX             Int          @default(0)
  posY             Int          @default(0)
  ancho            Int          @default(2)
  alto             Int          @default(2)
  estado           EstadoMesa   @default(LIBRE)
  activo           Boolean      @default(true)
  ordenesPrincipal Orden[]      @relation("MesaPrincipal")
  ordenesUnidas    OrdenMesa[]
}

model ElementoMapa {
  id       Int              @id @default(autoincrement())
  pisoId   Int
  piso     Piso             @relation(fields: [pisoId], references: [id])
  tipo     TipoElementoMapa
  etiqueta String
  posX     Int              @default(0)
  posY     Int              @default(0)
  ancho    Int              @default(2)
  alto     Int              @default(1)
}

// ==================== SEGURIDAD Y RBAC ====================

model Rol {
  id          Int          @id @default(autoincrement())
  codigo      RolCodigo    @unique
  nombre      String
  descripcion String?
  activoF1    Boolean      @default(true)
  usuarios    Usuario[]
  permisos    RolPermiso[]
}

model Permiso {
  id          Int          @id @default(autoincrement())
  clave       String       @unique // Ej: "salon:ver", "carta:editar", "caja:cobrar"
  modulo      String
  descripcion String
  roles       RolPermiso[]
}

model RolPermiso {
  rolId     Int
  permisoId Int
  rol       Rol     @relation(fields: [rolId], references: [id], onDelete: Cascade)
  permiso   Permiso @relation(fields: [permisoId], references: [id], onDelete: Cascade)

  @@id([rolId, permisoId])
}

model Usuario {
  id                   Int                @id @default(autoincrement())
  nombre               String
  username             String             @unique
  passwordHash         String
  pinHash              String
  rolId                Int
  rol                  Rol                @relation(fields: [rolId], references: [id])
  activo               Boolean            @default(true)
  turnosCaja           TurnoCaja[]
  ordenes              Orden[]
  auditoriasOperador   AuditoriaEvento[]  @relation("AuditoriaOperador")
  auditoriasSupervisor AuditoriaEvento[]  @relation("AuditoriaSupervisor")
  createdAt            DateTime           @default(now())
}

// ==================== CARTA, COMBOS Y MODIFICADORES ====================

model Categoria {
  id         Int        @id @default(autoincrement())
  nombre     String     @unique
  destinoKds DestinoKds @default(COCINA)
  colorHex   String     @default("#1D6F8A")
  orden      Int        @default(1)
  activo     Boolean    @default(true)
  productos  Producto[]
}

model Producto {
  id                   Int                   @id @default(autoincrement())
  sku                  String                @unique
  nombre               String
  nombreCorto          String
  categoriaId          Int
  categoria            Categoria             @relation(fields: [categoriaId], references: [id])
  precioVenta          Decimal               @db.Decimal(10, 2)
  costoRef             Decimal               @default(0) @db.Decimal(10, 2)
  tipoControl          TipoControlInventario @default(DISPONIBILIDAD)
  destinoKds           DestinoKds            @default(COCINA)
  disponiblePorDefecto Boolean               @default(true)
  disponibleHoy        Boolean               @default(true)
  esCombo              Boolean               @default(false)
  stockActual          Int                   @default(0)
  stockMinimo          Int                   @default(0)
  activo               Boolean               @default(true)
  modificadores        ProductoModificador[]
  ordenDetalles        OrdenDetalle[]
  movimientosInv       MovimientoInventario[]
  createdAt            DateTime              @default(now())
  updatedAt            DateTime              @updatedAt
}

model GrupoModificador {
  id          Int                   @id @default(autoincrement())
  codigo      String                @unique // Ej: "ENTRADA_COMBO", "FONDO_C2"
  nombre      String
  minSel      Int                   @default(1)
  maxSel      Int                   @default(1)
  obligatorio Boolean               @default(true)
  opciones    OpcionModificador[]
  productos   ProductoModificador[]
}

model OpcionModificador {
  id          Int              @id @default(autoincrement())
  grupoId     Int
  grupo       GrupoModificador @relation(fields: [grupoId], references: [id], onDelete: Cascade)
  nombre      String
  precioExtra Decimal          @default(0) @db.Decimal(10, 2)
  activo      Boolean          @default(true)
}

model ProductoModificador {
  productoId Int
  grupoId    Int
  orden      Int              @default(1)
  producto   Producto         @relation(fields: [productoId], references: [id], onDelete: Cascade)
  grupo      GrupoModificador @relation(fields: [grupoId], references: [id], onDelete: Cascade)

  @@id([productoId, grupoId])
}

model ChipNotaRapida {
  id     Int     @id @default(autoincrement())
  texto  String  @unique
  orden  Int     @default(1)
  activo Boolean @default(true)
}

// ==================== OPERACIÓN POS, KDS Y CAJA (FASE 2 & 3) ====================

model TurnoCaja {
  id                Int              @id @default(autoincrement())
  usuarioId         Int
  usuario           Usuario          @relation(fields: [usuarioId], references: [id])
  fechaApertura     DateTime         @default(now())
  montoInicial      Decimal          @db.Decimal(10, 2)
  fechaCierre       DateTime?
  efectivoEsperado  Decimal?         @db.Decimal(10, 2)
  efectivoDeclarado Decimal?         @db.Decimal(10, 2)
  yapeTotal         Decimal          @default(0) @db.Decimal(10, 2)
  plinTotal         Decimal          @default(0) @db.Decimal(10, 2)
  tarjetaTotal      Decimal          @default(0) @db.Decimal(10, 2)
  diferencia        Decimal?         @db.Decimal(10, 2)
  estado            String           @default("ABIERTO") // ABIERTO | CERRADO
  movimientos       MovimientoCaja[]
  ordenes           Orden[]
  ventas            VentaDocumento[]
}

model MovimientoCaja {
  id        Int                @id @default(autoincrement())
  turnoId   Int
  turno     TurnoCaja          @relation(fields: [turnoId], references: [id])
  tipo      TipoMovimientoCaja
  monto     Decimal            @db.Decimal(10, 2)
  concepto  String
  createdAt DateTime           @default(now())
}

model Orden {
  id                Int              @id @default(autoincrement())
  codigoCorto       String           @unique // Ej: "ORD-0001"
  tipo              TipoOrden        @default(MESA)
  mesaPrincipalId   Int?
  mesaPrincipal     Mesa?            @relation("MesaPrincipal", fields: [mesaPrincipalId], references: [id])
  usuarioId         Int
  usuario           Usuario          @relation(fields: [usuarioId], references: [id])
  turnoId           Int?
  turno             TurnoCaja?       @relation(fields: [turnoId], references: [id])
  estado            EstadoOrden      @default(ABIERTA)
  clienteNombre     String?
  clienteTel        String?
  direccionDelivery String?
  costoEnvase       Decimal          @default(0) @db.Decimal(10, 2)
  costoEnvaseExtra  Decimal          @default(0) @db.Decimal(10, 2)
  costoDelivery     Decimal          @default(0) @db.Decimal(10, 2)
  descuentoMonto    Decimal          @default(0) @db.Decimal(10, 2)
  total             Decimal          @default(0) @db.Decimal(10, 2)
  version           Int              @default(1)
  mesasUnidas       OrdenMesa[]
  rondas            OrdenRonda[]
  detalles          OrdenDetalle[]
  ventas            VentaDocumento[]
  createdAt         DateTime         @default(now())
  updatedAt         DateTime         @updatedAt
}

model OrdenMesa {
  ordenId Int
  mesaId  Int
  orden   Orden @relation(fields: [ordenId], references: [id], onDelete: Cascade)
  mesa    Mesa  @relation(fields: [mesaId], references: [id])

  @@id([ordenId, mesaId])
}

model OrdenRonda {
  id               Int            @id @default(autoincrement())
  ordenId          Int
  orden            Orden          @relation(fields: [ordenId], references: [id], onDelete: Cascade)
  nroRonda         Int
  estadoKds        EstadoKds      @default(PENDIENTE)
  alertaModificado Boolean        @default(false)
  enviadoAt        DateTime       @default(now())
  listoAt          DateTime?
  detalles         OrdenDetalle[]
}

model OrdenDetalle {
  id                  Int             @id @default(autoincrement())
  ordenId             Int
  orden               Orden           @relation(fields: [ordenId], references: [id], onDelete: Cascade)
  rondaId             Int?
  ronda               OrdenRonda?     @relation(fields: [rondaId], references: [id])
  productoId          Int?
  producto            Producto?       @relation(fields: [productoId], references: [id])
  esPersonalizado     Boolean         @default(false)
  nombrePersonalizado String?
  enviarAKds          Boolean         @default(true)
  cantidad            Int             @default(1)
  precioUnitSnap      Decimal         @db.Decimal(10, 2)
  modificadoresJson   Json?
  notaCocina          String?
  estadoItem          EstadoItemOrden @default(ACTIVO)
  reemplazadoDeJson   Json?
  createdAt           DateTime        @default(now())
}

model VentaDocumento {
  id               Int                @id @default(autoincrement())
  ordenId          Int
  orden            Orden              @relation(fields: [ordenId], references: [id])
  turnoId          Int
  turno            TurnoCaja          @relation(fields: [turnoId], references: [id])
  tipoDoc          TipoDocumentoVenta @default(NOTA_VENTA)
  serie            String
  correlativo      Int
  clienteTipoDoc   String?
  clienteNumDoc    String?
  clienteNombre    String?
  subtotal         Decimal            @db.Decimal(10, 2)
  igv              Decimal            @db.Decimal(10, 2)
  total            Decimal            @db.Decimal(10, 2)
  estadoSunat      String             @default("NO_APLICA") // NO_APLICA | PENDIENTE_ENVIO | ACEPTADO | ANULADO
  nubefactPayload  Json?
  nubefactResponse Json?
  motivoAnulacion  String?
  pagos            Pago[]
  createdAt        DateTime           @default(now())

  @@unique([serie, correlativo])
}

model Pago {
  id           Int            @id @default(autoincrement())
  ventaId      Int
  venta        VentaDocumento @relation(fields: [ventaId], references: [id], onDelete: Cascade)
  metodo       MetodoPago
  monto        Decimal        @db.Decimal(10, 2)
  recibido     Decimal?       @db.Decimal(10, 2)
  vuelto       Decimal?       @db.Decimal(10, 2)
  nroOperacion String?
  createdAt    DateTime       @default(now())
}

// ==================== INVENTARIO BEBIDAS Y AUDITORÍA ====================

model Proveedor {
  id          Int      @id @default(autoincrement())
  ruc         String?  @unique
  razonSocial String
  contacto    String?
  telefono    String?
  activo      Boolean  @default(true)
}

model MovimientoInventario {
  id           Int                      @id @default(autoincrement())
  productoId   Int
  producto     Producto                 @relation(fields: [productoId], references: [id])
  tipo         TipoMovimientoInventario
  cantidad     Int
  stockAntes   Int
  stockDespues Int
  referencia   String?
  createdAt    DateTime                 @default(now())
}

model AuditoriaEvento {
  id           Int      @id @default(autoincrement())
  usuarioId    Int
  usuario      Usuario  @relation("AuditoriaOperador", fields: [usuarioId], references: [id])
  supervisorId Int?
  supervisor   Usuario? @relation("AuditoriaSupervisor", fields: [supervisorId], references: [id])
  accion       String   // Ej: "ANULAR_ITEM", "MODIFICAR_ITEM", "VENTA_LIBRE", "DESCUENTO"
  entidad      String
  detalleJson  Json?
  motivo       String?
  createdAt    DateTime @default(now())
}
```

## 2. Especificación del Seed Inicial (`prisma/seed.ts`)

El script `prisma/seed.ts` debe ser **idempotente** (`upsert`) y cargar automáticamente:
1. **Organización:** Registro único en `OrganizacionConfig` con los datos oficiales de Marisquería La Red.
2. **Sede, Pisos y Mesas Semilla:**
   - Sede principal: `"Sede San Carlos — Huancayo"`.
   - `1.er Piso` (orden 1): 4 mesas (`M1` a `M4`) + elementos de referencia (`PUERTA`, `BARRA`, `ESCALERA`).
   - `Mezanine` (orden 2): 6 mesas (`M5` a `M10`) + elemento de referencia (`ESCALERA`).
3. **Roles y Permisos RBAC:** Crear los 5 roles (`ADMIN`, `MOZO_CAJERO`, `COCINA`, `MOZO`, `CAJERO`) y asignar sus permisos según la matriz v3.0.
4. **Usuarios iniciales de prueba (con PIN hasheado):**
   - `admin` (Rol `ADMIN`, password `admin123`, PIN `1234`, nombre `Jesús Janampa Guzmán`).
   - `caja1` (Rol `MOZO_CAJERO`, password `caja123`, PIN `2222`, nombre `Mozo / Cajero 1`).
   - `cocina1` (Rol `COCINA`, password `cocina123`, PIN `3333`, nombre `Cocina Principal`).
5. **Grupos Modificadores:**
   - `ENTRADA_COMBO` ("Elige tu Entrada", obligatorio 1): `Ceviche`, `Chilcano`, `Leche de Tigre` (`precioExtra: 0`).
   - `FONDO_C2` ("Elige tu Fondo Combo 2", obligatorio 1): `Arroz con Mariscos`, `Chaufa de Mariscos` (`precioExtra: 0`).
6. **Chips Táctiles Rápidos:** `+ Ají`, `Sin Ají`, `Poco Picante`, `+ Cebolla`, `Sin Cebolla`, `Sin Cebollita China`, `Con Pota / Chicharrón de Pota`, `Sin Culantro`, `Para Llevar`, `+ Cancha/Chifle`.
7. **Carga de los 78 Productos:** Leer `prisma/data/Productos_Marisqueria_La_Red_Seed_v2.csv`, crear las 16 categorías con colores de la paleta La Red, insertar los 78 productos respetando `disponiblePorDefecto` (los 9 platos estacionales inician en `disponibleHoy = false`), y vincular `ENTRADA_COMBO` y `FONDO_C2` según la columna `grupos_modificadores`.