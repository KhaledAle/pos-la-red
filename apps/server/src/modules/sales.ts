import bcrypt from "bcryptjs";
import { Prisma, type FormaPagoConfig } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { HttpError } from "../errors.js";
import { ensureDefaultPaymentMethods } from "./payment-methods.js";
import { z } from "zod";

const idSchema = z.coerce.number().int().positive();
const moneySchema = z.coerce.number().finite().min(0).max(99999999.99);
const paymentSchema = z.object({
  metodo: z.string().trim().min(2).max(40).transform((v) => v.toUpperCase()),
  monto: moneySchema,
  recibido: moneySchema.optional(),
  nroOperacion: z.string().trim().max(120).optional(),
});
const saleInclude = {
  pagos: {
    orderBy: { id: "asc" as const },
    include: { formaPago: { select: { id: true, codigo: true, nombre: true } } },
  },
  detalles: { orderBy: { id: "asc" as const } },
  orden: {
    select: {
      id: true,
      codigoCorto: true,
      tipo: true,
      costoEnvase: true,
      costoEnvaseExtra: true,
      costoDelivery: true,
      descuentoMonto: true,
      total: true,
      mesaPrincipal: { select: { codigo: true } },
    },
  },
  turno: { select: { id: true, usuario: { select: { nombre: true } } } },
};

function decimal(value: number) {
  return new Prisma.Decimal(value.toFixed(2));
}

function roundMoney(value: Prisma.Decimal) {
  return value.toDecimalPlaces(2);
}

async function currentOpenShift(tx: Prisma.TransactionClient) {
  const shift = await tx.turnoCaja.findFirst({ where: { estado: "ABIERTO" }, orderBy: { fechaApertura: "desc" } });
  if (!shift) throw new HttpError("Abre un turno de caja antes de cobrar.", 409);
  return shift;
}

async function findAdminByPin(tx: Prisma.TransactionClient, pin: string) {
  const admins = await tx.usuario.findMany({
    where: { activo: true, rol: { codigo: "ADMIN", activoF1: true } },
    select: { id: true, nombre: true, pinHash: true },
  });
  for (const admin of admins) {
    if (await bcrypt.compare(pin, admin.pinHash)) return admin;
  }
  return null;
}

async function paidAmount(tx: Prisma.TransactionClient, orderId: number) {
  const sales = await tx.ventaDocumento.findMany({
    where: { ordenId: orderId, estadoSunat: { not: "ANULADO" } },
    select: { total: true },
  });
  return sales.reduce((sum, sale) => sum.plus(sale.total), new Prisma.Decimal(0));
}

async function remainingLines(tx: Prisma.TransactionClient, orderId: number) {
  const [lines, sales] = await Promise.all([
    tx.ordenDetalle.findMany({
      where: { ordenId: orderId, estadoItem: { not: "ANULADO" } },
      include: { producto: { select: { id: true, nombre: true, tipoControl: true, stockActual: true } } },
      orderBy: { id: "asc" },
    }),
    tx.ventaDetalle.findMany({
      where: { venta: { ordenId: orderId, estadoSunat: { not: "ANULADO" } }, ordenDetalleId: { not: null } },
      select: { ordenDetalleId: true, cantidad: true },
    }),
  ]);
  const paidByLine = new Map<number, number>();
  for (const saleLine of sales) {
    const lineId = saleLine.ordenDetalleId;
    if (lineId !== null) paidByLine.set(lineId, (paidByLine.get(lineId) ?? 0) + saleLine.cantidad);
  }
  return lines.flatMap((line) => {
    const quantity = line.cantidad - (paidByLine.get(line.id) ?? 0);
    return quantity > 0 ? [{ ...line, quantity }] : [];
  });
}

function paymentRecords(
  payments: z.infer<typeof paymentSchema>[],
  total: Prisma.Decimal,
  methodsByCode: Map<string, FormaPagoConfig>,
) {
  const sum = payments.reduce((amount, payment) => amount.plus(decimal(payment.monto)), new Prisma.Decimal(0));
  if (sum.comparedTo(total) !== 0) throw new HttpError("La suma de los medios de pago debe igualar el total.", 400);
  return payments.map((payment) => {
    const config = methodsByCode.get(payment.metodo);
    if (!config || !config.activo) {
      throw new HttpError(`La forma de pago ${payment.metodo} no está activa o no existe.`, 400);
    }
    const amount = decimal(payment.monto);
    if (config.esEfectivo) {
      const received = payment.recibido === undefined ? amount : decimal(payment.recibido);
      if (received.lessThan(amount)) throw new HttpError("El efectivo recibido no cubre el monto indicado.", 400);
      return {
        metodo: config.codigo,
        formaPagoId: config.id,
        monto: amount,
        recibido: received,
        vuelto: received.minus(amount),
        nroOperacion: payment.nroOperacion || null,
      };
    }
    const reference = payment.nroOperacion?.trim() || null;
    if (config.requiereReferencia && !reference) {
      throw new HttpError(`Ingresa el código de operación o referencia para ${config.nombre}.`, 400);
    }
    return {
      metodo: config.codigo,
      formaPagoId: config.id,
      monto: amount,
      recibido: null,
      vuelto: null,
      nroOperacion: reference,
    };
  });
}

