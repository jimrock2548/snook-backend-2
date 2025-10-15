import { Elysia } from "elysia";
import jwt from "@elysiajs/jwt";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export const adminGuard = new Elysia()
  .use(
    jwt({
      name: "adminJwt",
      secret: process.env.ADMIN_JWT_SECRET || "super-admin-secret",
      exp: "2h",
    })
  )
  .derive(async ({ adminJwt, headers, set }) => {
    const auth = headers.authorization;
    if (!auth) {
      set.status = 401;
      throw new Error("Unauthorized");
    }
    const token = auth.split(" ")[1];

    const blacklisted = await prisma.blacklistedToken.findUnique({ where: { token } });
    if (blacklisted) {
      set.status = 401;
      throw new Error("Unauthorized");
    }

    const decoded = await adminJwt.verify(token);
    if (!decoded || decoded.tokenType !== "admin") {
      set.status = 403;
      throw new Error("Forbidden");
    }

    // ถ้าจะจำกัดเฉพาะ OWNER:
    // if (decoded.role !== "OWNER") { set.status = 403; throw new Error("Forbidden"); }

    return {
      adminToken: token,
      adminDecoded: decoded as { adminId: string; role: "OWNER" | "STAFF"; tokenType: "admin" },
    };
  });
