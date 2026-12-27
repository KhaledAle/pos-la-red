import { Prisma } from "@prisma/client";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { parseProductCsv } from "../csv.js";
import { HttpError } from "../errors.js";
import { z } from "zod";

const idSchema = z.coerce.number().int().positive();
const categorySchema = z.object({
  nombre: z.string().trim().min(1).max(80),
  destinoKds: z.enum(["COCINA", "BARRA_CAJA", "NINGUNO"]).default("COCINA"),
  colorHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/).default("#1D6F8A"),
  orden: z.number().int().min(1).default(1),
  activo: z.boolean().default(true),
});
const productSchema = z.object({
  sku: z.string().trim().min(1).max(40),
  nombre: z.string().trim().min(1).max(160),
  nombreCorto: z.string().trim().min(1).max(80),
  categoriaId: z.number().int().positive(),
  precioVenta: z.coerce.number().finite().min(0).max(99999999.99),
  costoRef: z.coerce.number().finite().min(0).max(99999999.99).optional(),
  tipoControl: z.enum(["DISPONIBILIDAD", "STOCK_UNITARIO"]),
  destinoKds: z.enum(["COCINA", "BARRA_CAJA", "NINGUNO"]),
  disponiblePorDefecto: z.boolean(),
  disponibleHoy: z.boolean().optional(),
  esCombo: z.boolean().default(false),
  stockActual: z.number().int().min(0).optional(),
  stockMinimo: z.number().int().min(0).optional(),
  activo: z.boolean().optional(),
});
const modifierFields = z.object({
  codigo: z.string().trim().min(1).max(40),
  nombre: z.string().trim().min(1).max(100),
  minSel: z.number().int().min(0).max(20).default(1),
  maxSel: z.number().int().min(1).max(20).default(1),
  obligatorio: z.boolean().default(true),
  opciones: z.array(z.object({
    nombre: z.string().trim().min(1).max(120),
    precioExtra: z.coerce.number().finite().min(0).max(99999999.99).default(0),
    activo: z.boolean().default(true),
  })).min(1).max(100),
});
const modifierSchema = modifierFields.refine((value) => value.maxSel >= value.minSel, {
  path: ["maxSel"],
  message: "La selección máxima no puede ser menor que la mínima.",
});

const palette = ["#1D6F8A", "#0C3359", "#D9531E", "#C89B3C", "#15803D", "#D97706", "#DC2626"];

async function readUploadedCsv(request: FastifyRequest) {
  const uploaded = await request.file();
  if (!uploaded) throw new HttpError("Selecciona un archivo CSV.", 400);
  if (!uploaded.filename.toLowerCase().endsWith(".csv")) {
    throw new HttpError("El archivo debe tener extensión .csv.", 415);
  }
  return (await uploaded.toBuffer()).toString("utf8");
}

