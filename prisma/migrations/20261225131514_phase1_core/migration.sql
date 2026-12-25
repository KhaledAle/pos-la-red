-- CreateEnum
CREATE TYPE "ModoFacturacion" AS ENUM ('INACTIVO', 'DEMO', 'PRODUCCION');

-- CreateEnum
CREATE TYPE "RolCodigo" AS ENUM ('ADMIN', 'MOZO_CAJERO', 'COCINA', 'MOZO', 'CAJERO');

-- CreateEnum
CREATE TYPE "FormaMesa" AS ENUM ('CUADRADA', 'RECTANGULAR', 'CIRCULAR');

-- CreateEnum
CREATE TYPE "EstadoMesa" AS ENUM ('LIBRE', 'OCUPADA', 'PRECUENTA', 'LISTO_COCINA', 'LIMPIEZA');

-- CreateEnum
CREATE TYPE "TipoElementoMapa" AS ENUM ('ESCALERA', 'BARRA', 'PUERTA', 'COCINA', 'BANO', 'PARED');

-- CreateEnum
CREATE TYPE "DestinoKds" AS ENUM ('COCINA', 'BARRA_CAJA', 'NINGUNO');

-- CreateEnum
CREATE TYPE "TipoControlInventario" AS ENUM ('DISPONIBILIDAD', 'STOCK_UNITARIO');

-- CreateEnum
CREATE TYPE "TipoOrden" AS ENUM ('MESA', 'PARA_LLEVAR', 'DELIVERY');

