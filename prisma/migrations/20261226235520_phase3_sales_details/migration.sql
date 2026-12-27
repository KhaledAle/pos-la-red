-- CreateTable
CREATE TABLE "VentaDetalle" (
    "id" SERIAL NOT NULL,
    "ventaId" INTEGER NOT NULL,
    "ordenDetalleId" INTEGER,
    "nombreSnap" TEXT NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "precioUnitSnap" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "VentaDetalle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VentaDetalle_ordenDetalleId_idx" ON "VentaDetalle"("ordenDetalleId");

-- AddForeignKey
ALTER TABLE "VentaDetalle" ADD CONSTRAINT "VentaDetalle_ventaId_fkey" FOREIGN KEY ("ventaId") REFERENCES "VentaDocumento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VentaDetalle" ADD CONSTRAINT "VentaDetalle_ordenDetalleId_fkey" FOREIGN KEY ("ordenDetalleId") REFERENCES "OrdenDetalle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
