import { io } from "socket.io-client";
import { getToken } from "../../api.js";

export function connectRealtime() {
  const token = getToken();
  if (!token) throw new Error("Inicia sesión para conectar con el servidor.");
  return io(window.location.origin, {
    path: "/socket.io",
    auth: { token },
    timeout: 5000,
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
  });
}
