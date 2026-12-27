import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { link, mkdir, open, readdir, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import type { FastifyInstance } from "fastify";

let activeBackup: Promise<{ filename: string; size: number; createdAt: Date }> | undefined;

const backupPattern = /^lared_pos_\d{4}-\d{2}-\d{2}_\d{4}(?:_\d{2})?\.sql\.gz$/;

function backupFilename(date: Date, collision = 0) {
  const pad = (value: number) => String(value).padStart(2, "0");
  const suffix = collision ? `_${pad(collision)}` : "";
  return `lared_pos_${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${suffix}.sql.gz`;
}

function parseDatabaseUrl(raw: string) {
  const url = new URL(raw);
  if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error("DATABASE_URL debe apuntar a PostgreSQL.");
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  if (!database || !url.hostname) throw new Error("DATABASE_URL debe incluir host y nombre de base de datos.");
  return {
    host: url.hostname,
    port: url.port || "5432",
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
  };
}

async function pruneBackups(folder: string) {
  const files = (await readdir(folder))
    .filter((name) => backupPattern.test(name))
    .sort()
    .reverse();
  const keep = new Set(files.slice(0, 30));
  const monthly = new Map<string, string>();
  for (const name of files.slice(30)) {
    const month = name.slice("lared_pos_".length, "lared_pos_".length + 7);
    if (!monthly.has(month)) monthly.set(month, name);
  }
  const twelveMonthsAgo = new Date();
  twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 11, 1);
  for (const [month, name] of monthly) {
    const monthDate = new Date(`${month}-01T00:00:00`);
    if (monthDate >= new Date(twelveMonthsAgo.getFullYear(), twelveMonthsAgo.getMonth(), 1)) keep.add(name);
  }
  for (const name of files) {
    if (!keep.has(name)) await rm(join(folder, name));
  }
}

async function createBackup(app: FastifyInstance) {
  const config = await app.prisma.organizacionConfig.findUniqueOrThrow({ where: { id: 1 }, select: { rutaBackupDrive: true } });
  const folder = resolve(config.rutaBackupDrive);
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL no está configurado; no se puede ejecutar pg_dump.");
  const database = parseDatabaseUrl(databaseUrl);
  await mkdir(folder, { recursive: true });
  const timestamp = new Date();
  let finalFilename = "";
  const temporary = join(folder, `.lared_pos_${process.pid}_${randomUUID()}.partial`);
  const handle = await open(temporary, "wx");
  const child = spawn(process.env.PG_DUMP_PATH || "pg_dump", [
    "--no-owner",
    "--no-privileges",
    "--host", database.host,
    "--port", database.port,
    "--username", database.username,
    "--dbname", database.database,
  ], {
    windowsHide: true,
    env: { ...process.env, PGPASSWORD: database.password },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString("utf8")}`.slice(-8000);
  });
  const exited = new Promise<void>((resolveExit, rejectExit) => {
    child.once("error", rejectExit);
    child.once("close", (code, signal) => {
      if (code === 0) resolveExit();
      else rejectExit(new Error(`pg_dump terminó con código ${String(code)}${signal ? ` (${signal})` : ""}: ${stderr.trim()}`));
    });
  });
  let outputStream: ReturnType<typeof handle.createWriteStream> | undefined;
  let handleClosed = false;
  try {
    outputStream = handle.createWriteStream({ autoClose: true });
    await Promise.all([
      pipeline(child.stdout!, createGzip(), outputStream),
      exited,
    ]);
    handleClosed = true;
    for (let collision = 0; collision < 100; collision += 1) {
      const candidate = backupFilename(timestamp, collision);
      try {
        await link(temporary, join(folder, candidate));
        finalFilename = candidate;
        break;
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") continue;
        throw error;
      }
    }
    if (!finalFilename) throw new Error("No se pudo reservar un nombre único para el archivo de respaldo.");
    await rm(temporary);
    await pruneBackups(folder);
    const file = await stat(join(folder, finalFilename));
    app.log.info({ filename: finalFilename, size: file.size }, "Copia de PostgreSQL creada.");
    return { filename: finalFilename, size: file.size, createdAt: file.mtime };
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await new Promise<void>((resolveExit) => child.once("close", () => resolveExit()));
    }
    if (outputStream && !outputStream.destroyed) outputStream.destroy();
    if (!handleClosed) {
      try {
        await handle.close();
      } catch (closeError) {
        app.log.error(closeError, "No se pudo cerrar el archivo temporal del backup.");
      }
    }
    await rm(temporary, { force: true });
    throw error;
  }
}

export function runBackup(app: FastifyInstance) {
  if (activeBackup) return activeBackup;
  activeBackup = createBackup(app).finally(() => { activeBackup = undefined; });
  return activeBackup;
}

export async function registerBackupRoutes(app: FastifyInstance) {
  const timer = setInterval(() => {
    const now = new Date();
    const today = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
    if (now.getHours() !== 15 || now.getMinutes() !== 0 || lastScheduledDay === today) return;
    lastScheduledDay = today;
    void runBackup(app).catch((error: unknown) => app.log.error(error, "Falló el backup diario programado."));
  }, 30_000);
  timer.unref();
  app.addHook("onClose", async () => clearInterval(timer));

  app.get("/api/backups", {
    preHandler: [app.authenticate, app.authorize("backups:manage")],
  }, async () => {
    const config = await app.prisma.organizacionConfig.findUniqueOrThrow({ where: { id: 1 }, select: { rutaBackupDrive: true } });
    const folder = resolve(config.rutaBackupDrive);
    await mkdir(folder, { recursive: true });
    const entries = await readdir(folder);
    const backups = await Promise.all(entries
      .filter((name) => backupPattern.test(name))
      .map(async (filename) => {
        const file = await stat(join(folder, filename));
        return { filename, size: file.size, createdAt: file.mtime };
      }));
    return backups.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 60);
  });

  app.post("/api/backups/run", {
    preHandler: [app.authenticate, app.authorize("backups:manage")],
  }, async () => runBackup(app));
}

let lastScheduledDay = "";
