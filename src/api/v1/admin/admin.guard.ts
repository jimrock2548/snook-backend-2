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
  .onBeforeHandle(async ({ adminJwt, headers, set }) => {
    const auth = headers.authorization;
    if (!auth) {
      set.status = 401;
      return { message: "Unauthorized" };
    }

    const token = auth.split(" ")[1];
    const blacklisted = await prisma.blacklistedToken.findUnique({ where: { token } });
    if (blacklisted) {
      set.status = 401;
      return { message: "Unauthorized" };
    }

    const decoded = await adminJwt.verify(token);
    if (!decoded || (decoded as any).tokenType !== "admin") {
      set.status = 403;
      return { message: "Forbidden" };
    }

    // ✅ ถึงตรงนี้ถือว่าเข้าได้
    // คุณจะใส่ return เฉย ๆ เพื่อให้ผ่านไป route ได้เลยก็พอ
  });
