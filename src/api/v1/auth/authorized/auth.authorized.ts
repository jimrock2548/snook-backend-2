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

     app.get(
      "/history",
      async ({ jwt, headers, status }) => {
        const auth = headers.authorization;
        if (!auth) {
          return status(401, { message: "Unauthorized" });
        }

        const token = auth.split(" ")[1];
        const decoded = await jwt.verify(token);

        if (!decoded || !decoded.id || typeof decoded.id !== "string") {
          return status(401, { message: "Unauthorized" });
        }

        const userId = decoded.id;

        // ดึง queueSessions ที่จบแล้ว
        const sessions = await prisma.queueSession.findMany({
          where: { userId, status: "COMPLETED" },
          include: {
            table: { select: { number: true, type: true } },
            payments: {
              where: { status: "PAID" },
              select: { amount: true, method: true, paidAt: true },
            },
          },
          orderBy: { startTime: "desc" },
        });

        // summary
        const totalSessions = sessions.length;
        const hoursPlayed = sessions.reduce((sum, s) => sum + (s.duration ?? 0), 0);
        const totalSpent = sessions.reduce(
          (sum, s) => sum + (s.payments[0]?.amount ?? 0),
          0
        );

        const history = sessions.map((s) => ({
          table: `${s.table?.type} #${s.table?.number}`,
          start: s.startTime,
          end: s.endTime,
          duration: s.duration,
          amount: s.payments[0]?.amount ?? 0,
          method: s.payments[0]?.method ?? null,
        }));

        return {
          message: "User history",
          data: {
            totalSessions,
            hoursPlayed,
            totalSpent,
            history,
          },
        };
      },
      {
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              totalSessions: t.Number(),
              hoursPlayed: t.Number(),
              totalSpent: t.Number(),
              history: t.Array(
                t.Object({
                  table: t.String(),
                  start: t.String(),
                  end: t.String(),
                  duration: t.Number(),
                  amount: t.Number(),
                  method: t.Union([t.String(), t.Null()]),
                })
              ),
            }),
          }),
          401: t.Object({ message: t.String() }),
        },
      }
    );

    app.get(
      "/history",
      async ({ jwt, headers, status }) => {
        const auth = headers.authorization;
        if (!auth) {
          return status(401, { message: "Unauthorized" });
        }

        const token = auth.split(" ")[1];
        const decoded = await jwt.verify(token);

        if (!decoded || !decoded.id || typeof decoded.id !== "string") {
          return status(401, { message: "Unauthorized" });
        }

        const sessions = await prisma.queueSession.findMany({
          where: {
            userId: decoded.id,
            status: "COMPLETED",
          },
          include: {
            table: true,
            payments: true,
          },
          orderBy: { startTime: "desc" },
        });

        const history = sessions.map((s) => ({
          table: s.table ? `${s.table.type} #${s.table.number}` : "N/A",
          start: s.startTime ? s.startTime.toISOString() : null,
          end: s.endTime ? s.endTime.toISOString() : null,
          duration: s.duration,
          amount: s.payments[0]?.amount ?? 0,
          method: s.payments[0]?.method ?? null,
        }));

        return {
          message: "User history",
          data: {
            totalSessions: sessions.length,
            hoursPlayed: sessions.reduce((sum, s) => sum + (s.duration ?? 0), 0),
            totalSpent: sessions.reduce(
              (sum, s) => sum + (s.payments[0]?.amount ?? 0),
              0
            ),
            history,
          },
        };
      },
      {
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              totalSessions: t.Number(),
              hoursPlayed: t.Number(),
              totalSpent: t.Number(),
              history: t.Array(
                t.Object({
                  table: t.String(),
                  start: t.Nullable(t.String()),
                  end: t.Nullable(t.String()),
                  duration: t.Nullable(t.Number()),
                  amount: t.Number(),
                  method: t.Nullable(t.String()),
                })
              ),
            }),
          }),
          401: t.Object({
            message: t.String(),
          }),
        },
      }
    );


    return app;
  });