export async function registerSalesRoutes(app: FastifyInstance) {
  app.post("/api/orders/:id/precuenta", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const order = await app.prisma.$transaction(async (tx) => {
      const current = await tx.orden.findUnique({ where: { id }, select: { id: true, estado: true, version: true, mesaPrincipalId: true, mesasUnidas: { select: { mesaId: true } } } });
      if (!current) throw new HttpError("Orden no encontrada.", 404);
      if (current.estado !== "ABIERTA" && current.estado !== "PRECUENTA") {
        throw new HttpError("Solo se puede emitir precuenta de una orden activa.", 409);
      }
      const updated = await tx.orden.update({
        where: { id },
        data: { estado: "PRECUENTA", version: { increment: 1 } },
        include: { mesaPrincipal: true },
      });
      const tableIds = [...(current.mesaPrincipalId ? [current.mesaPrincipalId] : []), ...current.mesasUnidas.map(({ mesaId }) => mesaId)];
      if (tableIds.length) await tx.mesa.updateMany({ where: { id: { in: tableIds } }, data: { estado: "PRECUENTA" } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId: id, version: order.version });
    return order;
  });

  app.post("/api/orders/:id/container-extra", {
    preHandler: [app.authenticate, app.authorize("sales:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      version: z.number().int().positive(),
      monto: moneySchema.refine((value) => value > 0).default(1),
    }).parse(request.body);
    const updated = await app.prisma.$transaction(async (tx) => {
      const order = await tx.orden.findUnique({ where: { id } });
      if (!order || !["ABIERTA", "PRECUENTA"].includes(order.estado)) throw new HttpError("La orden no está activa.", 409);
      if (order.version !== body.version) throw new HttpError("La orden cambió en otra sesión. Recarga antes de continuar.", 409);
      const next = await tx.orden.update({
        where: { id },
        data: {
          costoEnvaseExtra: { increment: decimal(body.monto) },
          total: { increment: decimal(body.monto) },
          version: { increment: 1 },
        },
      });
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: request.currentUser!.id,
          accion: "ENVASE_EXTRA",
          entidad: "ORDEN",
          detalleJson: { ordenId: id, monto: body.monto.toFixed(2) },
        },
      });
      return next;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId: id, version: updated.version });
    return updated;
  });

  app.post("/api/orders/:id/discount", {
    preHandler: [app.authenticate, app.authorize("sales:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      version: z.number().int().positive(),
      tipo: z.enum(["PORCENTAJE", "MONTO", "CORTESIA"]),
      valor: moneySchema,
      motivo: z.string().trim().min(1).max(500),
      supervisorPin: z.string().regex(/^\d{4}$/),
    }).superRefine((value, context) => {
      if (value.tipo !== "CORTESIA" && value.valor <= 0) {
        context.addIssue({ code: "custom", path: ["valor"], message: "El descuento debe ser mayor que cero." });
      }
      if (value.tipo === "PORCENTAJE" && value.valor > 100) {
        context.addIssue({ code: "custom", path: ["valor"], message: "El porcentaje máximo es 100%." });
      }
    }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      const order = await tx.orden.findUnique({ where: { id } });
      if (!order || !["ABIERTA", "PRECUENTA"].includes(order.estado)) throw new HttpError("La orden no está activa.", 409);
      if (order.version !== body.version) throw new HttpError("La orden cambió en otra sesión. Recarga antes de continuar.", 409);
      if ((await paidAmount(tx, id)).greaterThan(0)) throw new HttpError("No se puede cambiar el descuento después de un pago parcial.", 409);

      const activeDetails = await tx.ordenDetalle.findMany({
        where: { ordenId: id, estadoItem: { not: "ANULADO" } },
        select: { cantidad: true, precioUnitSnap: true },
      });
      const linesGross = activeDetails.reduce(
        (sum, detail) => sum.plus(detail.precioUnitSnap.mul(detail.cantidad)),
        new Prisma.Decimal(0),
      );
      const grossTotal = roundMoney(
        linesGross
          .plus(order.costoEnvase)
          .plus(order.costoEnvaseExtra)
          .plus(order.costoDelivery),
      );

      if (body.tipo === "MONTO" && decimal(body.valor).greaterThan(grossTotal)) {
        throw new HttpError("El descuento no puede superar el total bruto de la orden.", 400);
      }
      const supervisor = await findAdminByPin(tx, body.supervisorPin);
      if (!supervisor) throw new HttpError("PIN de administrador inválido.", 403);
      let discount = body.tipo === "CORTESIA"
        ? grossTotal
        : body.tipo === "PORCENTAJE"
          ? grossTotal.mul(decimal(body.valor)).div(100)
          : decimal(body.valor);
      discount = roundMoney(Prisma.Decimal.min(discount, grossTotal));
      const nextTotal = Prisma.Decimal.max(grossTotal.minus(discount), 0);
      const updated = await tx.orden.update({
        where: { id },
        data: { descuentoMonto: discount, total: nextTotal, version: { increment: 1 } },
      });
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: request.currentUser!.id,
          supervisorId: supervisor.id,
          accion: body.tipo === "CORTESIA" ? "CORTESIA" : "DESCUENTO",
          entidad: "ORDEN",
          detalleJson: {
            ordenId: id,
            tipo: body.tipo,
            valor: body.valor,
            totalBruto: grossTotal.toFixed(2),
            descuento: discount.toFixed(2),
            totalNeto: nextTotal.toFixed(2),
          },
          motivo: body.motivo,
        },
      });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId: id, version: result.version });
    return result;
  });

  app.post("/api/sales/checkout", {
    preHandler: [app.authenticate, app.authorize("sales:manage")],
  }, async (request, reply) => {
    const body = z.object({
      ordenId: idSchema,
      version: z.number().int().positive(),
      monto: moneySchema.optional(),
      lineas: z.array(z.object({ ordenDetalleId: idSchema, cantidad: z.number().int().positive().max(99) })).max(100).optional(),
      pagos: z.array(paymentSchema).max(6),
    }).parse(request.body);
    const operator = request.currentUser!;
    const result = await app.prisma.$transaction(async (tx) => {
      const order = await tx.orden.findUnique({ where: { id: body.ordenId } });
      if (!order || !["ABIERTA", "PRECUENTA"].includes(order.estado)) throw new HttpError("La orden no está activa.", 409);
      if (order.version !== body.version) throw new HttpError("La orden cambió en otra sesión. Recarga antes de cobrar.", 409);
      const shift = await currentOpenShift(tx);
      const priorPaid = await paidAmount(tx, order.id);
      const outstanding = Prisma.Decimal.max(order.total.minus(priorPaid), 0);
      const freeCourtesy = order.total.isZero() && order.descuentoMonto.greaterThan(0);
      if (outstanding.isZero() && !freeCourtesy) throw new HttpError("La orden ya está pagada.", 409);

      const availableLines = await remainingLines(tx, order.id);
      let selected: typeof availableLines;
      let expected: Prisma.Decimal;
      if (body.lineas?.length) {
        const requested = new Map<number, number>();
        for (const line of body.lineas) requested.set(line.ordenDetalleId, (requested.get(line.ordenDetalleId) ?? 0) + line.cantidad);
        selected = [];
        for (const [lineId, quantity] of requested) {
          const line = availableLines.find((candidate) => candidate.id === lineId);
          if (!line || quantity > line.quantity) throw new HttpError("La cantidad seleccionada ya no está disponible para cobrar.", 409);
          selected.push({ ...line, quantity });
        }
        const lineGross = selected.reduce(
          (sum, line) => sum.plus(line.precioUnitSnap.mul(line.quantity)),
          new Prisma.Decimal(0),
        );
        const isAllRemaining = selected.reduce((sum, line) => sum + line.quantity, 0)
          === availableLines.reduce((sum, line) => sum + line.quantity, 0)
          && selected.length === availableLines.length;
        if (isAllRemaining) expected = outstanding;
        else {
          const allLinesGross = availableLines.reduce(
            (sum, line) => sum.plus(line.precioUnitSnap.mul(line.quantity)),
            new Prisma.Decimal(0),
          );
          const discount = allLinesGross.isZero()
            ? new Prisma.Decimal(0)
            : order.descuentoMonto.mul(lineGross).div(allLinesGross);
          expected = roundMoney(Prisma.Decimal.min(lineGross.minus(discount), outstanding));
        }
        if (!isAllRemaining && expected.isZero()) throw new HttpError("Los ítems seleccionados no tienen saldo por cobrar.", 409);
      } else {
        expected = body.monto === undefined ? outstanding : decimal(body.monto);
        if (expected.lessThan(0) || expected.equals(0) && !freeCourtesy || expected.greaterThan(outstanding)) {
          throw new HttpError("El monto a cobrar supera el saldo pendiente o es cero.", 400);
        }
        selected = expected.equals(outstanding) ? availableLines : [];
      }

      await ensureDefaultPaymentMethods(tx);
      const paymentMethods = await tx.formaPagoConfig.findMany({ where: { activo: true } });
      const methodsByCode = new Map(paymentMethods.map((method) => [method.codigo, method]));
      const payments = paymentRecords(body.pagos, expected, methodsByCode);

      if (body.monto !== undefined && !body.lineas?.length && !expected.equals(decimal(body.monto))) {
        throw new HttpError("El monto solicitado no coincide con los pagos recibidos.", 400);
      }

      const config = await tx.organizacionConfig.findUniqueOrThrow({ where: { id: 1 } });
      const next = await tx.ventaDocumento.aggregate({
        where: { serie: config.serieNotaVenta },
        _max: { correlativo: true },
      });
      const correlativo = (next._max.correlativo ?? 0) + 1;
      const subtotal = roundMoney(expected.div(1.18));
      const igv = roundMoney(expected.minus(subtotal));

      const detailCreates = selected.length
        ? selected.map((line) => ({
          ordenDetalleId: line.id,
          nombreSnap: line.producto?.nombre ?? line.nombrePersonalizado ?? "Venta libre",
          cantidad: line.quantity,
          precioUnitSnap: line.precioUnitSnap,
        }))
        : expected.greaterThan(0)
          ? [{
            ordenDetalleId: null,
            nombreSnap: `Pago parcial · División de cuenta (${order.codigoCorto})`,
            cantidad: 1,
            precioUnitSnap: expected,
          }]
          : [];

      const sale = await tx.ventaDocumento.create({
        data: {
          ordenId: order.id,
          turnoId: shift.id,
          tipoDoc: "NOTA_VENTA",
          serie: config.serieNotaVenta,
          correlativo,
          subtotal,
          igv,
          total: expected,
          estadoSunat: "NO_APLICA",
          pagos: { create: payments },
          detalles: { create: detailCreates },
        },
        include: saleInclude,
      });

      for (const line of selected) {
        if (line.producto?.tipoControl !== "STOCK_UNITARIO" || !line.productoId) continue;
        const stock = await tx.producto.updateMany({
          where: { id: line.productoId, stockActual: { gte: line.quantity } },
          data: { stockActual: { decrement: line.quantity } },
        });
        if (stock.count !== 1) throw new HttpError(`Stock insuficiente para ${line.producto?.nombre ?? "el producto"}.`, 409);
        await tx.movimientoInventario.create({
          data: {
            productoId: line.productoId,
            tipo: "VENTA",
            cantidad: line.quantity,
            stockAntes: line.producto.stockActual,
            stockDespues: line.producto.stockActual - line.quantity,
            referencia: `${sale.serie}-${String(sale.correlativo).padStart(6, "0")}`,
          },
        });
      }

      const totalPaid = priorPaid.plus(expected);
      const settled = totalPaid.greaterThanOrEqualTo(order.total);
      const updatedOrder = await tx.orden.update({
        where: { id: order.id },
        data: {
          turnoId: shift.id,
          estado: settled ? "PAGADA" : order.estado,
          version: { increment: 1 },
        },
        select: {
          id: true,
          estado: true,
          version: true,
          mesaPrincipalId: true,
          mesasUnidas: { select: { mesaId: true } },
        },
      });
      if (settled) {
        const tableIds = [
          ...(updatedOrder.mesaPrincipalId ? [updatedOrder.mesaPrincipalId] : []),
          ...updatedOrder.mesasUnidas.map(({ mesaId }) => mesaId),
        ];
        if (tableIds.length) await tx.mesa.updateMany({ where: { id: { in: tableIds } }, data: { estado: "LIBRE" } });
      }
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: operator.id,
          accion: "COBRAR_ORDEN",
          entidad: "VENTA",
          detalleJson: {
            ventaId: sale.id,
            ordenId: order.id,
            total: expected.toFixed(2),
            correlativo,
            pagadaCompleta: settled,
          },
        },
      });
      return { sale, order: updatedOrder, settled };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId: body.ordenId, version: result.order.version });
    return reply.code(201).send({ ...result.sale, ordenLiquidada: result.settled });
  });

  app.get("/api/sales", {
    preHandler: [app.authenticate, app.authorize("sales:view")],
  }, async (request) => {
    const query = z.object({
      desde: z.coerce.date().optional(),
      hasta: z.coerce.date().optional(),
      turnoId: idSchema.optional(),
      ordenId: idSchema.optional(),
      pisoId: idSchema.optional(),
      categoriaId: idSchema.optional(),
      metodo: z.string().trim().min(1).max(40).transform((v) => v.toUpperCase()).optional(),
    }).parse(request.query);
    return app.prisma.ventaDocumento.findMany({
      where: {
        ...(query.desde || query.hasta ? { createdAt: { ...(query.desde ? { gte: query.desde } : {}), ...(query.hasta ? { lte: query.hasta } : {}) } } : {}),
        ...(query.turnoId ? { turnoId: query.turnoId } : {}),
        ...(query.ordenId ? { ordenId: query.ordenId } : {}),
        ...(query.metodo ? { pagos: { some: { metodo: query.metodo } } } : {}),
        ...(query.pisoId ? { orden: { mesaPrincipal: { pisoId: query.pisoId } } } : {}),
        ...(query.categoriaId
          ? { detalles: { some: { ordenDetalle: { producto: { categoriaId: query.categoriaId } } } } }
          : {}),
      },
      include: saleInclude,
      orderBy: { createdAt: "desc" },
      take: 500,
    });
  });

  app.get("/api/sales/:id", {
    preHandler: [app.authenticate, app.authorize("sales:view")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    return app.prisma.ventaDocumento.findUniqueOrThrow({ where: { id }, include: saleInclude });
  });

  app.post("/api/sales/:id/cancel", {
    preHandler: [app.authenticate, app.authorize("sales:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      motivo: z.string().trim().min(1).max(500),
      supervisorPin: z.string().regex(/^\d{4}$/),
    }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      const sale = await tx.ventaDocumento.findUnique({
        where: { id },
        include: { detalles: { include: { ordenDetalle: { include: { producto: true } } } } },
      });
      if (!sale || sale.estadoSunat === "ANULADO") throw new HttpError("La nota no existe o ya fue anulada.", 409);
      const admin = await findAdminByPin(tx, body.supervisorPin);
      if (!admin) throw new HttpError("PIN de administrador inválido.", 403);
      const cancelled = await tx.ventaDocumento.update({
        where: { id },
        data: { estadoSunat: "ANULADO", motivoAnulacion: body.motivo },
        include: saleInclude,
      });
      for (const detail of sale.detalles) {
        const product = detail.ordenDetalle?.producto;
        if (product?.tipoControl !== "STOCK_UNITARIO") continue;
        const updated = await tx.producto.update({
          where: { id: product.id },
          data: { stockActual: { increment: detail.cantidad } },
          select: { stockActual: true },
        });
        await tx.movimientoInventario.create({
          data: {
            productoId: product.id,
            tipo: "ANULACION",
            cantidad: detail.cantidad,
            stockAntes: updated.stockActual - detail.cantidad,
            stockDespues: updated.stockActual,
            referencia: `${sale.serie}-${String(sale.correlativo).padStart(6, "0")}`,
          },
        });
      }
      const stillPaid = await paidAmount(tx, sale.ordenId);
      const order = await tx.orden.findUniqueOrThrow({
        where: { id: sale.ordenId },
        select: { id: true, total: true, estado: true, version: true, mesaPrincipalId: true, mesasUnidas: { select: { mesaId: true } } },
      });
      let version = order.version;
      if (order.estado === "PAGADA" && stillPaid.lessThan(order.total)) {
        const reopened = await tx.orden.update({
          where: { id: order.id },
          data: { estado: "ABIERTA", version: { increment: 1 } },
          select: { version: true },
        });
        version = reopened.version;
        const tableIds = [...(order.mesaPrincipalId ? [order.mesaPrincipalId] : []), ...order.mesasUnidas.map(({ mesaId }) => mesaId)];
        if (tableIds.length) await tx.mesa.updateMany({ where: { id: { in: tableIds } }, data: { estado: "OCUPADA" } });
      }
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: request.currentUser!.id,
          supervisorId: admin.id,
          accion: "ANULAR_NOTA_VENTA",
          entidad: "VENTA",
          detalleJson: { ventaId: id, correlativo: sale.correlativo, total: sale.total.toFixed(2) },
          motivo: body.motivo,
        },
      });
      return { sale: cancelled, orderId: order.id, version };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId: result.orderId, version: result.version });
    return result.sale;
  });
}
