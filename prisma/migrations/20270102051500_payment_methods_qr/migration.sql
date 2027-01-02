-- CreateTable
CREATE TABLE "FormaPagoConfig" (
    "id" SERIAL NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "esEfectivo" BOOLEAN NOT NULL DEFAULT false,
    "esSistema" BOOLEAN NOT NULL DEFAULT false,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "orden" INTEGER NOT NULL DEFAULT 1,
    "qrImagePath" TEXT,
    "titular" TEXT,
    "numeroDetalle" TEXT,
    "requiereReferencia" BOOLEAN NOT NULL DEFAULT false,
    "sugiereReferencia" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FormaPagoConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FormaPagoConfig_codigo_key" ON "FormaPagoConfig"("codigo");

-- Preload 6 base payment methods without touching existing data
INSERT INTO "FormaPagoConfig" ("codigo", "nombre", "esEfectivo", "esSistema", "activo", "orden", "requiereReferencia", "sugiereReferencia", "updatedAt")
VALUES
    ('EFECTIVO', 'Efectivo', true, true, true, 1, false, false, CURRENT_TIMESTAMP),
    ('YAPE', 'Yape', false, true, true, 2, false, true, CURRENT_TIMESTAMP),
    ('PLIN', 'Plin', false, true, true, 3, false, true, CURRENT_TIMESTAMP),
    ('VISA', 'Tarjeta Visa', false, true, true, 4, false, true, CURRENT_TIMESTAMP),
    ('MASTERCARD', 'Tarjeta Mastercard', false, true, true, 5, false, true, CURRENT_TIMESTAMP),
    ('TRANSFERENCIA', 'Transferencia', false, true, true, 6, false, true, CURRENT_TIMESTAMP)
ON CONFLICT ("codigo") DO NOTHING;

-- AlterTable Pago preserving existing enum values as TEXT
ALTER TABLE "Pago"
    ALTER COLUMN "metodo" TYPE TEXT USING ("metodo"::TEXT),
    ADD COLUMN "formaPagoId" INTEGER;

-- Link existing Pago rows to preloaded FormaPagoConfig
UPDATE "Pago" p
SET "formaPagoId" = f."id"
FROM "FormaPagoConfig" f
WHERE p."metodo" = f."codigo" AND p."formaPagoId" IS NULL;

-- CreateIndex
CREATE INDEX "Pago_formaPagoId_idx" ON "Pago"("formaPagoId");

-- AddForeignKey
ALTER TABLE "Pago" ADD CONSTRAINT "Pago_formaPagoId_fkey" FOREIGN KEY ("formaPagoId") REFERENCES "FormaPagoConfig"("id") ON DELETE SET NULL ON UPDATE CASCADE;
