import { createServer } from "node:http";
import { Server } from "socket.io";
import { createApp } from "./app";
import { db } from "./db";
import { env } from "./env";
import { setSocketServer } from "./lib/events";
import { verifyAccessToken } from "./lib/tokens";

const server = createServer(createApp());
const io = new Server(server, { cors: { origin: env.origins, credentials: true } });

io.use(async (socket, next) => {
  const userId = verifyAccessToken(String(socket.handshake.auth?.token ?? ""));
  const user = userId ? await db.user.findUnique({ where: { id: userId } }) : null;
  if (!user || user.disabled) return next(new Error("unauthorized"));
  socket.data.userId = user.id;
  socket.data.isSuperAdmin = user.isSuperAdmin;
  next();
});

io.on("connection", (socket) => {
  socket.on("join", async (tenantId: unknown) => {
    if (typeof tenantId !== "string") return;
    const allowed =
      socket.data.isSuperAdmin ||
      !!(await db.membership.findFirst({ where: { tenantId, userId: socket.data.userId, leftAt: null } }));
    for (const room of socket.rooms) if (room.startsWith("tenant:")) void socket.leave(room);
    if (allowed) void socket.join(`tenant:${tenantId}`);
  });
  // Reconnect often enough that a removed member cannot keep listening.
  setTimeout(() => socket.disconnect(true), 15 * 60_000).unref();
});

setSocketServer(io);
server.listen(env.PORT, () => console.log(`API listening on http://localhost:${env.PORT}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    io.close();
    server.close(() => void db.$disconnect().then(() => process.exit(0)));
  });
}
