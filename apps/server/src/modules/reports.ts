import { MetodoPago, Prisma } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

function dayStart(value: Date) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function dayEnd(value: Date) {
  const date = new Date(value);
  date.setHours(23, 59, 59, 999);
  return date;
}

export async function registerReportRoutes(app: FastifyInstance) {
  app.get("/api/reports/dashboard", {
    preHandler: [app.authenticate, app.authorize("reports:view")],
  }, async (request) => {
    const query = z.object({
      desde: z.coerce.date().optional(),
      hasta: z.coerce.date().optional(),
      turnoId: z.coerce.number().int().positive().optional(),
      pisoId: z.coerce.number().int().positive().optional(),
      categoriaId: z.coerce.number().int().positive().optional(),
      metodo: z.nativeEnum(MetodoPago).optional(),
    }).parse(request.query);
    const now = new Date();
    const from = query.desde ? dayStart(query.desde) : dayStart(now);
    const to = query.hasta ? dayEnd(query.hasta) : dayEnd(now);
    const sales = await app.prisma.ventaDocumento.findMany({
      where: {
        createdAt: { gte: from, lte: to },
        estadoSunat: { not: "ANULADO" },
        ...(query.turnoId ? { turnoId: query.turnoId } : {}),
        ...(query.pisoId ? { orden: { mesaPrincipal: { pisoId: query.pisoId } } } : {}),
        ...(query.categoriaId
          ? { detalles: { some: { ordenDetalle: { producto: { categoriaId: query.categoriaId } } } } }
          : {}),
        ...(query.metodo ? { pagos: { some: { metodo: query.metodo } } } : {}),
      },
      include: { pagos: true },
    });
    const saleIds = sales.map(({ id }) => id);
    const [saleLines, alerts, lowStock] = await Promise.all([
      app.prisma.ventaDetalle.findMany({
        where: { ventaId: { in: saleIds } },
        select: { nombreSnap: true, cantidad: true, precioUnitSnap: true },
      }),
      app.prisma.auditoriaEvento.count({
        where: {
          createdAt: { gte: from, lte: to },
          accion: { in: ["ANULAR_ITEM", "MODIFICAR_ITEM", "DESCUENTO", "CORTESIA", "ANULAR_NOTA_VENTA"] },
        },
      }),
      app.prisma.producto.findMany({
        where: { activo: true, tipoControl: "STOCK_UNITARIO" },
        select: { id: true, nombre: true, sku: true, stockActual: true, stockMinimo: true },
        orderBy: { stockActual: "asc" },
      }),
    ]);
    const total = sales.reduce((sum, sale) => sum.plus(sale.total), new Prisma.Decimal(0));
    const orderIds = new Set(sales.map(({ ordenId }) => ordenId));
    const paymentTotals = Object.fromEntries(
      Object.values(MetodoPago).map((method) => [method, new Prisma.Decimal(0)]),
    ) as Record<MetodoPago, Prisma.Decimal>;
    for (const sale of sales) {
      for (const payment of sale.pagos) paymentTotals[payment.metodo] = paymentTotals[payment.metodo].plus(payment.monto);
    }
    const ranking = new Map<string, { cantidad: number; total: Prisma.Decimal }>();
    for (const line of saleLines) {
      const current = ranking.get(line.nombreSnap) ?? { cantidad: 0, total: new Prisma.Decimal(0) };
      current.cantidad += line.cantidad;
      current.total = current.total.plus(line.precioUnitSnap.mul(line.cantidad));
      ranking.set(line.nombreSnap, current);
    }
    const topProducts = [...ranking.entries()]
      .map(([nombre, value]) => ({ nombre, cantidad: value.cantidad, total: value.total.toFixed(2) }))
      .sort((a, b) => b.cantidad - a.cantidad || Number(b.total) - Number(a.total))
      .slice(0, 10);
    return {
      desde: from,
      hasta: to,
      ventasDelDia: total.toFixed(2),
      ticketPromedio: orderIds.size ? total.div(orderIds.size).toDecimalPlaces(2).toFixed(2) : "0.00",
      ordenesAtendidas: orderIds.size,
      alertas: alerts,
      pagos: Object.fromEntries(Object.entries(paymentTotals).map(([method, amount]) => [method, amount.toFixed(2)])),
      topProductos: topProducts,
      stockBajo: lowStock.filter((product) => product.stockActual <= product.stockMinimo),
    };
  });

  app.get("/api/reports/audit", {
    preHandler: [app.authenticate, app.authorize("reports:view")],
  }, async (request) => {
    const query = z.object({
      desde: z.coerce.date().optional(),
      hasta: z.coerce.date().optional(),
      accion: z.string().trim().max(80).optional(),
      turnoId: z.coerce.number().int().positive().optional(),
    }).parse(request.query);
    const shift = query.turnoId
      ? await app.prisma.turnoCaja.findUniqueOrThrow({ where: { id: query.turnoId }, select: { fechaApertura: true, fechaCierre: true } })
      : null;
    return app.prisma.auditoriaEvento.findMany({
      where: {
        ...(query.desde || query.hasta
          ? { createdAt: { ...(query.desde ? { gte: dayStart(query.desde) } : {}), ...(query.hasta ? { lte: dayEnd(query.hasta) } : {}) } }
          : {}),
        ...(shift ? { createdAt: { gte: shift.fechaApertura, ...(shift.fechaCierre ? { lte: shift.fechaCierre } : {}) } } : {}),
        ...(query.accion ? { accion: query.accion } : {}),
      },
      include: {
        usuario: { select: { nombre: true, username: true } },
        supervisor: { select: { nombre: true, username: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
  });
}
