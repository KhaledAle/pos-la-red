import { MetodoPago, Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../errors.js";
import { runBackup } from "./backups.js";
import { z } from "zod";

const idSchema = z.coerce.number().int().positive();
const moneySchema = z.coerce.number().finite().min(0).max(99999999.99);
const denominations = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1] as const;
type Summary = {
  turno: { id: number; fechaApertura: Date; montoInicial: Prisma.Decimal };
  ventasTotales: Prisma.Decimal;
  efectivoVentas: Prisma.Decimal;
  efectivoEsperado: Prisma.Decimal;
  ingresos: Prisma.Decimal;
  egresos: Prisma.Decimal;
  pagos: Record<string, Prisma.Decimal>;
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
  const shift = await tx.turnoCaja.findUnique({ where: { id: shiftId } });
  if (!shift) throw new HttpError("Turno de caja no encontrado.", 404);
  const [sales, methods, movements] = await Promise.all([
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
  ]);
  const paymentTotals = Object.fromEntries(
    Object.values(MetodoPago).map((method) => [method, new Prisma.Decimal(0)]),
  ) as Record<MetodoPago, Prisma.Decimal>;
  for (const payment of methods) paymentTotals[payment.metodo] = payment._sum.monto ?? new Prisma.Decimal(0);
  const ingreso = movements.find((movement) => movement.tipo === "INGRESO")?._sum.monto ?? new Prisma.Decimal(0);
  const egreso = movements.find((movement) => movement.tipo === "EGRESO")?._sum.monto ?? new Prisma.Decimal(0);
  const efectivo = paymentTotals.EFECTIVO;
  return {
    turno: { id: shift.id, fechaApertura: shift.fechaApertura, montoInicial: shift.montoInicial },
    ventasTotales: sales._sum.total ?? new Prisma.Decimal(0),
    efectivoVentas: efectivo,
    efectivoEsperado: shift.montoInicial.plus(efectivo).plus(ingreso).minus(egreso),
    ingresos: ingreso,
    egresos: egreso,
    pagos: paymentTotals,
  };
}

export async function registerCashShiftRoutes(app: FastifyInstance) {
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
    return summary;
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
    const result = await app.prisma.$transaction(async (tx) => {
      const shift = await tx.turnoCaja.findUnique({ where: { id } });
      if (!shift || shift.estado !== "ABIERTO") throw new HttpError("El turno no está abierto.", 409);
      const summary = await findSummary(tx, id);
      const difference = declared.minus(summary.efectivoEsperado);
      const closed = await tx.turnoCaja.update({
        where: { id },
        data: {
          estado: "CERRADO",
          fechaCierre: new Date(),
          efectivoEsperado: summary.efectivoEsperado,
          efectivoDeclarado: declared,
          diferencia: difference,
          yapeTotal: summary.pagos.YAPE,
          plinTotal: summary.pagos.PLIN,
          tarjetaTotal: (summary.pagos.VISA ?? new Prisma.Decimal(0)).plus(summary.pagos.MASTERCARD ?? new Prisma.Decimal(0)),
        },
      });
      const shiftOrders = await tx.orden.findMany({
        where: { turnoId: id },
        select: { id: true, costoEnvaseExtra: true },
      });
      const orderIds = shiftOrders.map(({ id: orderId }) => orderId);
      const [manualItems, alerts] = await Promise.all([
        tx.ordenDetalle.aggregate({
          where: { ordenId: { in: orderIds }, esPersonalizado: true, estadoItem: { not: "ANULADO" } },
          _sum: { cantidad: true, precioUnitSnap: true },
        }),
        tx.auditoriaEvento.count({
          where: {
            createdAt: { gte: shift.fechaApertura, lte: new Date() },
            accion: { in: ["MODIFICAR_ITEM", "ANULAR_ITEM"] },
          },
        }),
      ]);
      const extraContainers = shiftOrders.reduce((sum, order) => sum.plus(order.costoEnvaseExtra), new Prisma.Decimal(0));
      const report = {
        turno: closed,
        resumen: {
          ventasTotales: summary.ventasTotales,
          efectivoEsperado: summary.efectivoEsperado,
          efectivoDeclarado: declared,
          diferencia: difference,
          pagos: summary.pagos,
          ingresos: summary.ingresos,
          egresos: summary.egresos,
          itemsVentaLibre: manualItems._sum.cantidad ?? 0,
          modificacionesAnulaciones: alerts,
          envasesExtra: extraContainers,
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