-- CreateEnum
CREATE TYPE "EstadoOrden" AS ENUM ('ABIERTA', 'PRECUENTA', 'PAGADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "EstadoKds" AS ENUM ('PENDIENTE', 'EN_PREPARACION', 'LISTO', 'ENTREGADO');

-- CreateEnum
CREATE TYPE "EstadoItemOrden" AS ENUM ('ACTIVO', 'MODIFICADO', 'ANULADO');

-- CreateEnum
CREATE TYPE "TipoDocumentoVenta" AS ENUM ('NOTA_VENTA', 'BOLETA', 'FACTURA', 'NOTA_CREDITO');

-- CreateEnum
CREATE TYPE "MetodoPago" AS ENUM ('EFECTIVO', 'YAPE', 'PLIN', 'VISA', 'MASTERCARD', 'TRANSFERENCIA');

-- CreateEnum
CREATE TYPE "TipoMovimientoCaja" AS ENUM ('INGRESO', 'EGRESO');

-- CreateEnum
CREATE TYPE "TipoMovimientoInventario" AS ENUM ('ENTRADA', 'VENTA', 'ANULACION', 'AJUSTE');

-- CreateTable
CREATE TABLE "OrganizacionConfig" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "nombreComercial" TEXT NOT NULL DEFAULT 'Restaurant - Marisquería LA RED',
    "eslogan" TEXT NOT NULL DEFAULT 'Sólo para conocedores',
    "titularAdmin" TEXT NOT NULL DEFAULT 'Jesús Janampa Guzmán',
    "razonSocial" TEXT,
    "ruc" TEXT,
    "direccion" TEXT NOT NULL DEFAULT 'Av. Coronel Santivañez N.° 1925, San Carlos - Huancayo',
    "telefono" TEXT NOT NULL DEFAULT '936335981',
    "logoPath" TEXT DEFAULT '/logo-la-red.jpeg',
    "pieTicket" TEXT NOT NULL DEFAULT '¡Gracias por su preferencia! Síguenos en @lared_marisqueria',
    "modoFacturacion" "ModoFacturacion" NOT NULL DEFAULT 'INACTIVO',
    "nubefactUrl" TEXT,
    "nubefactTokenEnc" TEXT,
    "tasaIgv" DECIMAL(5,4) NOT NULL DEFAULT 0.18,
    "preciosIncluyenIgv" BOOLEAN NOT NULL DEFAULT true,
    "serieNotaVenta" TEXT NOT NULL DEFAULT 'NV01',
    "serieBoleta" TEXT NOT NULL DEFAULT 'B001',
    "serieFactura" TEXT NOT NULL DEFAULT 'F001',
    "rutaBackupDrive" TEXT NOT NULL DEFAULT 'C:\Backups_LaRed_Drive',
    "correoBackup" TEXT NOT NULL DEFAULT 'lared.marisqueria.hyo@gmail.com',
    "onboardingCompleto" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizacionConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Sede" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "direccion" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Sede_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Piso" (
    "id" SERIAL NOT NULL,
    "sedeId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "anchoGrid" INTEGER NOT NULL DEFAULT 12,
    "altoGrid" INTEGER NOT NULL DEFAULT 8,
    "orden" INTEGER NOT NULL DEFAULT 1,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Piso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Mesa" (
    "id" SERIAL NOT NULL,
    "pisoId" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "capacidad" INTEGER NOT NULL DEFAULT 4,
    "forma" "FormaMesa" NOT NULL DEFAULT 'CUADRADA',
    "posX" INTEGER NOT NULL DEFAULT 0,
    "posY" INTEGER NOT NULL DEFAULT 0,
    "ancho" INTEGER NOT NULL DEFAULT 2,
    "alto" INTEGER NOT NULL DEFAULT 2,
    "estado" "EstadoMesa" NOT NULL DEFAULT 'LIBRE',
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Mesa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElementoMapa" (
    "id" SERIAL NOT NULL,
    "pisoId" INTEGER NOT NULL,
    "tipo" "TipoElementoMapa" NOT NULL,
    "etiqueta" TEXT NOT NULL,
    "posX" INTEGER NOT NULL DEFAULT 0,
    "posY" INTEGER NOT NULL DEFAULT 0,
    "ancho" INTEGER NOT NULL DEFAULT 2,
    "alto" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ElementoMapa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rol" (
    "id" SERIAL NOT NULL,
    "codigo" "RolCodigo" NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "activoF1" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Rol_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permiso" (
    "id" SERIAL NOT NULL,
    "clave" TEXT NOT NULL,
    "modulo" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,

    CONSTRAINT "Permiso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolPermiso" (
    "rolId" INTEGER NOT NULL,
    "permisoId" INTEGER NOT NULL,

    CONSTRAINT "RolPermiso_pkey" PRIMARY KEY ("rolId","permisoId")
);

-- CreateTable
CREATE TABLE "Usuario" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "pinHash" TEXT NOT NULL,
    "rolId" INTEGER NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Categoria" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "destinoKds" "DestinoKds" NOT NULL DEFAULT 'COCINA',
    "colorHex" TEXT NOT NULL DEFAULT '#1D6F8A',
    "orden" INTEGER NOT NULL DEFAULT 1,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Categoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Producto" (
    "id" SERIAL NOT NULL,
    "sku" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "nombreCorto" TEXT NOT NULL,
    "categoriaId" INTEGER NOT NULL,
    "precioVenta" DECIMAL(10,2) NOT NULL,
    "costoRef" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "tipoControl" "TipoControlInventario" NOT NULL DEFAULT 'DISPONIBILIDAD',
    "destinoKds" "DestinoKds" NOT NULL DEFAULT 'COCINA',
    "disponiblePorDefecto" BOOLEAN NOT NULL DEFAULT true,
    "disponibleHoy" BOOLEAN NOT NULL DEFAULT true,
    "esCombo" BOOLEAN NOT NULL DEFAULT false,
    "stockActual" INTEGER NOT NULL DEFAULT 0,
    "stockMinimo" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Producto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GrupoModificador" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "minSel" INTEGER NOT NULL DEFAULT 1,
    "maxSel" INTEGER NOT NULL DEFAULT 1,
    "obligatorio" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "GrupoModificador_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpcionModificador" (
    "id" SERIAL NOT NULL,
    "grupoId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "precioExtra" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "OpcionModificador_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductoModificador" (
    "productoId" INTEGER NOT NULL,
    "grupoId" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "ProductoModificador_pkey" PRIMARY KEY ("productoId","grupoId")
);

-- CreateTable
CREATE TABLE "ChipNotaRapida" (
    "id" SERIAL NOT NULL,
    "texto" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 1,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ChipNotaRapida_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TurnoCaja" (
    "id" SERIAL NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "fechaApertura" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "montoInicial" DECIMAL(10,2) NOT NULL,
    "fechaCierre" TIMESTAMP(3),
    "efectivoEsperado" DECIMAL(10,2),
    "efectivoDeclarado" DECIMAL(10,2),
    "yapeTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "plinTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "tarjetaTotal" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "diferencia" DECIMAL(10,2),
    "estado" TEXT NOT NULL DEFAULT 'ABIERTO',

    CONSTRAINT "TurnoCaja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MovimientoCaja" (
    "id" SERIAL NOT NULL,
    "turnoId" INTEGER NOT NULL,
    "tipo" "TipoMovimientoCaja" NOT NULL,
    "monto" DECIMAL(10,2) NOT NULL,
    "concepto" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MovimientoCaja_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Orden" (
    "id" SERIAL NOT NULL,
    "codigoCorto" TEXT NOT NULL,
    "tipo" "TipoOrden" NOT NULL DEFAULT 'MESA',
    "mesaPrincipalId" INTEGER,
    "usuarioId" INTEGER NOT NULL,
    "turnoId" INTEGER,
    "estado" "EstadoOrden" NOT NULL DEFAULT 'ABIERTA',
    "clienteNombre" TEXT,
    "clienteTel" TEXT,
    "direccionDelivery" TEXT,
    "costoEnvase" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "costoEnvaseExtra" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "costoDelivery" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "descuentoMonto" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Orden_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrdenMesa" (
    "ordenId" INTEGER NOT NULL,
    "mesaId" INTEGER NOT NULL,

    CONSTRAINT "OrdenMesa_pkey" PRIMARY KEY ("ordenId","mesaId")
);

-- CreateTable
CREATE TABLE "OrdenRonda" (
    "id" SERIAL NOT NULL,
    "ordenId" INTEGER NOT NULL,
    "nroRonda" INTEGER NOT NULL,
    "estadoKds" "EstadoKds" NOT NULL DEFAULT 'PENDIENTE',
    "alertaModificado" BOOLEAN NOT NULL DEFAULT false,
    "enviadoAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "listoAt" TIMESTAMP(3),

    CONSTRAINT "OrdenRonda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrdenDetalle" (
    "id" SERIAL NOT NULL,
    "ordenId" INTEGER NOT NULL,
    "rondaId" INTEGER,
    "productoId" INTEGER,
    "esPersonalizado" BOOLEAN NOT NULL DEFAULT false,
    "nombrePersonalizado" TEXT,
    "enviarAKds" BOOLEAN NOT NULL DEFAULT true,
    "cantidad" INTEGER NOT NULL DEFAULT 1,
    "precioUnitSnap" DECIMAL(10,2) NOT NULL,
    "modificadoresJson" JSONB,
    "notaCocina" TEXT,
    "estadoItem" "EstadoItemOrden" NOT NULL DEFAULT 'ACTIVO',
    "reemplazadoDeJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrdenDetalle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VentaDocumento" (
    "id" SERIAL NOT NULL,
    "ordenId" INTEGER NOT NULL,
    "turnoId" INTEGER NOT NULL,
    "tipoDoc" "TipoDocumentoVenta" NOT NULL DEFAULT 'NOTA_VENTA',
    "serie" TEXT NOT NULL,
    "correlativo" INTEGER NOT NULL,
    "clienteTipoDoc" TEXT,
    "clienteNumDoc" TEXT,
    "clienteNombre" TEXT,
    "subtotal" DECIMAL(10,2) NOT NULL,
    "igv" DECIMAL(10,2) NOT NULL,
    "total" DECIMAL(10,2) NOT NULL,
    "estadoSunat" TEXT NOT NULL DEFAULT 'NO_APLICA',
    "nubefactPayload" JSONB,
    "nubefactResponse" JSONB,
    "motivoAnulacion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VentaDocumento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pago" (
    "id" SERIAL NOT NULL,
    "ventaId" INTEGER NOT NULL,
    "metodo" "MetodoPago" NOT NULL,
    "monto" DECIMAL(10,2) NOT NULL,
    "recibido" DECIMAL(10,2),
    "vuelto" DECIMAL(10,2),
    "nroOperacion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Pago_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Proveedor" (
    "id" SERIAL NOT NULL,
    "ruc" TEXT,
    "razonSocial" TEXT NOT NULL,
    "contacto" TEXT,
    "telefono" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Proveedor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MovimientoInventario" (
    "id" SERIAL NOT NULL,
    "productoId" INTEGER NOT NULL,
    "tipo" "TipoMovimientoInventario" NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "stockAntes" INTEGER NOT NULL,
    "stockDespues" INTEGER NOT NULL,
    "referencia" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MovimientoInventario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditoriaEvento" (
    "id" SERIAL NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "supervisorId" INTEGER,
    "accion" TEXT NOT NULL,
    "entidad" TEXT NOT NULL,
    "detalleJson" JSONB,
    "motivo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditoriaEvento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Rol_codigo_key" ON "Rol"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "Permiso_clave_key" ON "Permiso"("clave");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_username_key" ON "Usuario"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Categoria_nombre_key" ON "Categoria"("nombre");

-- CreateIndex
CREATE UNIQUE INDEX "Producto_sku_key" ON "Producto"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "GrupoModificador_codigo_key" ON "GrupoModificador"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "ChipNotaRapida_texto_key" ON "ChipNotaRapida"("texto");

-- CreateIndex
CREATE UNIQUE INDEX "Orden_codigoCorto_key" ON "Orden"("codigoCorto");

-- CreateIndex
CREATE UNIQUE INDEX "VentaDocumento_serie_correlativo_key" ON "VentaDocumento"("serie", "correlativo");

-- CreateIndex
CREATE UNIQUE INDEX "Proveedor_ruc_key" ON "Proveedor"("ruc");

-- AddForeignKey
ALTER TABLE "Piso" ADD CONSTRAINT "Piso_sedeId_fkey" FOREIGN KEY ("sedeId") REFERENCES "Sede"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Mesa" ADD CONSTRAINT "Mesa_pisoId_fkey" FOREIGN KEY ("pisoId") REFERENCES "Piso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElementoMapa" ADD CONSTRAINT "ElementoMapa_pisoId_fkey" FOREIGN KEY ("pisoId") REFERENCES "Piso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolPermiso" ADD CONSTRAINT "RolPermiso_rolId_fkey" FOREIGN KEY ("rolId") REFERENCES "Rol"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolPermiso" ADD CONSTRAINT "RolPermiso_permisoId_fkey" FOREIGN KEY ("permisoId") REFERENCES "Permiso"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Usuario" ADD CONSTRAINT "Usuario_rolId_fkey" FOREIGN KEY ("rolId") REFERENCES "Rol"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Producto" ADD CONSTRAINT "Producto_categoriaId_fkey" FOREIGN KEY ("categoriaId") REFERENCES "Categoria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpcionModificador" ADD CONSTRAINT "OpcionModificador_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "GrupoModificador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductoModificador" ADD CONSTRAINT "ProductoModificador_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "Producto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductoModificador" ADD CONSTRAINT "ProductoModificador_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "GrupoModificador"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TurnoCaja" ADD CONSTRAINT "TurnoCaja_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoCaja" ADD CONSTRAINT "MovimientoCaja_turnoId_fkey" FOREIGN KEY ("turnoId") REFERENCES "TurnoCaja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Orden" ADD CONSTRAINT "Orden_mesaPrincipalId_fkey" FOREIGN KEY ("mesaPrincipalId") REFERENCES "Mesa"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Orden" ADD CONSTRAINT "Orden_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Orden" ADD CONSTRAINT "Orden_turnoId_fkey" FOREIGN KEY ("turnoId") REFERENCES "TurnoCaja"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdenMesa" ADD CONSTRAINT "OrdenMesa_ordenId_fkey" FOREIGN KEY ("ordenId") REFERENCES "Orden"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdenMesa" ADD CONSTRAINT "OrdenMesa_mesaId_fkey" FOREIGN KEY ("mesaId") REFERENCES "Mesa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdenRonda" ADD CONSTRAINT "OrdenRonda_ordenId_fkey" FOREIGN KEY ("ordenId") REFERENCES "Orden"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdenDetalle" ADD CONSTRAINT "OrdenDetalle_ordenId_fkey" FOREIGN KEY ("ordenId") REFERENCES "Orden"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdenDetalle" ADD CONSTRAINT "OrdenDetalle_rondaId_fkey" FOREIGN KEY ("rondaId") REFERENCES "OrdenRonda"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrdenDetalle" ADD CONSTRAINT "OrdenDetalle_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "Producto"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VentaDocumento" ADD CONSTRAINT "VentaDocumento_ordenId_fkey" FOREIGN KEY ("ordenId") REFERENCES "Orden"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VentaDocumento" ADD CONSTRAINT "VentaDocumento_turnoId_fkey" FOREIGN KEY ("turnoId") REFERENCES "TurnoCaja"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pago" ADD CONSTRAINT "Pago_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "VentaDocumento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MovimientoInventario" ADD CONSTRAINT "MovimientoInventario_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "Producto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditoriaEvento" ADD CONSTRAINT "AuditoriaEvento_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditoriaEvento" ADD CONSTRAINT "AuditoriaEvento_supervisorId_fkey" FOREIGN KEY ("supervisorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
