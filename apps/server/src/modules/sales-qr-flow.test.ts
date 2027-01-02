import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { buildApp } from "../app.js";
import { detectImageFormat, normalizePaymentCode, resolvePaymentQrDir } from "./payment-methods.js";

dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config({ path: resolve(process.cwd(), ".env") });

// Minimal valid 1x1 PNG binary
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
// Minimal valid WEBP header
const TINY_WEBP = Buffer.concat([
  Buffer.from("RIFF", "ascii"),
  Buffer.from([0x14, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP", "ascii"),
  Buffer.from("VP8 ", "ascii"),
  Buffer.from([0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
]);

function createMultipartPayload(filename: string, mimeType: string, content: Buffer) {
  const boundary = `----LaRedBoundary${Date.now()}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    "utf8",
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
    payload: Buffer.concat([head, content, tail]),
  };
}

test("normalizePaymentCode normalizes accents and symbols cleanly", () => {
  assert.equal(normalizePaymentCode("Izipay QR / Tarjeta"), "IZIPAY_QR_TARJETA");
  assert.equal(normalizePaymentCode("  Billetera Ágora  "), "BILLETERA_AGORA");
});

test("detectImageFormat accepts PNG, JPG, WEBP and rejects spoofed buffers", () => {
  assert.deepEqual(detectImageFormat(TINY_PNG), { ext: "png", mime: "image/png" });
  assert.deepEqual(detectImageFormat(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])), {
    ext: "jpg",
    mime: "image/jpeg",
  });
  assert.deepEqual(detectImageFormat(TINY_WEBP), { ext: "webp", mime: "image/webp" });
  assert.equal(detectImageFormat(Buffer.from("not-an-image-at-all")), null);
});

test("resolvePaymentQrDir honors LARED_USER_DATA_DIR for Electron .exe compatibility", () => {
  const prev = process.env.LARED_USER_DATA_DIR;
  try {
    process.env.LARED_USER_DATA_DIR = "C:\\Users\\Caja\\AppData\\Roaming\\@lared\\desktop";
    const resolved = resolvePaymentQrDir();
    assert.ok(resolved.endsWith(join("@lared", "desktop", "uploads", "payment-qr")));
  } finally {
    if (prev === undefined) delete process.env.LARED_USER_DATA_DIR;
    else process.env.LARED_USER_DATA_DIR = prev;
  }
});

test("Full E2E API cycle: Venta -> KDS -> Formas de pago con QR Yape -> Cobro simple/mixto -> Anulación stock -> Cierre Z", async (t) => {
  const baseDbUrl = process.env.DATABASE_URL;
  const jwtSecret = process.env.JWT_SECRET || "test-secret-for-pos-la-red-at-least-32-chars";
  if (!baseDbUrl) {
    t.skip("DATABASE_URL no configurado para test de integración PostgreSQL.");
    return;
  }

  const repoRoot = existsSync(resolve(process.cwd(), "prisma/schema.prisma"))
    ? process.cwd()
    : resolve(process.cwd(), "../..");
  const tempSchema = `qa_suite_${process.pid}_${Date.now()}`;
  const parsed = new URL(baseDbUrl);
  parsed.searchParams.set("schema", tempSchema);
  const testDbUrl = parsed.toString();

  const tempUserData = await mkdtemp(join(tmpdir(), "lared-qr-userdata-"));
  const tempBackups = await mkdtemp(join(tmpdir(), "lared-backups-"));
  const prevUserData = process.env.LARED_USER_DATA_DIR;
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.LARED_USER_DATA_DIR = tempUserData;
  process.env.DATABASE_URL = testDbUrl;

  const rootPrisma = new PrismaClient({ datasources: { db: { url: baseDbUrl } } });
  const testPrisma = new PrismaClient({ datasources: { db: { url: testDbUrl } } });

  try {
    await rootPrisma.$executeRawUnsafe(`CREATE SCHEMA "${tempSchema}";`);
    execSync("pnpm exec prisma migrate deploy --schema prisma/schema.prisma", {
      cwd: repoRoot,
      env: { ...process.env, DATABASE_URL: testDbUrl },
      stdio: "pipe",
    });
    execSync("pnpm exec tsx prisma/seed.ts", {
      cwd: repoRoot,
      env: { ...process.env, DATABASE_URL: testDbUrl },
      stdio: "pipe",
    });

    await testPrisma.organizacionConfig.update({
      where: { id: 1 },
      data: { rutaBackupDrive: tempBackups },
    });

    const app = await buildApp({ prisma: testPrisma, jwtSecret });
    await app.ready();

    try {
      const loginByPin = async (pin: string) => {
        const res = await app.inject({ method: "POST", url: "/api/auth/login-pin", payload: { pin } });
        assert.equal(res.statusCode, 200);
        return res.json().token as string;
      };

      const adminToken = await loginByPin("1234");
      const cajaToken = await loginByPin("2222");
      const cocinaToken = await loginByPin("3333");

      // 1. Verificar que más de 10 cambios rápidos de PIN en 1 minuto NO bloquean el POS local
      for (let i = 0; i < 10; i++) {
        const quickSwitch = await app.inject({ method: "POST", url: "/api/auth/login-pin", payload: { pin: "2222" } });
        assert.equal(quickSwitch.statusCode, 200);
      }

      // 2. Bloqueo de orden con caja cerrada
      const m4 = await testPrisma.mesa.findFirstOrThrow({ where: { codigo: "M4" } });
      const closedOrder = await app.inject({
        method: "POST",
        url: "/api/orders",
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { tipo: "MESA", mesaPrincipalId: m4.id },
      });
      assert.equal(closedOrder.statusCode, 409);
      assert.equal(closedOrder.json().code, "CAJA_CERRADA");

      // 3. Apertura de turno + reinicio de los 9 platos estacionales
      const seasonal = await testPrisma.producto.findFirstOrThrow({ where: { disponiblePorDefecto: false } });
      await testPrisma.producto.update({ where: { id: seasonal.id }, data: { disponibleHoy: true } });

      const openRes = await app.inject({
        method: "POST",
        url: "/api/cash-shifts/open",
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { montoInicial: 100 },
      });
      assert.equal(openRes.statusCode, 201);
      const shift = openRes.json();
      const seasonalDisabled = await testPrisma.producto.count({
        where: { disponiblePorDefecto: false, disponibleHoy: false },
      });
      assert.equal(seasonalDisabled, 9);

      // 4. Gestión de Formas de Pago y subida/lectura local de QR (Yape + Nueva forma Izipay QR)
      const pmListRes = await app.inject({
        method: "GET",
        url: "/api/payment-methods?includeInactive=true",
        headers: { authorization: `Bearer ${adminToken}` },
      });
      assert.equal(pmListRes.statusCode, 200);
      const initialMethods = pmListRes.json() as Array<{ id: number; codigo: string; esEfectivo: boolean }>;
      assert.equal(initialMethods.length, 6);

      const efectivo = initialMethods.find((m) => m.codigo === "EFECTIVO")!;
      const disableCashRes = await app.inject({
        method: "PATCH",
        url: `/api/payment-methods/${efectivo.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { activo: false },
      });
      assert.equal(disableCashRes.statusCode, 400);

      const yape = initialMethods.find((m) => m.codigo === "YAPE")!;
      const patchYape = await app.inject({
        method: "PATCH",
        url: `/api/payment-methods/${yape.id}`,
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          titular: "Marisquería La Red · Jesús Janampa",
          numeroDetalle: "936 335 981",
          sugiereReferencia: true,
          requiereReferencia: false,
        },
      });
      assert.equal(patchYape.statusCode, 200);

      // Rechazo de archivo inválido como QR
      const badUpload = createMultipartPayload("fake.png", "image/png", Buffer.from("texto-falso"));
      const badQrRes = await app.inject({
        method: "POST",
        url: `/api/payment-methods/${yape.id}/qr`,
        headers: { authorization: `Bearer ${adminToken}`, ...badUpload.headers },
        payload: badUpload.payload,
      });
      assert.equal(badQrRes.statusCode, 415);

      // Subida válida de imagen PNG para Yape
      const pngUpload = createMultipartPayload("yape-lared.png", "image/png", TINY_PNG);
      const uploadQrRes = await app.inject({
        method: "POST",
        url: `/api/payment-methods/${yape.id}/qr`,
        headers: { authorization: `Bearer ${adminToken}`, ...pngUpload.headers },
        payload: pngUpload.payload,
      });
      assert.equal(uploadQrRes.statusCode, 200);
      const yapeWithQr = uploadQrRes.json();
      assert.ok(typeof yapeWithQr.qrUrl === "string" && yapeWithQr.qrUrl.startsWith("/api/uploads/payment-qr/"));

      // Lectura local de la imagen QR subida + protección contra path traversal
      const fetchQrRes = await app.inject({ method: "GET", url: yapeWithQr.qrUrl });
      assert.equal(fetchQrRes.statusCode, 200);
      assert.equal(fetchQrRes.headers["content-type"], "image/png");
      assert.deepEqual(fetchQrRes.rawPayload, TINY_PNG);

      const traversalRes = await app.inject({ method: "GET", url: "/api/uploads/payment-qr/..%2F.env" });
      assert.equal(traversalRes.statusCode, 400);

      // Crear nueva forma de pago configurable con referencia obligatoria + QR WEBP
      const createCustomPm = await app.inject({
        method: "POST",
        url: "/api/payment-methods",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          nombre: "Izipay QR",
          titular: "La Red SAC",
          numeroDetalle: "POS-01",
          requiereReferencia: true,
        },
      });
      assert.equal(createCustomPm.statusCode, 201);
      const izipay = createCustomPm.json();
      assert.equal(izipay.codigo, "IZIPAY_QR");

      const webpUpload = createMultipartPayload("izipay.webp", "image/webp", TINY_WEBP);
      const iziQrRes = await app.inject({
        method: "POST",
        url: `/api/payment-methods/${izipay.id}/qr`,
        headers: { authorization: `Bearer ${adminToken}`, ...webpUpload.headers },
        payload: webpUpload.payload,
      });
      assert.equal(iziQrRes.statusCode, 200);

      // 5. Orden vacía: inicialización correcta de costoEnvase y liberación de mesa vacía
      const takeawayRes = await app.inject({
        method: "POST",
        url: "/api/orders",
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { tipo: "PARA_LLEVAR", clienteNombre: "Cliente Envase", costoEnvase: 2.5 },
      });
      assert.equal(takeawayRes.statusCode, 201);
      assert.equal(Number(takeawayRes.json().total), 2.5);
      const cancelEmptyRes = await app.inject({
        method: "POST",
        url: `/api/orders/${takeawayRes.json().id}/cancel-empty`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: {},
      });
      assert.equal(cancelEmptyRes.statusCode, 200);

      // 6. Protección de bebida STOCK_UNITARIO con stock 0 antes de cargar inventario
      const gaseosa = await testPrisma.producto.findUniqueOrThrow({ where: { sku: "SKU-055" } });
      const openM4 = await app.inject({
        method: "POST",
        url: "/api/orders",
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { tipo: "MESA", mesaPrincipalId: m4.id },
      });
      assert.equal(openM4.statusCode, 201);
      let order = openM4.json();

      const blockedDrink = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/items`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, productoId: gaseosa.id, cantidad: 1 },
      });
      assert.equal(blockedDrink.statusCode, 409);
      assert.equal(blockedDrink.json().code, "STOCK_INSUFICIENTE");

      // Cargar +10 unidades de Gaseosa Personal
      const stockIn = await app.inject({
        method: "POST",
        url: "/api/inventory/movements",
        headers: { authorization: `Bearer ${adminToken}` },
        payload: { productoId: gaseosa.id, tipo: "ENTRADA", cantidad: 10, referencia: "Ingreso lote QA" },
      });
      assert.equal(stockIn.statusCode, 201);

      // 7. Toma de pedido: Combo 2 + nota, plato normal, Gaseosa Personal, Pedido Manual -> KDS
      const combo2 = await testPrisma.producto.findUniqueOrThrow({
        where: { sku: "SKU-069" },
        include: { modificadores: { include: { grupo: { include: { opciones: true } } } } },
      });
      const comboMods = combo2.modificadores.map((pm) => ({
        grupoId: pm.grupoId,
        opcionId: pm.grupo.opciones[0]!.id,
      }));
      const dish1 = await testPrisma.producto.findFirstOrThrow({
        where: { disponibleHoy: true, esCombo: false, destinoKds: "COCINA" },
      });
      const dish2 = await testPrisma.producto.findFirstOrThrow({
        where: { disponibleHoy: true, esCombo: false, destinoKds: "COCINA", id: { not: dish1.id } },
      });

      const rCombo = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/items`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, productoId: combo2.id, modificadores: comboMods },
      });
      order = rCombo.json().order;
      const comboLineId = rCombo.json().item.id as number;

      const rNote = await app.inject({
        method: "PATCH",
        url: `/api/orders/${order.id}/items/${comboLineId}/draft`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, notaCocina: "+ Ají" },
      });
      order = rNote.json();

      const rDish = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/items`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, productoId: dish1.id, cantidad: 1 },
      });
      order = rDish.json().order;
      const dishLineId = rDish.json().item.id as number;

      const rDrink = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/items`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, productoId: gaseosa.id, cantidad: 2 },
      });
      assert.equal(rDrink.statusCode, 201);
      order = rDrink.json().order;

      const rManual = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/items`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: {
          version: order.version,
          esPersonalizado: true,
          nombrePersonalizado: "Parihuela Especial Cliente",
          cantidad: 1,
          precioUnitSnap: 40,
          enviarAKds: true,
        },
      });
      order = rManual.json().order;
      const manualLineId = rManual.json().item.id as number;

      const send1 = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/send-round`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version },
      });
      assert.equal(send1.statusCode, 200);
      order = send1.json().order;
      const round1 = send1.json().round;

      const kdsRounds = (
        await app.inject({
          method: "GET",
          url: "/api/kds/rounds/active",
          headers: { authorization: `Bearer ${cocinaToken}` },
        })
      ).json();
      assert.equal(kdsRounds.length, 1);
      assert.equal(kdsRounds[0].detalles.length, 3); // Sin la gaseosa

      // Modificar en PENDIENTE sin PIN
      const modRes = await app.inject({
        method: "PATCH",
        url: `/api/orders/${order.id}/items/${dishLineId}/modify`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: {
          version: order.version,
          nuevoProductoId: dish2.id,
          nuevaCantidad: 1,
          motivo: "Cambio solicitado en mesa",
        },
      });
      assert.equal(modRes.statusCode, 200);
      order = modRes.json();

      // Avanzar KDS a EN_PREPARACION y probar regla de PIN Admin
      const prepRes = await app.inject({
        method: "PATCH",
        url: `/api/kds/rounds/${round1.id}/status`,
        headers: { authorization: `Bearer ${cocinaToken}` },
        payload: { estadoKds: "EN_PREPARACION", version: order.version },
      });
      assert.equal(prepRes.statusCode, 200);
      order = (
        await app.inject({
          method: "GET",
          url: `/api/orders/${order.id}`,
          headers: { authorization: `Bearer ${cajaToken}` },
        })
      ).json();

      const cancelDenied = await app.inject({
        method: "PATCH",
        url: `/api/orders/${order.id}/items/${manualLineId}/cancel`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, motivo: "Sin PIN" },
      });
      assert.equal(cancelDenied.statusCode, 403);
      order = (
        await app.inject({
          method: "GET",
          url: `/api/orders/${order.id}`,
          headers: { authorization: `Bearer ${cajaToken}` },
        })
      ).json();

      const cancelApproved = await app.inject({
        method: "PATCH",
        url: `/api/orders/${order.id}/items/${manualLineId}/cancel`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, motivo: "Autorizado", supervisorPin: "1234" },
      });
      assert.equal(cancelApproved.statusCode, 200);
      order = cancelApproved.json();

      // 8. Verificar corrección de doble resta al reemplazar descuento + Táper Extra
      const grossBefore = Number(order.total);
      const d1 = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/discount`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, tipo: "MONTO", valor: 10, motivo: "Desc inicial", supervisorPin: "1234" },
      });
      assert.equal(d1.statusCode, 200);
      order = d1.json();

      const d2 = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/discount`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, tipo: "MONTO", valor: 5, motivo: "Ajuste a S/ 5", supervisorPin: "1234" },
      });
      assert.equal(d2.statusCode, 200);
      order = d2.json();
      assert.equal(Number(order.descuentoMonto), 5);
      assert.equal(Number(order.total), Number((grossBefore - 5).toFixed(2)));

      const extra = await app.inject({
        method: "POST",
        url: `/api/orders/${order.id}/container-extra`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { version: order.version, monto: 2 },
      });
      assert.equal(extra.statusCode, 200);
      order = extra.json();

      // 9. Cobro Mixto (EFECTIVO con vuelto + YAPE con QR configurado)
      const totalToPay = Number(order.total);
      const yapeAmount = 25;
      const cashAmount = Number((totalToPay - yapeAmount).toFixed(2));
      const checkoutMixed = await app.inject({
        method: "POST",
        url: "/api/sales/checkout",
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: {
          ordenId: order.id,
          version: order.version,
          monto: totalToPay,
          pagos: [
            { metodo: "EFECTIVO", monto: cashAmount, recibido: 100 },
            { metodo: "YAPE", monto: yapeAmount, nroOperacion: "YAPE-778899" },
          ],
        },
      });
      assert.equal(checkoutMixed.statusCode, 201);
      const mixedSale = checkoutMixed.json();
      assert.equal(mixedSale.ordenLiquidada, true);
      const cashRow = mixedSale.pagos.find((p: { metodo: string }) => p.metodo === "EFECTIVO");
      assert.equal(Number(cashRow.vuelto), Number((100 - cashAmount).toFixed(2)));

      const m4Freed = await testPrisma.mesa.findUniqueOrThrow({ where: { id: m4.id } });
      const drinkStockAfter = await testPrisma.producto.findUniqueOrThrow({ where: { id: gaseosa.id } });
      assert.equal(m4Freed.estado, "LIBRE");
      assert.equal(drinkStockAfter.stockActual, 8); // 10 - 2 gaseosas

      // 10. Cobro simple con nueva forma de pago IZIPAY_QR (valida referencia obligatoria) + Split Partes Iguales
      const m5 = await testPrisma.mesa.findFirstOrThrow({ where: { codigo: "M5" } });
      let order2 = (
        await app.inject({
          method: "POST",
          url: "/api/orders",
          headers: { authorization: `Bearer ${cajaToken}` },
          payload: { tipo: "MESA", mesaPrincipalId: m5.id },
        })
      ).json();
      order2 = (
        await app.inject({
          method: "POST",
          url: `/api/orders/${order2.id}/items`,
          headers: { authorization: `Bearer ${cajaToken}` },
          payload: { version: order2.version, productoId: dish1.id, cantidad: 2 },
        })
      ).json().order;

      const half = Number((Number(order2.total) / 2).toFixed(2));
      const missingRefCheckout = await app.inject({
        method: "POST",
        url: "/api/sales/checkout",
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: {
          ordenId: order2.id,
          version: order2.version,
          monto: half,
          pagos: [{ metodo: "IZIPAY_QR", monto: half }],
        },
      });
      assert.equal(missingRefCheckout.statusCode, 400);

      const part1SaleRes = await app.inject({
        method: "POST",
        url: "/api/sales/checkout",
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: {
          ordenId: order2.id,
          version: order2.version,
          monto: half,
          pagos: [{ metodo: "IZIPAY_QR", monto: half, nroOperacion: "IZI-001" }],
        },
      });
      assert.equal(part1SaleRes.statusCode, 201);
      const part1Sale = part1SaleRes.json();
      assert.equal(part1Sale.ordenLiquidada, false);
      assert.equal(part1Sale.detalles.length, 1); // No queda en blanco

      order2 = (
        await app.inject({
          method: "GET",
          url: `/api/orders/${order2.id}`,
          headers: { authorization: `Bearer ${cajaToken}` },
        })
      ).json();
      const rest = Number((Number(order2.total) - half).toFixed(2));
      const part2SaleRes = await app.inject({
        method: "POST",
        url: "/api/sales/checkout",
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: {
          ordenId: order2.id,
          version: order2.version,
          monto: rest,
          pagos: [{ metodo: "YAPE", monto: rest }],
        },
      });
      assert.equal(part2SaleRes.statusCode, 201);
      assert.equal(part2SaleRes.json().ordenLiquidada, true);

      // 11. Anulación de Nota de Venta con bebida -> reversión de stock (+2 -> vuelve a 10)
      const cancelSaleRes = await app.inject({
        method: "POST",
        url: `/api/sales/${mixedSale.id}/cancel`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { motivo: "Error en cobro de prueba", supervisorPin: "1234" },
      });
      assert.equal(cancelSaleRes.statusCode, 200);
      const drinkReverted = await testPrisma.producto.findUniqueOrThrow({ where: { id: gaseosa.id } });
      assert.equal(drinkReverted.stockActual, 10);

      // 12. Movimiento de caja chica + Corte X + Cierre Z con nuevas formas de pago en resumen
      const movRes = await app.inject({
        method: "POST",
        url: `/api/cash-shifts/${shift.id}/movements`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { tipo: "EGRESO", monto: 10, concepto: "Hielo para barra" },
      });
      assert.equal(movRes.statusCode, 201);

      const xSummary = (
        await app.inject({
          method: "GET",
          url: "/api/cash-shifts/current/summary",
          headers: { authorization: `Bearer ${cajaToken}` },
        })
      ).json();
      assert.equal(xSummary.efectivoEsperado, "90.00"); // 100 inicial - 10 egreso (la venta en efectivo fue anulada)
      assert.equal(xSummary.pagos.IZIPAY_QR, half.toFixed(2));
      assert.equal(xSummary.pagos.YAPE, rest.toFixed(2));

      const zCloseRes = await app.inject({
        method: "POST",
        url: `/api/cash-shifts/${shift.id}/close`,
        headers: { authorization: `Bearer ${cajaToken}` },
        payload: { conteo: { "50": 1, "20": 2 } }, // S/ 90.00 exactos
      });
      assert.equal(zCloseRes.statusCode, 200);
      const zReport = zCloseRes.json();
      assert.equal(zReport.resumen.efectivoEsperado, "90.00");
      assert.equal(zReport.resumen.efectivoDeclarado, "90.00");
      assert.equal(zReport.resumen.diferencia, "0.00");
      assert.equal(zReport.resumen.pagos.IZIPAY_QR, half.toFixed(2));
      assert.ok(zReport.resumen.metodosConfig.some((m: { codigo: string; nombre: string }) => m.codigo === "IZIPAY_QR" && m.nombre === "Izipay QR"));
    } finally {
      await app.close();
    }
  } finally {
    await testPrisma.$disconnect();
    await rootPrisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${tempSchema}" CASCADE;`);
    await rootPrisma.$disconnect();
    await rm(tempUserData, { recursive: true, force: true });
    await rm(tempBackups, { recursive: true, force: true });
    if (prevUserData === undefined) delete process.env.LARED_USER_DATA_DIR;
    else process.env.LARED_USER_DATA_DIR = prevUserData;
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});
