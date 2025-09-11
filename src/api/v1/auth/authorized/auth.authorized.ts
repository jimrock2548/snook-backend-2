import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt";

const prisma = new PrismaClient();

export const authAuthorized = new Elysia()
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "super-secrets",
      exp: "1h",
    })
  )
  .group("/api/v1/auth/authorized", (app) => {
    app.get(
      "/me",
      async ({ jwt, status, headers }) => {
        const auth = headers.authorization;
        if (!auth) {
          return status(401, { message: "Unauthorized" });
        }

        const token = auth.split(" ")[1];
        const decoded = await jwt.verify(token);

        if (!decoded || !decoded.id || typeof decoded.id !== "string") {
          return status(401, { message: "Unauthorized" });
        }

        const user = await prisma.user.findUnique({
          where: { id: decoded.id },
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            balance: true,
            membershipPoints: true,
            totalPlayedHours: true,
          },
        });

        if (!user) {
          return status(404, { message: "ไม่พบผู้ใช้" });
        }

        return {
          message: "User data",
          data: user,
        };
      },
      {
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String(),
              name: t.String(),
              phone: t.String(),
              email: t.Nullable(t.String()), // เพราะ email ใน schema อาจเป็น null
              balance: t.Number(),
              membershipPoints: t.Number(),
              totalPlayedHours: t.Number(),
            }),
          }),
          401: t.Object({
            message: t.String(),
          }),
          404: t.Object({
            message: t.String(),
          }),
        },
      }
    );

    app.post("/logout", async ({ headers }) => {
      const auth = headers.authorization;

      if (!auth) {
        return { massage: "Token ไม่ถูกต้อง" };
      }

      const token = auth.split(" ")[1];

      const blacklisted = await prisma.blacklistedToken.findUnique({
        where: { token },
      });

      if (blacklisted) {
        return { massage: "Token ไม่ถูกต้อง" };
      }

      await prisma.blacklistedToken.create({
        data: {
          token,
          expiredAt: new Date(Date.now() + 1000 * 60 * 60),
        },
      });
    return { message: "ออกจากระบบสำเร็จ" };
    
    },);

    return app;
  });
