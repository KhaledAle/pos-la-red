import { rm } from "node:fs/promises";
import { resolve } from "node:path";

const workspace = resolve(process.cwd());
const runtimeRoot = resolve(workspace, "apps/desktop/runtime");
const serverRuntime = resolve(runtimeRoot, "server");
if (serverRuntime !== resolve(workspace, "apps/desktop/runtime/server")) {
  throw new Error("Resolved server runtime path is outside the expected build directory.");
}
await rm(serverRuntime, { recursive: true, force: true });
