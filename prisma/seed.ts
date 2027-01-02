import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Prisma, PrismaClient, type RolCodigo, type TipoElementoMapa } from "@prisma/client";
import bcrypt from "bcryptjs";
import { parseProductCsv } from "../apps/server/src/csv.js";
import {
  permissionDescriptions,
  rolePermissionDefaults,
} from "../packages/shared/src/permissions.js";

const prisma = new PrismaClient();
const palette = [
  "#1D6F8A", "#0C3359", "#D9531E", "#C89B3C",
  "#15803D", "#D97706", "#DC2626", "#1D6F8A",
];

const roleNames: Record<RolCodigo, string> = {
  ADMIN: "Administrador",
  MOZO_CAJERO: "Mozo / Cajero",
  COCINA: "Cocina",
  MOZO: "Mozo",
  CAJERO: "Cajero",
};

function assertSeedCsv(rows: ReturnType<typeof parseProductCsv>["rows"], errors: unknown[]) {
  if (errors.length || rows.length !== 78) {
    throw new Error(`El CSV del catálogo debe tener 78 filas válidas; recibidas: ${rows.length}.`);
  }
  const categories = new Set(rows.map((row) => row.categoria));
  if (categories.size !== 16) {
    throw new Error(`Se esperaban 16 categorías; recibidas: ${categories.size}.`);
  }
}

