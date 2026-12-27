import { Prisma } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { HttpError } from "../errors.js";
import { z } from "zod";

const idSchema = z.coerce.number().int().positive();
const supplierSchema = z.object({
  ruc: z.string().trim().regex(/^\d{11}$/).nullable().optional(),
  razonSocial: z.string().trim().min(2).max(200),
  contacto: z.string().trim().max(120).nullable().optional(),
  telefono: z.string().trim().max(40).nullable().optional(),
});

export async function registerInventoryRoutes(app: FastifyInstance) {
  app.get("/api/inventory/beverages", {
    preHandler: [app.authenticate, app.authorize("inventory:manage")],
  }, async () => app.prisma.producto.findMany({
    where: { activo: true, tipoControl: "STOCK_UNITARIO" },
    include: { categoria: { select: { id: true, nombre: true } } },
    orderBy: [{ stockActual: "asc" }, { nombre: "asc" }],
  }));

  app.post("/api/inventory/movements", {
    preHandler: [app.authenticate, app.authorize("inventory:manage")],
  }, async (request, reply) => {
    const body = z.object({
      productoId: idSchema,
      tipo: z.enum(["ENTRADA", "AJUSTE"]),
      cantidad: z.number().int().min(1).max(100000).optional(),
      stockObjetivo: z.number().int().min(0).max(100000).optional(),
      referencia: z.string().trim().max(240).optional(),
    }).refine((value) => value.tipo === "ENTRADA" ? value.cantidad !== undefined : value.stockObjetivo !== undefined, {
      message: "Indica la cantidad de entrada o el stock objetivo del ajuste.",
    }).parse(request.body);
    const movement = await app.prisma.$transaction(async (tx) => {
      const product = await tx.producto.findUnique({ where: { id: body.productoId } });
      if (!product || product.tipoControl !== "STOCK_UNITARIO") {
        throw new HttpError("Solo se permite gestionar bebidas con stock unitario.", 400);
      }
      const nextStock = body.tipo === "ENTRADA"
        ? product.stockActual + body.cantidad!
        : body.stockObjetivo!;
      const quantity = nextStock - product.stockActual;
      if (quantity === 0) throw new HttpError("El ajuste no cambia el stock actual.", 400);
      const updated = await tx.producto.update({
        where: { id: product.id },
        data: { stockActual: nextStock },
        select: { stockActual: true },
      });
      const result = await tx.movimientoInventario.create({
        data: {
          productoId: product.id,
          tipo: body.tipo,
          cantidad: body.tipo === "ENTRADA" ? body.cantidad! : quantity,
          stockAntes: product.stockActual,
          stockDespues: updated.stockActual,
          referencia: body.referencia,
        },
        include: { producto: { select: { id: true, sku: true, nombre: true } } },
      });
      await tx.auditoriaEvento.create({
        data: {
          usuarioId: request.currentUser!.id,
          accion: body.tipo === "ENTRADA" ? "ENTRADA_STOCK_BEBIDA" : "AJUSTE_STOCK_BEBIDA",
          entidad: "INVENTARIO",
          detalleJson: { productoId: product.id, stockAntes: product.stockActual, stockDespues: updated.stockActual, referencia: body.referencia },
        },
      });
      return result;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return reply.code(201).send(movement);
  });

  app.get("/api/inventory/movements", {
    preHandler: [app.authenticate, app.authorize("inventory:manage")],
  }, async (request) => {
    const query = z.object({
      productoId: idSchema.optional(),
      desde: z.coerce.date().optional(),
      hasta: z.coerce.date().optional(),
    }).parse(request.query);
    return app.prisma.movimientoInventario.findMany({
      where: {
        producto: { tipoControl: "STOCK_UNITARIO" },
        ...(query.productoId ? { productoId: query.productoId } : {}),
        ...(query.desde || query.hasta
          ? { createdAt: { ...(query.desde ? { gte: query.desde } : {}), ...(query.hasta ? { lte: query.hasta } : {}) } }
          : {}),
      },
      include: { producto: { select: { sku: true, nombre: true } } },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
  });

  app.get("/api/suppliers", {
    preHandler: [app.authenticate, app.authorize("suppliers:manage")],
  }, async () => app.prisma.proveedor.findMany({ where: { activo: true }, orderBy: { razonSocial: "asc" } }));

  app.post("/api/suppliers", {
    preHandler: [app.authenticate, app.authorize("suppliers:manage")],
  }, async (request, reply) => {
    const body = supplierSchema.parse(request.body);
    return reply.code(201).send(await app.prisma.proveedor.create({
      data: { ...body, ruc: body.ruc || null, contacto: body.contacto || null, telefono: body.telefono || null },
    }));
  });

  app.patch("/api/suppliers/:id", {
    preHandler: [app.authenticate, app.authorize("suppliers:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = supplierSchema.partial().extend({ activo: z.boolean().optional() }).parse(request.body);
    if (!Object.keys(body).length) throw new HttpError("No hay cambios para guardar.", 400);
    return app.prisma.proveedor.update({ where: { id }, data: body });
  });
}
