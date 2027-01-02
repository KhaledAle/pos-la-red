import { Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../errors.js";
import { runBackup } from "./backups.js";
import { BASE_PAYMENT_METHODS, ensureDefaultPaymentMethods } from "./payment-methods.js";
import { z } from "zod";

const idSchema = z.coerce.number().int().positive();
const moneySchema = z.coerce.number().finite().min(0).max(99999999.99);
const denominations = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1] as const;
type Summary = {
  turno: { id: number; fechaApertura: Date; montoInicial: Prisma.Decimal; usuario: { nombre: string } };
  ventasTotales: Prisma.Decimal;
  efectivoVentas: Prisma.Decimal;
  efectivoEsperado: Prisma.Decimal;
  ingresos: Prisma.Decimal;
  egresos: Prisma.Decimal;
  pagos: Record<string, Prisma.Decimal>;
  metodosConfig: Array<{ codigo: string; nombre: string }>;
};

function localDayStart(now: Date) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start;
}

function operatorId(request: FastifyRequest) {
  if (!request.currentUser) throw new HttpError("Autenticación requerida.", 401);
  return request.currentUser.id;
}

async function findSummary(tx: Prisma.TransactionClient, shiftId: number): Promise<Summary> {
  const shift = await tx.turnoCaja.findUnique({
    where: { id: shiftId },
    include: { usuario: { select: { nombre: true } } },
  });
  if (!shift) throw new HttpError("Turno de caja no encontrado.", 404);
  await ensureDefaultPaymentMethods(tx);
  const [sales, methods, movements, methodConfigs] = await Promise.all([
    tx.ventaDocumento.aggregate({
      where: { turnoId: shift.id, estadoSunat: { not: "ANULADO" } },
      _sum: { total: true },
    }),
    tx.pago.groupBy({
      by: ["metodo"],
      where: { venta: { turnoId: shift.id, estadoSunat: { not: "ANULADO" } } },
      _sum: { monto: true },
    }),
    tx.movimientoCaja.groupBy({
      by: ["tipo"],
      where: { turnoId: shift.id },
      _sum: { monto: true },
    }),
    tx.formaPagoConfig.findMany({
      orderBy: [{ orden: "asc" }, { id: "asc" }],
      select: { codigo: true, nombre: true },
    }),
  ]);
  const orderedCodes = [
    ...methodConfigs.map((m) => m.codigo),
    ...BASE_PAYMENT_METHODS.map((m) => m.codigo),
  ];
  const paymentTotals: Record<string, Prisma.Decimal> = {};
  for (const code of orderedCodes) {
    if (!paymentTotals[code]) paymentTotals[code] = new Prisma.Decimal(0);
  }
  for (const payment of methods) {
    paymentTotals[payment.metodo] = payment._sum.monto ?? new Prisma.Decimal(0);
  }
  const ingreso = movements.find((movement) => movement.tipo === "INGRESO")?._sum.monto ?? new Prisma.Decimal(0);
  const egreso = movements.find((movement) => movement.tipo === "EGRESO")?._sum.monto ?? new Prisma.Decimal(0);
  const efectivo = paymentTotals.EFECTIVO ?? new Prisma.Decimal(0);
  const knownCodes = new Set(methodConfigs.map((m) => m.codigo));
  const metodosConfig = [
    ...methodConfigs,
    ...Object.keys(paymentTotals)
      .filter((code) => !knownCodes.has(code))
      .map((code) => ({ codigo: code, nombre: code })),
  ];
  return {
    turno: {
      id: shift.id,
      fechaApertura: shift.fechaApertura,
      montoInicial: shift.montoInicial,
      usuario: shift.usuario,
    },
    ventasTotales: sales._sum.total ?? new Prisma.Decimal(0),
    efectivoVentas: efectivo,
    efectivoEsperado: shift.montoInicial.plus(efectivo).plus(ingreso).minus(egreso),
    ingresos: ingreso,
    egresos: egreso,
    pagos: paymentTotals,
    metodosConfig,
  };
}

function auditAmount(detail: Prisma.JsonValue, key: string) {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return new Prisma.Decimal(0);
  const value = detail[key];
  if (typeof value !== "string" && typeof value !== "number") return new Prisma.Decimal(0);
  return new Prisma.Decimal(value);
}

