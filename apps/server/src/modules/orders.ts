import bcrypt from "bcryptjs";
import { Prisma, type EstadoKds } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { HttpError } from "../errors.js";
import { z } from "zod";

const idSchema = z.coerce.number().int().positive();
const moneySchema = z.coerce.number().finite().min(0).max(99999999.99);
const modifierSelectionSchema = z.array(z.object({
  grupoId: z.number().int().positive(),
  opcionId: z.number().int().positive(),
})).max(40);
const activeOrderStates = ["ABIERTA", "PRECUENTA"] as const;
const orderInclude = {
  mesaPrincipal: {
    include: { piso: { include: { sede: { select: { id: true, nombre: true } } } } },
  },
  mesasUnidas: {
    include: { mesa: { include: { piso: { select: { id: true, nombre: true } } } } },
  },
  usuario: { select: { id: true, nombre: true, username: true } },
  rondas: {
    orderBy: { nroRonda: "asc" as const },
    include: {
      detalles: {
        where: { enviarAKds: true },
        include: { producto: { select: { id: true, sku: true, nombre: true, nombreCorto: true } } },
      },
    },
  },
  detalles: {
    where: { rondaId: null },
    include: { producto: { select: { id: true, sku: true, nombre: true, nombreCorto: true } } },
    orderBy: { createdAt: "asc" as const },
  },
};

export function requiresSupervisorPin(role: string, state: EstadoKds | null) {
  return role === "MOZO_CAJERO" && state !== null && state !== "PENDIENTE";
}

export function isValidKdsTransition(current: EstadoKds, next: EstadoKds) {
  return current === "PENDIENTE" && next === "EN_PREPARACION"
    || current === "EN_PREPARACION" && next === "LISTO"
    || current === "LISTO" && next === "ENTREGADO";
}

function currentOperator(request: FastifyRequest) {
  if (!request.currentUser) throw new HttpError("Autenticación requerida.", 401);
  return request.currentUser;
}

function asDecimal(value: number) {
  return new Prisma.Decimal(value.toFixed(2));
}

async function bumpOrderVersion(
  tx: Prisma.TransactionClient,
  orderId: number,
  expectedVersion: number,
) {
  const updated = await tx.orden.updateMany({
    where: { id: orderId, version: expectedVersion, estado: { in: [...activeOrderStates] } },
    data: { version: { increment: 1 } },
  });
  if (updated.count) return expectedVersion + 1;
  const exists = await tx.orden.findUnique({ where: { id: orderId }, select: { id: true, version: true, estado: true } });
  if (!exists) throw new HttpError("Orden no encontrada.", 404);
  if (exists.estado !== "ABIERTA" && exists.estado !== "PRECUENTA") {
    throw new HttpError("La orden ya no está activa.", 409);
  }
  throw new HttpError("La orden cambió en otra sesión. Recarga antes de continuar.", 409);
}

async function recalculateOrderTotal(tx: Prisma.TransactionClient, orderId: number) {
  const [details, order] = await Promise.all([
    tx.ordenDetalle.findMany({
      where: { ordenId: orderId, estadoItem: { not: "ANULADO" } },
      select: { cantidad: true, precioUnitSnap: true },
    }),
    tx.orden.findUniqueOrThrow({
      where: { id: orderId },
      select: { costoEnvase: true, costoEnvaseExtra: true, costoDelivery: true, descuentoMonto: true },
    }),
  ]);
  const linesTotal = details.reduce(
    (total, detail) => total.plus(detail.precioUnitSnap.mul(detail.cantidad)),
    new Prisma.Decimal(0),
  );
  const total = linesTotal
    .plus(order.costoEnvase)
    .plus(order.costoEnvaseExtra)
    .plus(order.costoDelivery)
    .minus(order.descuentoMonto);
  await tx.orden.update({ where: { id: orderId }, data: { total: Prisma.Decimal.max(total, 0) } });
}

async function readOrder(tx: Prisma.TransactionClient, id: number) {
  return tx.orden.findUniqueOrThrow({ where: { id }, include: orderInclude });
}

