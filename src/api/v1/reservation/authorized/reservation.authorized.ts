import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt";

const prisma = new PrismaClient();

export const reservationAuthorized = new Elysia()
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "super-secrets",
      exp: "1h",
    })
  )
  .group("/api/v1/reservation/authorized", (app) => {
    app.post(
      "/reservations",
      async ({ jwt, headers, body, status }) => {
        const { tableId, startTime, duration } = body;

        const auth = headers.authorization;
        if (!auth) return status(401, { message: "Unauthorized" });

        const token = auth.split(" ")[1];

        const blacklisted = await prisma.blacklistedToken.findUnique({
          where: { token },
        });
        if (blacklisted) return status(401, { message: "Unauthorized" });

        const decoded = await jwt.verify(token);
        if (!decoded || !decoded.id || typeof decoded.id !== "string") {
          return status(401, { message: "Unauthorized" });
        }

        const table = await prisma.table.findUnique({
          where: { id: tableId },
        });
        if (!table) return status(400, { message: "ไม่พบโต๊ะที่เลือก" });

        const start = new Date(startTime);
        const end = new Date(start.getTime() + duration * 60 * 60 * 1000);

        const reservation = await prisma.reservation.create({
          data: {
            userId: decoded.id,
            tableId,
            startTime: start,
            endTime: end,
            duration,
            status: "PENDING",
            totalPrice: table.hourlyRate * duration,
          },
          include: { table: true },
        });

        return status(201, {
          message: "Reservation created successfully",
          data: {
            id: reservation.id,
            table: {
              id: reservation.table.id,
              number: reservation.table.number,
              type: reservation.table.type,
            },
            startTime: reservation.startTime.toISOString(),
            endTime: reservation.endTime.toISOString(),
            duration: reservation.duration,
            status: reservation.status,
            totalPrice: reservation.totalPrice,
          },
        });
      },
      {
        body: t.Object({
          tableId: t.String({ format: "uuid" }),
          startTime: t.String({ format: "date-time" }),
          duration: t.Number({ minimum: 1 }),
        }),
        response: {
          201: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              table: t.Object({
                id: t.String({ format: "uuid" }),
                number: t.Number(),
                type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
              }),
              startTime: t.String({ format: "date-time" }),
              endTime: t.String({ format: "date-time" }),
              duration: t.Number(),
              status: t.Union([
                t.Literal("PENDING"),
                t.Literal("CONFIRMED"),
                t.Literal("COMPLETED"),
                t.Literal("CANCELLED"),
              ]),
              totalPrice: t.Number(),
            }),
          }),
          400: t.Object({ message: t.String() }),
          401: t.Object({ message: t.String() }),
          409: t.Object({ message: t.String() }),
        },
      }
    );

    return app;
  });