export async function registerCatalogRoutes(app: FastifyInstance) {
  app.get("/api/categories", { preHandler: app.authenticate }, async () =>
    app.prisma.categoria.findMany({
      where: { activo: true },
      include: { _count: { select: { productos: true } } },
      orderBy: { orden: "asc" },
    }));

  app.post("/api/categories", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const body = categorySchema.parse(request.body);
    return reply.code(201).send(await app.prisma.categoria.create({ data: body }));
  });

  app.patch("/api/categories/:id", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = categorySchema.partial().parse(request.body);
    return app.prisma.categoria.update({ where: { id }, data: body });
  });

  app.delete("/api/categories/:id", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const category = await app.prisma.categoria.findUnique({
      where: { id },
      include: { _count: { select: { productos: true } } },
    });
    if (!category) return reply.code(404).send({ message: "Categoría no encontrada." });
    if (category._count.productos > 0) {
      return reply.code(409).send({
        message: "Categoría protegida (En uso): primero mueve o elimina sus productos.",
      });
    }
    await app.prisma.categoria.delete({ where: { id } });
    return reply.code(204).send();
  });

  app.get("/api/products", { preHandler: app.authenticate }, async (request) => {
    const query = z.object({
      categoryId: idSchema.optional(),
      search: z.string().trim().max(120).optional(),
      tipoControl: z.enum(["DISPONIBILIDAD", "STOCK_UNITARIO"]).optional(),
      disponibleHoy: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
      includeInactive: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
    }).parse(request.query);
    return app.prisma.producto.findMany({
      where: {
        ...(query.includeInactive ? {} : { activo: true }),
        ...(query.categoryId ? { categoriaId: query.categoryId } : {}),
        ...(query.tipoControl ? { tipoControl: query.tipoControl } : {}),
        ...(query.disponibleHoy === undefined ? {} : { disponibleHoy: query.disponibleHoy }),
        ...(query.search
          ? {
            OR: [
              { nombre: { contains: query.search, mode: "insensitive" } },
              { nombreCorto: { contains: query.search, mode: "insensitive" } },
              { sku: { contains: query.search, mode: "insensitive" } },
            ],
          }
          : {}),
      },
      include: {
        categoria: { select: { id: true, nombre: true, colorHex: true } },
        modificadores: { include: { grupo: { select: { codigo: true, nombre: true } } } },
      },
      orderBy: [{ categoria: { orden: "asc" } }, { nombre: "asc" }],
    });
  });

  app.post("/api/products", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const body = productSchema.parse(request.body);
    const category = await app.prisma.categoria.findUnique({ where: { id: body.categoriaId } });
    if (!category) return reply.code(400).send({ message: "La categoría seleccionada no existe." });
    const product = await app.prisma.producto.create({
      data: {
        ...body,
        precioVenta: new Prisma.Decimal(body.precioVenta),
        costoRef: new Prisma.Decimal(body.costoRef ?? 0),
        disponibleHoy: body.disponibleHoy ?? body.disponiblePorDefecto,
      },
    });
    return reply.code(201).send(product);
  });

  app.patch("/api/products/:id", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = productSchema.partial().parse(request.body);
    if (!Object.keys(body).length) return reply.code(400).send({ message: "No hay cambios para guardar." });
    const data: Record<string, unknown> = { ...body };
    if (body.precioVenta !== undefined) data.precioVenta = new Prisma.Decimal(body.precioVenta);
    if (body.costoRef !== undefined) data.costoRef = new Prisma.Decimal(body.costoRef);
    return app.prisma.producto.update({ where: { id }, data });
  });

  app.patch("/api/products/:id/availability", {
    preHandler: [app.authenticate, app.authorize("catalog:availability")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const { disponibleHoy } = z.object({ disponibleHoy: z.boolean() }).parse(request.body);
    const product = await app.prisma.producto.update({
      where: { id },
      data: { disponibleHoy },
      select: { id: true, sku: true, nombre: true, disponibleHoy: true },
    });
    app.io.to("pos").emit("catalog:availability-changed", product);
    app.io.to("kds").emit("catalog:availability-changed", product);
    return product;
  });

  app.post("/api/products/reset-daily-availability", {
    preHandler: [app.authenticate, app.authorize("catalog:availability")],
  }, async () => {
    const result = await app.prisma.$transaction(async (tx) => {
    const products = await tx.producto.findMany({
      where: { activo: true },
      select: { id: true, sku: true, nombre: true, disponiblePorDefecto: true },
    });
    for (const product of products) {
      await tx.producto.update({
        where: { id: product.id },
        data: { disponibleHoy: product.disponiblePorDefecto },
      });
    }
    return {
      reset: products.length,
      products: products.map(({ id, sku, nombre, disponiblePorDefecto }) => ({
        id,
        sku,
        nombre,
        disponibleHoy: disponiblePorDefecto,
      })),
    };
    });
    for (const product of result.products) {
      app.io.to("pos").emit("catalog:availability-changed", product);
      app.io.to("kds").emit("catalog:availability-changed", product);
    }
    return { reset: result.reset };
  });

  app.get("/api/modifiers", { preHandler: app.authenticate }, async () =>
    app.prisma.grupoModificador.findMany({
      include: {
        opciones: { orderBy: { id: "asc" } },
        productos: { include: { producto: { select: { id: true, sku: true, nombre: true } } } },
      },
      orderBy: { id: "asc" },
    }));

  app.post("/api/modifiers", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const body = modifierSchema.parse(request.body);
    const modifier = await app.prisma.grupoModificador.create({
      data: {
        codigo: body.codigo,
        nombre: body.nombre,
        minSel: body.minSel,
        maxSel: body.maxSel,
        obligatorio: body.obligatorio,
        opciones: { create: body.opciones },
      },
      include: { opciones: true },
    });
    return reply.code(201).send(modifier);
  });

  app.patch("/api/modifiers/:id", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = modifierFields.partial().extend({
      opciones: modifierFields.shape.opciones.optional(),
    }).refine((value) => {
      if (value.maxSel === undefined || value.minSel === undefined) return true;
      return value.maxSel >= value.minSel;
    }, {
      path: ["maxSel"],
      message: "La selección máxima no puede ser menor que la mínima.",
    }).parse(request.body);
    return app.prisma.$transaction(async (tx) => {
      const { opciones, ...fields } = body;
      const group = await tx.grupoModificador.update({
        where: { id },
        data: fields,
      });
      if (opciones) {
        for (const option of opciones) {
          const existing = await tx.opcionModificador.findFirst({
            where: { grupoId: id, nombre: option.nombre },
          });
          if (existing) {
            await tx.opcionModificador.update({
              where: { id: existing.id },
              data: { precioExtra: new Prisma.Decimal(option.precioExtra), activo: option.activo },
            });
          } else {
            await tx.opcionModificador.create({
              data: { ...option, grupoId: id, precioExtra: new Prisma.Decimal(option.precioExtra) },
            });
          }
        }
      }
      return tx.grupoModificador.findUniqueOrThrow({
        where: { id: group.id },
        include: { opciones: { orderBy: { id: "asc" } } },
      });
    });
  });

  app.get("/api/quick-notes", { preHandler: app.authenticate }, async () =>
    app.prisma.chipNotaRapida.findMany({ where: { activo: true }, orderBy: { orden: "asc" } }));

  app.post("/api/quick-notes", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const body = z.object({
      texto: z.string().trim().min(1).max(80),
      orden: z.number().int().min(1).default(1),
    }).parse(request.body);
    return reply.code(201).send(await app.prisma.chipNotaRapida.create({ data: body }));
  });

  app.patch("/api/quick-notes/:id", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    const body = z.object({
      texto: z.string().trim().min(1).max(80).optional(),
      orden: z.number().int().min(1).optional(),
      activo: z.boolean().optional(),
    }).parse(request.body);
    return app.prisma.chipNotaRapida.update({ where: { id }, data: body });
  });

  app.delete("/api/quick-notes/:id", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const id = idSchema.parse((request.params as { id: string }).id);
    await app.prisma.chipNotaRapida.delete({ where: { id } });
    return reply.code(204).send();
  });

  app.post("/api/catalog/preview-csv", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const text = await readUploadedCsv(request);
    const parsed = parseProductCsv(text);
    if (parsed.errors.length) return {
      valid: false,
      total: parsed.rows.length,
      errors: parsed.errors,
      preview: parsed.rows.slice(0, 10),
    };
    return {
      valid: true,
      total: parsed.rows.length,
      categories: new Set(parsed.rows.map((row) => row.categoria)).size,
      preview: parsed.rows.slice(0, 10),
      errors: [],
    };
  });

  app.post("/api/catalog/import-csv", {
    preHandler: [app.authenticate, app.authorize("catalog:manage")],
  }, async (request, reply) => {
    const text = await readUploadedCsv(request);
    const parsed = parseProductCsv(text);
    if (parsed.errors.length) {
      return reply.code(400).send({ message: "El archivo contiene errores.", errors: parsed.errors });
    }
    const result = await app.prisma.$transaction(async (tx) => {
      const categoryMap = new Map<string, number>();
      const existingCategories = await tx.categoria.findMany();
      let nextOrder = Math.max(0, ...existingCategories.map(({ orden }) => orden)) + 1;
      for (const row of parsed.rows) {
        if (categoryMap.has(row.categoria)) continue;
        const existing = existingCategories.find(({ nombre }) => nombre === row.categoria);
        const category = existing
          ? await tx.categoria.update({
            where: { id: existing.id },
            data: { destinoKds: row.destino_kds, activo: true },
          })
          : await tx.categoria.create({
            data: {
              nombre: row.categoria,
              destinoKds: row.destino_kds,
              colorHex: palette[(nextOrder - 1) % palette.length]!,
              orden: nextOrder++,
            },
          });
        categoryMap.set(row.categoria, category.id);
      }
      const modifierMap = new Map(
        (await tx.grupoModificador.findMany()).map(({ id, codigo }) => [codigo, id]),
      );
      let imported = 0;
      for (const row of parsed.rows) {
        const categoriaId = categoryMap.get(row.categoria);
        if (!categoriaId) throw new Error(`Categoría no procesada: ${row.categoria}.`);
        const product = await tx.producto.upsert({
          where: { sku: row.sku },
          update: {
            nombre: row.nombre,
            nombreCorto: row.nombre_corto,
            categoriaId,
            precioVenta: new Prisma.Decimal(row.precio_venta),
            tipoControl: row.tipo_control,
            destinoKds: row.destino_kds,
            disponiblePorDefecto: row.disponible_por_defecto === "true",
            disponibleHoy: row.disponible_por_defecto === "true",
            esCombo: row.es_combo === "true",
            stockMinimo: Number(row.stock_minimo),
            activo: true,
          },
          create: {
            sku: row.sku,
            nombre: row.nombre,
            nombreCorto: row.nombre_corto,
            categoriaId,
            precioVenta: new Prisma.Decimal(row.precio_venta),
            tipoControl: row.tipo_control,
            destinoKds: row.destino_kds,
            disponiblePorDefecto: row.disponible_por_defecto === "true",
            disponibleHoy: row.disponible_por_defecto === "true",
            esCombo: row.es_combo === "true",
            stockMinimo: Number(row.stock_minimo),
          },
        });
        const modifierIds = row.grupos_modificadores
          .split("|")
          .map((code) => modifierMap.get(code))
          .filter((id): id is number => id !== undefined);
        await tx.productoModificador.deleteMany({ where: { productoId: product.id } });
        if (modifierIds.length) {
          await tx.productoModificador.createMany({
            data: modifierIds.map((grupoId) => ({ productoId: product.id, grupoId })),
          });
        }
        imported += 1;
      }
      return { imported, categories: categoryMap.size };
    }, { timeout: 30_000 });
    return { success: true, ...result };
  });
}