export async function registerCashShiftRoutes(app: FastifyInstance) {
  app.get("/api/cash-shifts/status", {
    preHandler: app.authenticate,
  }, async () => {
    const shift = await app.prisma.turnoCaja.findFirst({
      where: { estado: "ABIERTO" },
      select: { id: true },
    });
    return { abierto: Boolean(shift) };
  });

  app.get("/api/cash-shifts/current", {
    preHandler: [app.authenticate, app.authorize("cash:manage")],
  }, async () => app.prisma.turnoCaja.findFirst({
    where: { estado: "ABIERTO" },
    include: { usuario: { select: { id: true, nombre: true } } },
    orderBy: { fechaApertura: "desc" },
  }));

  app.post("/api/cash-shifts/open", {
    preHandler: [app.authenticate, app.authorize("cash:manage")],
  }, async (request, reply) => {
    const body = z.object({ montoInicial: moneySchema }).parse(request.body);
    const userId = operatorId(request);
    const shift = await app.prisma.$transaction(async (tx) => {
      const active = await tx.turnoCaja.findFirst({ where: { estado: "ABIERTO" } });
      if (active) throw new HttpError("Ya existe un turno de caja abierto.", 409);
      const now = new Date();
      const today = await tx.turnoCaja.count({
        where: { fechaApertura: { gte: localDayStart(now), lte: now } },
      });
      if (today === 0) {
        await tx.producto.updateMany({ where: { activo: true }, data: { disponibleHoy: true } });
        await tx.producto.updateMany({
          where: { activo: true, disponiblePorDefecto: false },
          data: { disponibleHoy: false },
        });
      }
      return tx.turnoCaja.create({
        data: { usuarioId: userId, montoInicial: new Prisma.Decimal(body.montoInicial.toFixed(2)) },
        include: { usuario: { select: { id: true, nombre: true } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return reply.code(201).send(shift);
  });

  app.post("/api/cash-shifts/:id/movements", {
    preHandler: [app.authenticate, app.authorize("cash:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      tipo: z.enum(["INGRESO", "EGRESO"]),
      monto: moneySchema.refine((value) => value > 0),
      concepto: z.string().trim().min(1).max(240),
    }).parse(request.body);
    const movement = await app.prisma.$transaction(async (tx) => {
      const shift = await tx.turnoCaja.findUnique({ where: { id } });
      if (!shift || shift.estado !== "ABIERTO") throw new HttpError("El turno no está abierto.", 409);
      return tx.movimientoCaja.create({
        data: { turnoId: id, tipo: body.tipo, monto: new Prisma.Decimal(body.monto.toFixed(2)), concepto: body.concepto },
      });
    });
    return reply.code(201).send(movement);
  });

  app.get("/api/cash-shifts/current/summary", {
    preHandler: [app.authenticate, app.authorize("cash:manage")],
  }, async () => {
    const shift = await app.prisma.turnoCaja.findFirst({
      where: { estado: "ABIERTO" },
      orderBy: { fechaApertura: "desc" },
      select: { id: true },
    });
    if (!shift) throw new HttpError("No hay un turno abierto.", 404);
    const summary = await app.prisma.$transaction((tx) => findSummary(tx, shift.id));
    return {
      turno: {
        ...summary.turno,
        montoInicial: summary.turno.montoInicial.toFixed(2),
      },
      ventasTotales: summary.ventasTotales.toFixed(2),
      efectivoVentas: summary.efectivoVentas.toFixed(2),
      efectivoEsperado: summary.efectivoEsperado.toFixed(2),
      ingresos: summary.ingresos.toFixed(2),
      egresos: summary.egresos.toFixed(2),
      pagos: Object.fromEntries(Object.entries(summary.pagos).map(([method, amount]) => [method, amount.toFixed(2)])),
      metodosConfig: summary.metodosConfig,
    };
  });

  app.get("/api/cash-shifts", {
    preHandler: [app.authenticate, app.authorize("cash:manage")],
  }, async (request) => {
    const query = z.object({ desde: z.coerce.date().optional(), hasta: z.coerce.date().optional() }).parse(request.query);
    return app.prisma.turnoCaja.findMany({
      where: {
        ...(query.desde || query.hasta
          ? { fechaApertura: { ...(query.desde ? { gte: query.desde } : {}), ...(query.hasta ? { lte: query.hasta } : {}) } }
          : {}),
      },
      include: { usuario: { select: { nombre: true } } },
      orderBy: { fechaApertura: "desc" },
      take: 200,
    });
  });

  app.post("/api/cash-shifts/:id/close", {
    preHandler: [app.authenticate, app.authorize("cash:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      conteo: z.record(z.string(), z.number().int().min(0).max(100000)),
    }).parse(request.body);
    for (const denomination of Object.keys(body.conteo)) {
      if (!denominations.some((value) => String(value) === denomination)) {
        throw new HttpError(`Denominación no válida: ${denomination}.`, 400);
      }
    }
    const declared = Object.entries(body.conteo).reduce(
      (total, [denomination, count]) => total.plus(new Prisma.Decimal(denomination).mul(count)),
      new Prisma.Decimal(0),
    );
    const closedAt = new Date();
    const result = await app.prisma.$transaction(async (tx) => {
      const shift = await tx.turnoCaja.findUnique({
        where: { id },
        include: { usuario: { select: { nombre: true } } },
      });
      if (!shift || shift.estado !== "ABIERTO") throw new HttpError("El turno no está abierto.", 409);
      const summary = await findSummary(tx, id);
      const difference = declared.minus(summary.efectivoEsperado);
      const closed = await tx.turnoCaja.update({
        where: { id },
        data: {
          estado: "CERRADO",
          fechaCierre: closedAt,
          efectivoEsperado: summary.efectivoEsperado,
          efectivoDeclarado: declared,
          diferencia: difference,
          yapeTotal: summary.pagos.YAPE ?? new Prisma.Decimal(0),
          plinTotal: summary.pagos.PLIN ?? new Prisma.Decimal(0),
          tarjetaTotal: (summary.pagos.VISA ?? new Prisma.Decimal(0)).plus(summary.pagos.MASTERCARD ?? new Prisma.Decimal(0)),
        },
        include: { usuario: { select: { nombre: true } } },
      });
      const shiftOrders = await tx.orden.findMany({
        where: { turnoId: id },
        select: { id: true },
      });
      const shiftSales = await tx.ventaDocumento.findMany({
        where: { turnoId: id },
        select: { ordenId: true },
      });
      const orderIds = [...new Set([
        ...shiftOrders.map(({ id: orderId }) => orderId),
        ...shiftSales.map(({ ordenId }) => ordenId),
      ])];
      const [salesCount, cancelledSales, manualItems, cashMovements, auditEvents, discountEvents, extraEvents] = await Promise.all([
        tx.ventaDocumento.count({ where: { turnoId: id, estadoSunat: { not: "ANULADO" } } }),
        tx.ventaDocumento.aggregate({
          where: { turnoId: id, estadoSunat: "ANULADO" },
          _count: { _all: true },
          _sum: { total: true },
        }),
        tx.ordenDetalle.findMany({
          where: { ordenId: { in: orderIds }, esPersonalizado: true, estadoItem: { not: "ANULADO" } },
          select: { cantidad: true, precioUnitSnap: true },
        }),
        tx.movimientoCaja.findMany({
          where: { turnoId: id },
          orderBy: { createdAt: "asc" },
          select: { createdAt: true, tipo: true, concepto: true, monto: true },
        }),
        tx.auditoriaEvento.findMany({
          where: {
            entidad: "ORDEN_DETALLE",
            createdAt: { gte: shift.fechaApertura, lte: closedAt },
            accion: { in: ["MODIFICAR_ITEM", "ANULAR_ITEM"] },
          },
          select: { accion: true },
        }),
        tx.auditoriaEvento.findMany({
          where: {
            entidad: "ORDEN",
            createdAt: { gte: shift.fechaApertura, lte: closedAt },
            accion: { in: ["DESCUENTO", "CORTESIA"] },
          },
          select: { detalleJson: true },
        }),
        tx.auditoriaEvento.findMany({
          where: {
            entidad: "ORDEN",
            accion: "ENVASE_EXTRA",
            createdAt: { gte: shift.fechaApertura, lte: closedAt },
          },
          select: { detalleJson: true },
        }),
      ]);
      const manualItemCount = manualItems.reduce((sum, item) => sum + item.cantidad, 0);
      const manualItemTotal = manualItems.reduce(
        (sum, item) => sum.plus(item.precioUnitSnap.mul(item.cantidad)),
        new Prisma.Decimal(0),
      );
      const discounts = discountEvents.reduce((sum, event) => sum.plus(auditAmount(event.detalleJson, "descuento")), new Prisma.Decimal(0));
      const extraContainerTotal = extraEvents.reduce((sum, event) => sum.plus(auditAmount(event.detalleJson, "monto")), new Prisma.Decimal(0));
      const report = {
        turno: closed,
        resumen: {
          notasEmitidas: salesCount,
          ventasTotales: summary.ventasTotales.toFixed(2),
          descuentos: discounts.toFixed(2),
          ventasAnuladas: cancelledSales._count._all,
          montoAnulado: (cancelledSales._sum.total ?? new Prisma.Decimal(0)).toFixed(2),
          pagos: Object.fromEntries(Object.entries(summary.pagos).map(([method, amount]) => [method, amount.toFixed(2)])),
          metodosConfig: summary.metodosConfig,
          efectivoEsperado: summary.efectivoEsperado.toFixed(2),
          efectivoDeclarado: declared.toFixed(2),
          diferencia: difference.toFixed(2),
          ingresos: summary.ingresos.toFixed(2),
          egresos: summary.egresos.toFixed(2),
          movimientosCaja: cashMovements.map((movement) => ({
            createdAt: movement.createdAt,
            tipo: movement.tipo,
            concepto: movement.concepto,
            monto: movement.monto.toFixed(2),
          })),
          ventaLibreCantidad: manualItemCount,
          ventaLibreTotal: manualItemTotal.toFixed(2),
          modificacionesAnulaciones: auditEvents.length,
          envasesExtraCantidad: extraEvents.length,
          envasesExtraTotal: extraContainerTotal.toFixed(2),
        },
      };
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: operatorId(request),
          accion: "CIERRE_CAJA_Z",
          entidad: "TURNO_CAJA",
          detalleJson: {
            turnoId: id,
            efectivoEsperado: summary.efectivoEsperado.toFixed(2),
            efectivoDeclarado: declared.toFixed(2),
            diferencia: difference.toFixed(2),
          },
        },
      });
      return report;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    try {
      return { ...result, backup: { success: true, ...(await runBackup(app)) } };
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo completar el respaldo.";
      app.log.error(error, "El turno se cerró, pero el backup automático falló.");
      return { ...result, backup: { success: false, message } };
    }
  });
}
