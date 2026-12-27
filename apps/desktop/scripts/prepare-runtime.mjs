import { cp, mkdir, rename, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";

const serverRuntime = resolve(process.cwd(), "apps/desktop/runtime/server");
const deployedModules = resolve(serverRuntime, "node_modules");
if (deployedModules !== resolve(process.cwd(), "apps/desktop/runtime/server/node_modules")) {
  throw new Error("Resolved dependency source is outside the expected build directory.");
}

const require = createRequire(resolve(process.cwd(), "package.json"));
const clientPackage = dirname(require.resolve("@prisma/client"));
const generatedClient = resolve(clientPackage, "..", "..", ".prisma", "client");
const deployedClient = resolve(deployedModules, ".prisma", "client");
await rm(deployedClient, { recursive: true, force: true });
await mkdir(dirname(deployedClient), { recursive: true });
await cp(generatedClient, deployedClient, { recursive: true });
await rename(deployedModules, resolve(serverRuntime, "deps"));
