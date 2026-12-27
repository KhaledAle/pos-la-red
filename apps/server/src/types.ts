import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PrismaClient } from "@prisma/client";
import type { PermissionKey, PublicUser } from "@lared/shared";
import type { Server as SocketServer } from "socket.io";

export type AuthenticatedUser = PublicUser;

declare module "fastify" {
  interface FastifyInstance {
    prisma: PrismaClient;
    io: SocketServer;
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
    authorize: (
      permission: PermissionKey,
    ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }

  interface FastifyRequest {
    currentUser: AuthenticatedUser | null;
  }
}