async function assertUnitStockAvailable(
  tx: Prisma.TransactionClient,
  orderId: number,
  product: { id: number; nombre: string; tipoControl: string; stockActual: number },
  desiredQty: number,
  excludeDetailId?: number,
) {
  if (product.tipoControl !== "STOCK_UNITARIO") return;
  const [reservedLines, paidLines] = await Promise.all([
    tx.ordenDetalle.findMany({
      where: {
        ordenId: orderId,
        productoId: product.id,
        estadoItem: { not: "ANULADO" },
        ...(excludeDetailId ? { id: { not: excludeDetailId } } : {}),
      },
      select: { cantidad: true },
    }),
    tx.ventaDetalle.findMany({
      where: {
        venta: { ordenId: orderId, estadoSunat: { not: "ANULADO" } },
        ordenDetalle: {
          productoId: product.id,
          ...(excludeDetailId ? { id: { not: excludeDetailId } } : {}),
        },
      },
      select: { cantidad: true },
    }),
  ]);
  const reservedTotal = reservedLines.reduce((sum, item) => sum + item.cantidad, 0);
  const paidTotal = paidLines.reduce((sum, item) => sum + item.cantidad, 0);
  const unpaidReserved = Math.max(0, reservedTotal - paidTotal);
  const available = Math.max(0, product.stockActual - unpaidReserved);
  if (desiredQty > available) {
    throw new HttpError(
      `Stock insuficiente para ${product.nombre} (disponible: ${available}).`,
      409,
      "STOCK_INSUFICIENTE",
    );
  }
}

async function resolveProductLine(
  tx: Prisma.TransactionClient,
  productId: number,
  selections: z.infer<typeof modifierSelectionSchema>,
) {
  const product = await tx.producto.findUnique({
    where: { id: productId },
    include: {
      modificadores: {
        include: { grupo: { include: { opciones: { where: { activo: true } } } } },
      },
    },
  });
  if (!product?.activo) throw new HttpError("El producto no existe o está inactivo.", 404);
  if (!product.disponibleHoy) throw new HttpError("El producto está agotado hoy.", 409);

  const groups = new Map(product.modificadores.map(({ grupo }) => [grupo.id, grupo]));
  const selectedByGroup = new Map<number, typeof selections>();
  const snapshots: Prisma.InputJsonObject[] = [];
  let unitPrice = product.precioVenta;
  for (const selection of selections) {
    const group = groups.get(selection.grupoId);
    const option = group?.opciones.find(({ id }) => id === selection.opcionId);
    if (!group || !option) throw new HttpError("La selección no pertenece a este producto.", 400);
    const chosen = selectedByGroup.get(group.id) ?? [];
    chosen.push(selection);
    selectedByGroup.set(group.id, chosen);
    snapshots.push({
      grupoId: group.id,
      grupo: group.nombre,
      opcionId: option.id,
      opcion: option.nombre,
      precioExtra: option.precioExtra.toFixed(2),
    });
    unitPrice = unitPrice.plus(option.precioExtra);
  }
  for (const group of groups.values()) {
    const selectedCount = selectedByGroup.get(group.id)?.length ?? 0;
    if (selectedCount < group.minSel || selectedCount > group.maxSel) {
      throw new HttpError(`Completa la selección de ${group.nombre}.`, 400);
    }
  }
  return {
    product,
    price: unitPrice,
    modifiers: snapshots.length ? snapshots : Prisma.JsonNull,
    sendToKitchen: product.destinoKds === "COCINA",
  };
}

function detailName(detail: {
  producto: { nombre: string } | null;
  nombrePersonalizado: string | null;
}) {
  return detail.producto?.nombre ?? detail.nombrePersonalizado ?? "Ítem";
}

async function authorizeMutation(
  request: FastifyRequest,
  tx: Prisma.TransactionClient,
  state: EstadoKds | null,
  supervisorPin: string | undefined,
  motivo: string,
) {
  const operator = currentOperator(request);
  if (!["ADMIN", "MOZO_CAJERO"].includes(operator.rol.codigo)) {
    throw new HttpError("Solo administración o caja pueden modificar ítems.", 403);
  }
  if (requiresSupervisorPin(operator.rol.codigo, state)) {
    if (!supervisorPin) throw new HttpError("Se requiere el PIN de un administrador.", 403);
    const admins = await tx.usuario.findMany({
      where: { activo: true, rol: { codigo: "ADMIN", activoF1: true } },
      select: { id: true, nombre: true, pinHash: true },
    });
    let supervisorId: number | undefined;
    for (const admin of admins) {
      if (await bcrypt.compare(supervisorPin, admin.pinHash)) {
        supervisorId = admin.id;
        break;
      }
    }
    if (!supervisorId) throw new HttpError("PIN de administrador inválido.", 403);
    return supervisorId;
  }
  if (!motivo.trim()) throw new HttpError("El motivo es obligatorio.", 400);
  return undefined;
}

async function audit(
  tx: Prisma.TransactionClient,
  request: FastifyRequest,
  action: string,
  entity: string,
  detail: Prisma.InputJsonValue,
  motivo: string,
  supervisorId?: number,
) {
  const operator = currentOperator(request);
  await tx.auditoriaEvento.create({
    data: {
      usuarioId: operator.id,
      supervisorId,
      accion: action,
      entidad: entity,
      detalleJson: detail,
      motivo,
    },
  });
}

