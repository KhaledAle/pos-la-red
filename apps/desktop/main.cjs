const { app, BrowserWindow, dialog } = require("electron");
const { join } = require("node:path");
const { existsSync } = require("node:fs");
const { cp, mkdir, rm, writeFile } = require("node:fs/promises");
const { pathToFileURL } = require("node:url");

let server;
let window;
let serverPort = 3001;

async function startServer() {
  const packagedServer = join(process.resourcesPath, "server");
  const runtime = join(app.getPath("userData"), "runtime", app.getVersion());
  const runtimeModules = join(runtime, "node_modules");
  const readyMarker = join(runtime, ".ready");
  if (!existsSync(readyMarker)) {
    await rm(runtime, { recursive: true, force: true });
    await mkdir(runtime, { recursive: true });
    await cp(join(packagedServer, "dist"), join(runtime, "dist"), { recursive: true });
    await cp(join(packagedServer, "package.json"), join(runtime, "package.json"));
    await cp(join(packagedServer, "deps"), runtimeModules, { recursive: true });
    await writeFile(readyMarker, "");
  }
  const dotenv = require(join(runtimeModules, "dotenv"));
  const userDataDir = app.getPath("userData");
  process.env.LARED_USER_DATA_DIR = process.env.LARED_USER_DATA_DIR || userDataDir;
  const configPath = process.env.LARED_ENV_PATH || join(userDataDir, ".env");
  dotenv.config({ path: configPath });
  process.env.WEB_DIST_PATH = join(process.resourcesPath, "web-pos");
  process.env.HOST = "0.0.0.0";
  serverPort = Number(process.env.PORT || "3001");
  if (!Number.isInteger(serverPort) || serverPort < 1 || serverPort > 65535) {
    throw new Error("PORT debe ser un número entero entre 1 y 65535.");
  }
  process.env.PORT = String(serverPort);
  if (!process.env.DATABASE_URL) {
    throw new Error(`No se encontró DATABASE_URL. Crea el archivo de configuración:\n${configPath}`);
  }
  const entry = join(runtime, "dist", "embedded.js");
  const { startEmbeddedServer } = await import(pathToFileURL(entry).href);
  return startEmbeddedServer();
}

async function createWindow() {
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    show: false,
    autoHideMenuBar: true,
    icon: join(process.resourcesPath, "logo-la-red.png"),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.maximize();
  await window.loadURL(`http://localhost:${serverPort}`);
  window.show();
}

app.whenReady().then(async () => {
  while (!server) {
    try {
      server = await startServer();
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo iniciar el sistema.";
      const choice = await dialog.showMessageBox({
        type: "error",
        title: "POS La Red · PostgreSQL no disponible",
        message: "No se pudo iniciar el sistema.",
        detail: `${message}\n\nVerifica que el servicio de PostgreSQL esté iniciado y vuelve a intentar.`,
        buttons: ["Reintentar", "Cerrar"],
        defaultId: 0,
        cancelId: 1,
      });
      if (choice.response !== 0) {
        app.quit();
        return;
      }
    }
  }
  await createWindow();
}).catch(async (error) => {
  await dialog.showMessageBox({ type: "error", message: "No se pudo abrir POS La Red.", detail: String(error) });
  app.quit();
});

app.on("before-quit", () => {
  if (server) void server.close();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