async function main() {
  const csv = await readFile(
    resolve(process.cwd(), "prisma/data/Productos_Marisqueria_La_Red_Seed_v2.csv"),
    "utf8",
  );
  const parsed = parseProductCsv(csv);
  assertSeedCsv(parsed.rows, parsed.errors);

  const passwords = {
    admin: "admin123",
    caja1: "caja123",
    cocina1: "cocina123",
  };
  const passwordHashes = await Promise.all(
    Object.values(passwords).map((password) => bcrypt.hash(password, 12)),
  );
  const pinHashes = await Promise.all(
    ["1234", "2222", "3333"].map((pin) => bcrypt.hash(pin, 12)),
  );

  await prisma.$transaction(async (tx) => {
    await tx.organizacionConfig.upsert({
      where: { id: 1 },
      update: {},
      create: {},
    });

    const basePaymentMethods = [
      { codigo: "EFECTIVO", nombre: "Efectivo", esEfectivo: true, esSistema: true, orden: 1, sugiereReferencia: false },
      { codigo: "YAPE", nombre: "Yape", esEfectivo: false, esSistema: true, orden: 2, sugiereReferencia: true },
      { codigo: "PLIN", nombre: "Plin", esEfectivo: false, esSistema: true, orden: 3, sugiereReferencia: true },
      { codigo: "VISA", nombre: "Tarjeta Visa", esEfectivo: false, esSistema: true, orden: 4, sugiereReferencia: true },
      { codigo: "MASTERCARD", nombre: "Tarjeta Mastercard", esEfectivo: false, esSistema: true, orden: 5, sugiereReferencia: true },
      { codigo: "TRANSFERENCIA", nombre: "Transferencia", esEfectivo: false, esSistema: true, orden: 6, sugiereReferencia: true },
    ];
    for (const pm of basePaymentMethods) {
      await tx.formaPagoConfig.upsert({
        where: { codigo: pm.codigo },
        update: { esEfectivo: pm.esEfectivo, esSistema: pm.esSistema },
        create: {
          codigo: pm.codigo,
          nombre: pm.nombre,
          esEfectivo: pm.esEfectivo,
          esSistema: pm.esSistema,
          activo: true,
          orden: pm.orden,
          requiereReferencia: false,
          sugiereReferencia: pm.sugiereReferencia,
        },
      });
    }

    const sedeName = "Sede San Carlos — Huancayo";
    let sede = await tx.sede.findFirst({ where: { nombre: sedeName } });
    if (!sede) {
      sede = await tx.sede.create({
        data: {
          nombre: sedeName,
          direccion: "Av. Coronel Santivañez N.° 1925, San Carlos - Huancayo",
        },
      });
    }

    const floorSpecs = [
      { nombre: "1.er Piso", orden: 1, tableNumbers: [1, 2, 3, 4] },
      { nombre: "Mezanine", orden: 2, tableNumbers: [5, 6, 7, 8, 9, 10] },
    ];
    const floors = new Map<string, number>();
    for (const spec of floorSpecs) {
      let floor = await tx.piso.findFirst({
        where: { sedeId: sede.id, nombre: spec.nombre },
      });
      if (!floor) {
        floor = await tx.piso.create({
          data: {
            sedeId: sede.id,
            nombre: spec.nombre,
            anchoGrid: 12,
            altoGrid: 8,
            orden: spec.orden,
          },
        });
      }
      floors.set(spec.nombre, floor.id);

      for (const [index, tableNumber] of spec.tableNumbers.entries()) {
        const codigo = `M${tableNumber}`;
        const posX = index % 3 === 0 ? 1 : index % 3 === 1 ? 5 : 9;
        const posY = Math.floor(index / 3) === 0 ? 1 : 4;
        const existing = await tx.mesa.findFirst({
          where: { pisoId: floor.id, codigo },
        });
        const tableData = {
          codigo,
          capacidad: 4,
          forma: "CUADRADA" as const,
          posX,
          posY,
          ancho: 2,
          alto: 2,
          activo: true,
        };
        if (existing) {
          await tx.mesa.update({
            where: { id: existing.id },
            data: { codigo, capacidad: tableData.capacidad, activo: true },
          });
        } else {
          await tx.mesa.create({ data: { ...tableData, pisoId: floor.id } });
        }
      }
    }

    const elements: Array<{
      floor: string;
      tipo: TipoElementoMapa;
      etiqueta: string;
      posX: number;
      posY: number;
      ancho: number;
      alto: number;
    }> = [
      { floor: "1.er Piso", tipo: "PUERTA", etiqueta: "PUERTA", posX: 1, posY: 7, ancho: 2, alto: 1 },
      { floor: "1.er Piso", tipo: "BARRA", etiqueta: "BARRA", posX: 5, posY: 7, ancho: 3, alto: 1 },
      { floor: "1.er Piso", tipo: "ESCALERA", etiqueta: "ESCALERA", posX: 10, posY: 7, ancho: 2, alto: 1 },
      { floor: "Mezanine", tipo: "ESCALERA", etiqueta: "ESCALERA", posX: 10, posY: 7, ancho: 2, alto: 1 },
    ];
    for (const element of elements) {
      const pisoId = floors.get(element.floor);
      if (!pisoId) throw new Error(`No se encontró el piso ${element.floor}.`);
      const existing = await tx.elementoMapa.findFirst({
        where: { pisoId, tipo: element.tipo, etiqueta: element.etiqueta },
      });
      const data = {
        tipo: element.tipo,
        etiqueta: element.etiqueta,
        posX: element.posX,
        posY: element.posY,
        ancho: element.ancho,
        alto: element.alto,
      };
      if (existing) {
        await tx.elementoMapa.update({
          where: { id: existing.id },
          data: { tipo: data.tipo, etiqueta: data.etiqueta },
        });
      } else {
        await tx.elementoMapa.create({ data: { ...data, pisoId } });
      }
    }

    for (const roleCode of Object.keys(roleNames) as RolCodigo[]) {
      const role = await tx.rol.upsert({
        where: { codigo: roleCode },
        update: {
          nombre: roleNames[roleCode],
          activoF1: ["ADMIN", "MOZO_CAJERO", "COCINA"].includes(roleCode),
        },
        create: {
          codigo: roleCode,
          nombre: roleNames[roleCode],
          activoF1: ["ADMIN", "MOZO_CAJERO", "COCINA"].includes(roleCode),
        },
      });
      const permissionKeys = rolePermissionDefaults[roleCode] ?? [];
      const permissions = await Promise.all(
        permissionKeys.map(async (clave) =>
          tx.permiso.upsert({
            where: { clave },
            update: {},
            create: {
              clave,
              modulo: clave.split(":")[0] ?? "general",
              descripcion: permissionDescriptions[clave as keyof typeof permissionDescriptions],
            },
          }),
        ),
      );
      await tx.rolPermiso.deleteMany({ where: { rolId: role.id } });
      if (permissions.length) {
        await tx.rolPermiso.createMany({
          data: permissions.map((permission) => ({
            rolId: role.id,
            permisoId: permission.id,
          })),
        });
      }
    }

    const adminRole = await tx.rol.findUniqueOrThrow({ where: { codigo: "ADMIN" } });
    const cashierRole = await tx.rol.findUniqueOrThrow({ where: { codigo: "MOZO_CAJERO" } });
    const kitchenRole = await tx.rol.findUniqueOrThrow({ where: { codigo: "COCINA" } });
    const users = [
      { username: "admin", nombre: "Jesús Janampa Guzmán", rolId: adminRole.id, passwordHash: passwordHashes[0]!, pinHash: pinHashes[0]! },
      { username: "caja1", nombre: "Mozo / Cajero 1", rolId: cashierRole.id, passwordHash: passwordHashes[1]!, pinHash: pinHashes[1]! },
      { username: "cocina1", nombre: "Cocina Principal", rolId: kitchenRole.id, passwordHash: passwordHashes[2]!, pinHash: pinHashes[2]! },
    ];
    for (const user of users) {
      await tx.usuario.upsert({
        where: { username: user.username },
        update: { nombre: user.nombre, rolId: user.rolId, activo: true },
        create: user,
      });
    }

    const groups = [
      {
        codigo: "ENTRADA_COMBO",
        nombre: "Elige tu Entrada",
        opciones: ["Ceviche", "Chilcano", "Leche de Tigre"],
      },
      {
        codigo: "FONDO_C2",
        nombre: "Elige tu Fondo Combo 2",
        opciones: ["Arroz con Mariscos", "Chaufa de Mariscos"],
      },
    ];
    for (const groupSpec of groups) {
      const group = await tx.grupoModificador.upsert({
        where: { codigo: groupSpec.codigo },
        update: { nombre: groupSpec.nombre, minSel: 1, maxSel: 1, obligatorio: true },
        create: {
          codigo: groupSpec.codigo,
          nombre: groupSpec.nombre,
          minSel: 1,
          maxSel: 1,
          obligatorio: true,
        },
      });
      for (const optionName of groupSpec.opciones) {
        const option = await tx.opcionModificador.findFirst({
          where: { grupoId: group.id, nombre: optionName },
        });
        if (option) {
          await tx.opcionModificador.update({
            where: { id: option.id },
            data: { precioExtra: new Prisma.Decimal(0), activo: true },
          });
        } else {
          await tx.opcionModificador.create({
            data: {
              grupoId: group.id,
              nombre: optionName,
              precioExtra: new Prisma.Decimal(0),
            },
          });
        }
      }
    }

    const notes = [
      "+ Ají", "Sin Ají", "Poco Picante", "+ Cebolla", "Sin Cebolla",
      "Sin Cebollita China", "Con Pota / Chicharrón de Pota", "Sin Culantro",
      "Para Llevar", "+ Cancha/Chifle",
    ];
    for (const [index, texto] of notes.entries()) {
      await tx.chipNotaRapida.upsert({
        where: { texto },
        update: { orden: index + 1, activo: true },
        create: { texto, orden: index + 1 },
      });
    }

    const categoryNames = [...new Set(parsed.rows.map((row) => row.categoria))];
    const categories = new Map<string, number>();
    for (const [index, nombre] of categoryNames.entries()) {
      const sample = parsed.rows.find((row) => row.categoria === nombre);
      if (!sample) continue;
      const category = await tx.categoria.upsert({
        where: { nombre },
        update: {
          destinoKds: sample.destino_kds,
          orden: index + 1,
          colorHex: palette[index % palette.length]!,
          activo: true,
        },
        create: {
          nombre,
          destinoKds: sample.destino_kds,
          orden: index + 1,
          colorHex: palette[index % palette.length]!,
        },
      });
      categories.set(nombre, category.id);
    }

    const modifierIds = new Map(
      (await tx.grupoModificador.findMany()).map((group) => [group.codigo, group.id]),
    );
    for (const row of parsed.rows) {
      const categoriaId = categories.get(row.categoria);
      if (!categoriaId) throw new Error(`No se pudo crear la categoría ${row.categoria}.`);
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

      const desiredGroups = row.grupos_modificadores
        .split("|")
        .map((code) => modifierIds.get(code))
        .filter((id): id is number => id !== undefined);
      await tx.productoModificador.deleteMany({ where: { productoId: product.id } });
      if (desiredGroups.length) {
        await tx.productoModificador.createMany({
          data: desiredGroups.map((grupoId) => ({ productoId: product.id, grupoId })),
        });
      }
    }
  }, { timeout: 30_000 });

  console.log("Seed listo: 78 productos, 16 categorías, roles, usuarios, mesas y modificadores.");
}

main()
  .catch((error: unknown) => {
    console.error("Falló el seed de La Red:", error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