async function updateOrderTablesState(
  tx: Prisma.TransactionClient,
  orderId: number,
  state: "OCUPADA" | "LISTO_COCINA",
) {
  const order = await tx.orden.findUniqueOrThrow({
    where: { id: orderId },
    select: { mesaPrincipalId: true, mesasUnidas: { select: { mesaId: true } } },
  });
  const ids = [
    ...(order.mesaPrincipalId ? [order.mesaPrincipalId] : []),
    ...order.mesasUnidas.map(({ mesaId }) => mesaId),
  ];
  if (ids.length) {
    await tx.mesa.updateMany({
      where: { id: { in: ids }, estado: { not: "PRECUENTA" } },
      data: { estado: state },
    });
  }
}

export async function registerOrderRoutes(app: FastifyInstance) {
  app.get("/api/orders/active", {
    preHandler: [app.authenticate, app.authorize("orders:view")],
  }, async () => app.prisma.orden.findMany({
    where: { estado: { in: [...activeOrderStates] } },
    include: orderInclude,
    orderBy: { createdAt: "asc" },
  }));

  app.get("/api/orders/:id", {
    preHandler: [app.authenticate, app.authorize("orders:view")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    return app.prisma.orden.findUniqueOrThrow({ where: { id }, include: orderInclude });
  });

  app.post("/api/orders", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request, reply) => {
    const body = z.object({
      tipo: z.enum(["MESA", "PARA_LLEVAR", "DELIVERY"]),
      mesaPrincipalId: idSchema.optional(),
      clienteNombre: z.string().trim().max(120).optional(),
      clienteTel: z.string().trim().max(40).optional(),
      direccionDelivery: z.string().trim().max(300).optional(),
      costoEnvase: moneySchema.default(0),
      costoDelivery: moneySchema.default(0),
    }).superRefine((value, context) => {
      if (value.tipo === "MESA" && !value.mesaPrincipalId) {
        context.addIssue({ code: "custom", path: ["mesaPrincipalId"], message: "Selecciona una mesa." });
      }
      if (value.tipo !== "MESA" && value.mesaPrincipalId) {
        context.addIssue({ code: "custom", path: ["mesaPrincipalId"], message: "Este tipo de orden no usa mesa." });
      }
      if (value.tipo === "DELIVERY" && !value.direccionDelivery?.trim()) {
        context.addIssue({ code: "custom", path: ["direccionDelivery"], message: "La dirección de delivery es obligatoria." });
      }
    }).parse(request.body);
    const operator = currentOperator(request);
    const code = await app.prisma.$transaction(async (tx) => {
      const shift = await tx.turnoCaja.findFirst({
        where: { estado: "ABIERTO" },
        orderBy: { fechaApertura: "desc" },
        select: { id: true },
      });
      if (!shift) {
        throw new HttpError(
          "Debes abrir un turno de caja antes de registrar pedidos.",
          409,
          "CAJA_CERRADA",
        );
      }
      const lastOrder = await tx.orden.findFirst({
        orderBy: { id: "desc" },
        select: { id: true },
      });
      const nextCode = `ORD-${String((lastOrder?.id ?? 0) + 1).padStart(6, "0")}`;
      if (body.tipo === "MESA") {
        const tableUpdate = await tx.mesa.updateMany({
          where: { id: body.mesaPrincipalId, activo: true, estado: "LIBRE" },
          data: { estado: "OCUPADA" },
        });
        if (!tableUpdate.count) throw new HttpError("La mesa ya no está libre. Actualiza el salón.", 409);
      }
      const initialExtras = body.costoEnvase + body.costoDelivery;
      const order = await tx.orden.create({
        data: {
          codigoCorto: nextCode,
          tipo: body.tipo,
          mesaPrincipalId: body.mesaPrincipalId,
          usuarioId: operator.id,
          turnoId: shift.id,
          clienteNombre: body.clienteNombre || null,
          clienteTel: body.clienteTel || null,
          direccionDelivery: body.direccionDelivery || null,
          costoEnvase: asDecimal(body.costoEnvase),
          costoDelivery: asDecimal(body.costoDelivery),
          total: asDecimal(initialExtras),
        },
      });
      return readOrder(tx, order.id);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId: code.id });
    return reply.code(201).send(code);
  });

  app.post("/api/orders/:id/cancel-empty", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const orderId = idSchema.parse((request.params as { id: string }).id);
    const operator = currentOperator(request);
    await app.prisma.$transaction(async (tx) => {
      const order = await tx.orden.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          codigoCorto: true,
          estado: true,
          mesaPrincipalId: true,
          mesasUnidas: { select: { mesaId: true } },
        },
      });
      if (!order) throw new HttpError("Orden no encontrada.", 404);
      if (order.estado !== "ABIERTA" && order.estado !== "PRECUENTA") {
        throw new HttpError("La orden ya no está activa.", 409);
      }
      const [activeItems, activeSales] = await Promise.all([
        tx.ordenDetalle.count({ where: { ordenId: orderId, estadoItem: { not: "ANULADO" } } }),
        tx.ventaDocumento.count({ where: { ordenId: orderId, estadoSunat: { not: "ANULADO" } } }),
      ]);
      if (activeItems > 0) {
        throw new HttpError("Solo se puede liberar directamente una orden sin ítems activos.", 409);
      }
      if (activeSales > 0) {
        throw new HttpError("No se puede cancelar una orden que ya tiene pagos emitidos.", 409);
      }
      await tx.orden.update({
        where: { id: orderId },
        data: { estado: "ANULADA", total: asDecimal(0), version: { increment: 1 } },
      });
      const tableIds = [
        ...(order.mesaPrincipalId ? [order.mesaPrincipalId] : []),
        ...order.mesasUnidas.map(({ mesaId }) => mesaId),
      ];
      if (tableIds.length) {
        await tx.mesa.updateMany({ where: { id: { in: tableIds } }, data: { estado: "LIBRE" } });
      }
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: operator.id,
          accion: "CANCELAR_ORDEN_VACIA",
          entidad: "ORDEN",
          detalleJson: { ordenId: orderId, codigoCorto: order.codigoCorto },
          motivo: "Liberación de orden vacía sin consumo.",
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId });
    return { cancelled: true, orderId };
  });

  app.post("/api/orders/:id/items", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request, reply) => {
    const orderId = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      version: z.number().int().positive(),
      productoId: idSchema.optional(),
      cantidad: z.number().int().min(1).max(99).default(1),
      modificadores: modifierSelectionSchema.default([]),
      notaCocina: z.string().trim().max(500).optional(),
      esPersonalizado: z.boolean().default(false),
      nombrePersonalizado: z.string().trim().min(1).max(160).optional(),
      precioUnitSnap: moneySchema.optional(),
      enviarAKds: z.boolean().optional(),
    }).superRefine((value, context) => {
      if (value.esPersonalizado && (!value.nombrePersonalizado || value.precioUnitSnap === undefined)) {
        context.addIssue({ code: "custom", message: "El ítem manual requiere descripción y precio." });
      }
      if (!value.esPersonalizado && !value.productoId) {
        context.addIssue({ code: "custom", message: "Selecciona un producto." });
      }
      if (value.esPersonalizado && value.productoId) {
        context.addIssue({ code: "custom", path: ["productoId"], message: "Un ítem manual no puede tener producto de catálogo." });
      }
    }).parse(request.body);
    const operator = currentOperator(request);
    const result = await app.prisma.$transaction(async (tx) => {
      await bumpOrderVersion(tx, orderId, body.version);
      let productId: number | null = null;
      let price: Prisma.Decimal;
      let modifiers: Prisma.InputJsonValue | typeof Prisma.JsonNull = Prisma.JsonNull;
      let sendToKitchen: boolean;
      if (body.esPersonalizado) {
        price = asDecimal(body.precioUnitSnap!);
        sendToKitchen = body.enviarAKds ?? true;
      } else {
        const line = await resolveProductLine(tx, body.productoId!, body.modificadores);
        await assertUnitStockAvailable(tx, orderId, line.product, body.cantidad);
        productId = line.product.id;
        price = line.price;
        modifiers = line.modifiers;
        sendToKitchen = line.sendToKitchen;
      }
      const item = await tx.ordenDetalle.create({
        data: {
          ordenId: orderId,
          productoId: productId,
          esPersonalizado: body.esPersonalizado,
          nombrePersonalizado: body.esPersonalizado ? body.nombrePersonalizado : null,
          enviarAKds: sendToKitchen,
          cantidad: body.cantidad,
          precioUnitSnap: price,
          modificadoresJson: modifiers,
          notaCocina: body.notaCocina || null,
        },
        include: { producto: { select: { id: true, nombre: true, nombreCorto: true } } },
      });
      if (body.esPersonalizado) {
        await audit(tx, request, "VENTA_LIBRE", "ORDEN_DETALLE", {
          ordenId: orderId,
          detalleId: item.id,
          nombre: body.nombrePersonalizado!,
          cantidad: body.cantidad,
          precioUnitSnap: price.toFixed(2),
          enviarAKds: body.enviarAKds ?? true,
        }, "Ítem personalizado agregado a la orden.");
      }
      await recalculateOrderTotal(tx, orderId);
      return { item, order: await readOrder(tx, orderId) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId, version: result.order.version });
    return reply.code(201).send(result);
  });

  app.patch("/api/orders/:orderId/items/:itemId/draft", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const params = z.object({ orderId: idSchema, itemId: idSchema }).parse(request.params);
    const body = z.object({
      version: z.number().int().positive(),
      cantidad: z.number().int().min(1).max(99).optional(),
      notaCocina: z.string().trim().max(500).optional(),
    }).refine((value) => value.cantidad !== undefined || value.notaCocina !== undefined, {
      message: "Indica el cambio del ítem.",
    }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      await bumpOrderVersion(tx, params.orderId, body.version);
      const item = await tx.ordenDetalle.findFirst({
        where: {
          id: params.itemId,
          ordenId: params.orderId,
          rondaId: null,
          enviadoAt: null,
          estadoItem: "ACTIVO",
        },
        include: { producto: { select: { id: true, nombre: true, tipoControl: true, stockActual: true } } },
      });
      if (!item) throw new HttpError("El ítem ya no está en borrador.", 409);
      if (body.cantidad !== undefined && item.producto && body.cantidad > item.cantidad) {
        await assertUnitStockAvailable(tx, params.orderId, item.producto, body.cantidad, item.id);
      }
      await tx.ordenDetalle.update({
        where: { id: item.id },
        data: {
          ...(body.cantidad !== undefined ? { cantidad: body.cantidad } : {}),
          ...(body.notaCocina !== undefined ? { notaCocina: body.notaCocina || null } : {}),
        },
      });
      await recalculateOrderTotal(tx, params.orderId);
      return readOrder(tx, params.orderId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId: params.orderId, version: result.version });
    return result;
  });

  app.delete("/api/orders/:orderId/items/:itemId/draft", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const params = z.object({ orderId: idSchema, itemId: idSchema }).parse(request.params);
    const { version } = z.object({ version: z.number().int().positive() }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      await bumpOrderVersion(tx, params.orderId, version);
      const item = await tx.ordenDetalle.findFirst({
        where: {
          id: params.itemId,
          ordenId: params.orderId,
          rondaId: null,
          enviadoAt: null,
          estadoItem: "ACTIVO",
        },
      });
      if (!item) throw new HttpError("El ítem ya no está en borrador.", 409);
      await tx.ordenDetalle.delete({ where: { id: item.id } });
      await recalculateOrderTotal(tx, params.orderId);
      return readOrder(tx, params.orderId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId: params.orderId, version: result.version });
    return result;
  });

  app.post("/api/orders/:id/send-round", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const orderId = idSchema.parse((request.params as { id: string }).id);
    const { version } = z.object({ version: z.number().int().positive() }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      await bumpOrderVersion(tx, orderId, version);
      const draftItems = await tx.ordenDetalle.findMany({
        where: { ordenId: orderId, rondaId: null, enviadoAt: null },
        orderBy: { createdAt: "asc" },
      });
      if (!draftItems.length) throw new HttpError("No hay ítems nuevos para enviar.", 409);
      const kitchenItems = draftItems.filter((item) => item.enviarAKds);
      const now = new Date();
      let round: Awaited<ReturnType<typeof tx.ordenRonda.create>> | null = null;
      if (kitchenItems.length) {
        const lastRound = await tx.ordenRonda.findFirst({
          where: { ordenId: orderId },
          orderBy: { nroRonda: "desc" },
          select: { nroRonda: true },
        });
        round = await tx.ordenRonda.create({
          data: {
            ordenId: orderId,
            nroRonda: (lastRound?.nroRonda ?? 0) + 1,
            detalles: { connect: kitchenItems.map(({ id }) => ({ id })) },
          },
        });
        await updateOrderTablesState(tx, orderId, "OCUPADA");
      }
      await tx.ordenDetalle.updateMany({
        where: { id: { in: draftItems.map(({ id }) => id) }, enviadoAt: null },
        data: { enviadoAt: now },
      });
      const roundWithItems = round
        ? await tx.ordenRonda.findUniqueOrThrow({
          where: { id: round.id },
          include: {
            detalles: {
              where: { enviarAKds: true },
              include: { producto: { select: { id: true, sku: true, nombre: true, nombreCorto: true } } },
            },
          },
        })
        : null;
      await recalculateOrderTotal(tx, orderId);
      return { round: roundWithItems, order: await readOrder(tx, orderId) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.round) {
      app.io.to("kds").emit("kds:new-round", result.round);
    }
    app.io.to("pos").emit("salon:updated", { orderId, version: result.order.version });
    return result;
  });

  app.post("/api/orders/:id/move-table", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const orderId = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      mesaId: idSchema,
      version: z.number().int().positive(),
    }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      const order = await tx.orden.findUniqueOrThrow({
        where: { id: orderId },
        select: { tipo: true, mesaPrincipalId: true, version: true },
      });
      if (order.tipo !== "MESA" || !order.mesaPrincipalId) {
        throw new HttpError("Solo una orden de mesa puede cambiar de mesa.", 400);
      }
      if (order.mesaPrincipalId === body.mesaId) throw new HttpError("La orden ya está en esa mesa.", 400);
      await bumpOrderVersion(tx, orderId, body.version);
      const update = await tx.mesa.updateMany({
        where: { id: body.mesaId, activo: true, estado: "LIBRE" },
        data: { estado: "OCUPADA" },
      });
      if (!update.count) throw new HttpError("La mesa destino ya no está libre.", 409);
      await tx.mesa.updateMany({
        where: { id: order.mesaPrincipalId, estado: { not: "PRECUENTA" } },
        data: { estado: "LIBRE" },
      });
      await tx.orden.update({ where: { id: orderId }, data: { mesaPrincipalId: body.mesaId } });
      return readOrder(tx, orderId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("kds").emit("kds:table-moved", {
      orderId,
      mesa: result.mesaPrincipal?.codigo,
      piso: result.mesaPrincipal?.piso.nombre,
    });
    app.io.to("pos").emit("salon:updated", { orderId, version: result.version });
    return result;
  });

  app.post("/api/orders/:id/merge-tables", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const orderId = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      mesaIds: z.array(idSchema).min(1).max(20),
      version: z.number().int().positive(),
    }).superRefine((value, context) => {
      if (new Set(value.mesaIds).size !== value.mesaIds.length) {
        context.addIssue({ code: "custom", path: ["mesaIds"], message: "No repitas mesas." });
      }
    }).parse(request.body);
    const order = await app.prisma.$transaction(async (tx) => {
      const current = await tx.orden.findUniqueOrThrow({
        where: { id: orderId },
        select: { tipo: true, mesaPrincipalId: true },
      });
      if (current.tipo !== "MESA" || !current.mesaPrincipalId) {
        throw new HttpError("Solo una orden de mesa puede unir mesas.", 400);
      }
      if (body.mesaIds.includes(current.mesaPrincipalId)) {
        throw new HttpError("La mesa principal ya pertenece a la orden.", 400);
      }
      await bumpOrderVersion(tx, orderId, body.version);
      const occupied = await tx.mesa.updateMany({
        where: { id: { in: body.mesaIds }, activo: true, estado: "LIBRE" },
        data: { estado: "OCUPADA" },
      });
      if (occupied.count !== body.mesaIds.length) {
        throw new HttpError("Una o más mesas ya no están libres.", 409);
      }
      await tx.ordenMesa.createMany({
        data: body.mesaIds.map((mesaId) => ({ ordenId: orderId, mesaId })),
      });
      return readOrder(tx, orderId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("pos").emit("salon:updated", { orderId, version: order.version });
    return order;
  });

  app.patch("/api/orders/:orderId/items/:itemId/modify", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const params = z.object({ orderId: idSchema, itemId: idSchema }).parse(request.params);
    const body = z.object({
      version: z.number().int().positive(),
      nuevoProductoId: idSchema.optional(),
      nuevoNombrePersonalizado: z.string().trim().min(1).max(160).optional(),
      nuevaCantidad: z.number().int().min(1).max(99),
      nuevosModificadores: modifierSelectionSchema.optional(),
      nuevaNotaCocina: z.string().trim().max(500).optional(),
      motivo: z.string().trim().min(1).max(500),
      supervisorPin: z.string().regex(/^\d{4}$/).optional(),
    }).refine((value) => value.nuevoProductoId !== undefined || value.nuevoNombrePersonalizado !== undefined || value.nuevaCantidad > 0
      || value.nuevaNotaCocina !== undefined || value.nuevosModificadores !== undefined, {
      message: "Indica al menos un cambio.",
    }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      await bumpOrderVersion(tx, params.orderId, body.version);
      const item = await tx.ordenDetalle.findFirst({
        where: { id: params.itemId, ordenId: params.orderId },
        include: { producto: { select: { nombre: true } }, ronda: { select: { id: true, estadoKds: true } } },
      });
      if (!item) throw new HttpError("Ítem no encontrado en esta orden.", 404);
      if (item.estadoItem === "ANULADO") throw new HttpError("El ítem ya está anulado.", 409);
      const supervisorId = await authorizeMutation(
        request, tx, item.ronda?.estadoKds ?? null, body.supervisorPin, body.motivo,
      );
      const oldSnapshot: Prisma.InputJsonObject = {
        nombreAnterior: detailName(item),
        cantidadAnterior: item.cantidad,
        modificadoresAnteriores: item.modificadoresJson === null
          ? null
          : JSON.parse(JSON.stringify(item.modificadoresJson)) as Prisma.InputJsonValue,
        notaAnterior: item.notaCocina,
      };
      let productId = item.productoId;
      let customName = item.nombrePersonalizado;
      let unitPrice = item.precioUnitSnap;
      let modifiers: Prisma.InputJsonValue | typeof Prisma.JsonNull = item.modificadoresJson === null
        ? Prisma.JsonNull
        : JSON.parse(JSON.stringify(item.modificadoresJson)) as Prisma.InputJsonValue;
      let sendToKitchen = item.enviarAKds;
      if (body.nuevoProductoId !== undefined) {
        const selection = body.nuevosModificadores ?? [];
        const line = await resolveProductLine(tx, body.nuevoProductoId, selection);
        await assertUnitStockAvailable(tx, params.orderId, line.product, body.nuevaCantidad, item.id);
        productId = line.product.id;
        customName = null;
        unitPrice = line.price;
        modifiers = line.modifiers;
        sendToKitchen = line.sendToKitchen;
      } else if (body.nuevoNombrePersonalizado !== undefined) {
        productId = null;
        customName = body.nuevoNombrePersonalizado;
        sendToKitchen = item.enviarAKds;
      } else if (item.productoId) {
        const existingProduct = await tx.producto.findUnique({
          where: { id: item.productoId },
          select: { id: true, nombre: true, tipoControl: true, stockActual: true },
        });
        if (existingProduct && body.nuevaCantidad > item.cantidad) {
          await assertUnitStockAvailable(tx, params.orderId, existingProduct, body.nuevaCantidad, item.id);
        }
        if (body.nuevosModificadores !== undefined) {
          const line = await resolveProductLine(tx, item.productoId, body.nuevosModificadores);
          unitPrice = line.price;
          modifiers = line.modifiers;
        }
      }
      await tx.ordenDetalle.update({
        where: { id: item.id },
        data: {
          productoId: productId,
          nombrePersonalizado: customName,
          cantidad: body.nuevaCantidad,
          precioUnitSnap: unitPrice,
          modificadoresJson: modifiers,
          notaCocina: body.nuevaNotaCocina === undefined ? item.notaCocina : body.nuevaNotaCocina || null,
          enviarAKds: sendToKitchen,
          estadoItem: "MODIFICADO",
          reemplazadoDeJson: oldSnapshot,
        },
      });
      if (item.ronda?.id) {
        await tx.ordenRonda.update({
          where: { id: item.ronda.id },
          data: { alertaModificado: true },
        });
      }
      await audit(tx, request, "MODIFICAR_ITEM", "ORDEN_DETALLE", {
        ordenId: params.orderId,
        detalleId: item.id,
        antes: oldSnapshot,
        despues: {
          nombre: body.nuevoProductoId ? (await tx.producto.findUniqueOrThrow({
            where: { id: body.nuevoProductoId },
            select: { nombre: true },
          })).nombre : customName ?? detailName(item),
          cantidad: body.nuevaCantidad,
          notaCocina: body.nuevaNotaCocina === undefined ? item.notaCocina : body.nuevaNotaCocina,
        },
      }, body.motivo, supervisorId);
      await recalculateOrderTotal(tx, params.orderId);
      return {
        order: await readOrder(tx, params.orderId),
        roundId: item.ronda?.id ?? null,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.roundId) {
      const round = await app.prisma.ordenRonda.findUniqueOrThrow({
        where: { id: result.roundId },
        include: { detalles: { where: { enviarAKds: true }, include: { producto: true } } },
      });
      app.io.to("kds").emit("kds:round-modified", round);
    }
    app.io.to("pos").emit("salon:updated", { orderId: params.orderId, version: result.order.version });
    return result.order;
  });

  app.patch("/api/orders/:orderId/items/:itemId/cancel", {
    preHandler: [app.authenticate, app.authorize("orders:manage")],
  }, async (request) => {
    const params = z.object({ orderId: idSchema, itemId: idSchema }).parse(request.params);
    const body = z.object({
      version: z.number().int().positive(),
      motivo: z.string().trim().min(1).max(500),
      supervisorPin: z.string().regex(/^\d{4}$/).optional(),
    }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      await bumpOrderVersion(tx, params.orderId, body.version);
      const item = await tx.ordenDetalle.findFirst({
        where: { id: params.itemId, ordenId: params.orderId },
        include: { producto: { select: { nombre: true } }, ronda: { select: { id: true, estadoKds: true } } },
      });
      if (!item) throw new HttpError("Ítem no encontrado en esta orden.", 404);
      if (item.estadoItem === "ANULADO") throw new HttpError("El ítem ya está anulado.", 409);
      const supervisorId = await authorizeMutation(
        request, tx, item.ronda?.estadoKds ?? null, body.supervisorPin, body.motivo,
      );
      const before: Prisma.InputJsonObject = {
        nombreAnterior: detailName(item),
        cantidadAnterior: item.cantidad,
        modificadoresAnteriores: item.modificadoresJson === null
          ? null
          : JSON.parse(JSON.stringify(item.modificadoresJson)) as Prisma.InputJsonValue,
        notaAnterior: item.notaCocina,
      };
      await tx.ordenDetalle.update({
        where: { id: item.id },
        data: { estadoItem: "ANULADO", reemplazadoDeJson: before },
      });
      await audit(tx, request, "ANULAR_ITEM", "ORDEN_DETALLE", {
        ordenId: params.orderId,
        detalleId: item.id,
        antes: before,
      }, body.motivo, supervisorId);
      await recalculateOrderTotal(tx, params.orderId);
      return { order: await readOrder(tx, params.orderId), roundId: item.ronda?.id ?? null };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (result.roundId) {
      app.io.to("kds").emit("kds:item-cancelled", {
        orderId: params.orderId,
        roundId: result.roundId,
        itemId: params.itemId,
        motivo: body.motivo,
      });
    }
    app.io.to("pos").emit("salon:updated", { orderId: params.orderId, version: result.order.version });
    return result.order;
  });

  app.get("/api/kds/rounds/active", {
    preHandler: [app.authenticate, app.authorize("kds:view")],
  }, async () => app.prisma.ordenRonda.findMany({
    where: {
      estadoKds: { not: "ENTREGADO" },
      orden: { estado: { in: [...activeOrderStates] } },
    },
    include: {
      orden: {
        include: {
          mesaPrincipal: { include: { piso: true } },
          usuario: { select: { id: true, nombre: true } },
        },
      },
      detalles: {
        where: { enviarAKds: true },
        include: { producto: { select: { id: true, sku: true, nombre: true, nombreCorto: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ enviadoAt: "asc" }, { nroRonda: "asc" }],
  }));

  app.get("/api/kds/summary", {
    preHandler: [app.authenticate, app.authorize("kds:view")],
  }, async () => {
    const items = await app.prisma.ordenDetalle.findMany({
      where: {
        enviarAKds: true,
        estadoItem: { not: "ANULADO" },
        ronda: { estadoKds: { in: ["PENDIENTE", "EN_PREPARACION"] }, orden: { estado: { in: [...activeOrderStates] } } },
      },
      select: {
        cantidad: true,
        nombrePersonalizado: true,
        producto: { select: { nombre: true } },
      },
    });
    const totals = new Map<string, number>();
    for (const item of items) {
      const name = item.producto?.nombre ?? item.nombrePersonalizado ?? "Ítem";
      totals.set(name, (totals.get(name) ?? 0) + item.cantidad);
    }
    return [...totals.entries()]
      .map(([nombre, cantidad]) => ({ nombre, cantidad }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  });

  app.patch("/api/kds/rounds/:id/status", {
    preHandler: [app.authenticate, app.authorize("kds:manage")],
  }, async (request) => {
    const roundId = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      estadoKds: z.enum(["EN_PREPARACION", "LISTO", "ENTREGADO"]),
      version: z.number().int().positive(),
    }).parse(request.body);
    const result = await app.prisma.$transaction(async (tx) => {
      const round = await tx.ordenRonda.findUniqueOrThrow({
        where: { id: roundId },
        include: { orden: { select: { id: true, version: true } } },
      });
      if (!isValidKdsTransition(round.estadoKds, body.estadoKds)) {
        throw new HttpError("La ronda ya cambió o la transición no es válida.", 409);
      }
      await bumpOrderVersion(tx, round.ordenId, body.version);
      const updated = await tx.ordenRonda.update({
        where: { id: roundId },
        data: {
          estadoKds: body.estadoKds,
          ...(body.estadoKds === "LISTO" ? { listoAt: new Date() } : {}),
        },
        include: {
          orden: {
            include: {
              mesaPrincipal: { include: { piso: true } },
              usuario: { select: { id: true, nombre: true } },
            },
          },
          detalles: {
            where: { enviarAKds: true },
            include: { producto: { select: { id: true, sku: true, nombre: true, nombreCorto: true } } },
          },
        },
      });
      const activeRounds = await tx.ordenRonda.findMany({
        where: { ordenId: round.ordenId, estadoKds: { not: "ENTREGADO" } },
        select: { estadoKds: true },
      });
      if (body.estadoKds === "LISTO" && activeRounds.every(({ estadoKds }) => ["LISTO", "ENTREGADO"].includes(estadoKds))) {
        await updateOrderTablesState(tx, round.ordenId, "LISTO_COCINA");
      } else if (body.estadoKds !== "ENTREGADO") {
        await updateOrderTablesState(tx, round.ordenId, "OCUPADA");
      }
      return { round: updated, orderVersion: body.version + 1 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    app.io.to("kds").emit("kds:status-changed", result.round);
    app.io.to("pos").emit("kds:status-changed", {
      roundId,
      orderId: result.round.ordenId,
      estadoKds: result.round.estadoKds,
      version: result.orderVersion,
    });
    app.io.to("pos").emit("salon:updated", { orderId: result.round.ordenId, version: result.orderVersion });
    return result.round;
  });
}
