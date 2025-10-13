import { Elysia, t } from "elysia";
import { PrismaClient , PaymentStatus} from "@prisma/client";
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


    app.delete(
      "/reservations/:id",
      async ({ jwt, headers, params, status }) => {
        const auth = headers.authorization;
        if (!auth) return status(401, { message: "Unauthorized" });

        const token = auth.split(" ")[1];

        // ตรวจ token blacklist
        const blacklisted = await prisma.blacklistedToken.findUnique({
          where: { token },
        });
        if (blacklisted) return status(401, { message: "Unauthorized" });

        // verify jwt
        const decoded = await jwt.verify(token);
        if (!decoded || typeof decoded.id !== "string") {
          return status(401, { message: "Unauthorized" });
        }

        // หา reservation
        const reservation = await prisma.reservation.findUnique({
          where: { id: params.id },
          include: {
            payments: { select: { status: true } },
          },
        });

        if (!reservation) return status(404, { message: "Reservation not found" });

        // ต้องเป็นเจ้าของเท่านั้น
        if (reservation.userId !== decoded.id) {
          return status(403, { message: "Forbidden" });
        }

        // ถ้ามีการชำระเงินสำเร็จแล้ว ห้ามยกเลิก (ให้ติดต่อแอดมิน)
        const hasPaid = reservation.payments.some(
          (p) => p.status === PaymentStatus.PAID
        );
        if (hasPaid) {
          return status(409, {
            message: "This reservation has a completed payment. Please contact staff.",
          });
        }

        // ไม่ให้ยกเลิกถ้าข้ามเวลาเริ่ม/จบ หรือโดนปิดไปแล้ว
        const now = new Date();
        if (
          reservation.status === "COMPLETED" ||
          reservation.status === "CANCELLED"
        ) {
          return status(409, { message: `Cannot cancel a ${reservation.status.toLowerCase()} reservation.` });
        }
        if (reservation.startTime && reservation.startTime <= now) {
          return status(409, { message: "Cannot cancel after the start time." });
        }

        // อนุญาตให้ยกเลิกเฉพาะ PENDING/CONFIRMED
        if (!["PENDING", "CONFIRMED"].includes(reservation.status)) {
          return status(409, { message: "Reservation is not cancellable." });
        }

        // อัปเดตเป็น CANCELLED
        const cancelled = await prisma.reservation.update({
          where: { id: reservation.id },
          data: { status: "CANCELLED" },
          select: {
            id: true,
            status: true,
            startTime: true,
            endTime: true,
          },
        });

        return status(200, {
          message: "Reservation cancelled",
          data: {
            id: cancelled.id,
            status: cancelled.status,
            startTime: cancelled.startTime?.toISOString() ?? null,
            endTime: cancelled.endTime?.toISOString() ?? null,
          },
        });
      },
      {
        params: t.Object({
          id: t.String({ format: "uuid" }),
        }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              status: t.Union([
                t.Literal("CANCELLED"),
                t.Literal("PENDING"),
                t.Literal("CONFIRMED"),
                t.Literal("COMPLETED"),
              ]), // จะคืน "CANCELLED"
              startTime: t.Nullable(t.String({ format: "date-time" })),
              endTime: t.Nullable(t.String({ format: "date-time" })),
            }),
          }),
          401: t.Object({ message: t.String() }),
          403: t.Object({ message: t.String() }),
          404: t.Object({ message: t.String() }),
          409: t.Object({ message: t.String() }),
        },
      }
    );

    app.get(
      "/reservations/:id",
      async ({ jwt, headers, params, status }) => {
        // 1) Auth
        const auth = headers.authorization;
        if (!auth) return status(401, { message: "Unauthorized" });

        const token = auth.split(" ")[1];

        // Blacklist check
        const blacklisted = await prisma.blacklistedToken.findUnique({
          where: { token },
        });
        if (blacklisted) return status(401, { message: "Unauthorized" });

        const decoded = await jwt.verify(token);
        if (!decoded || typeof decoded.id !== "string")
          return status(401, { message: "Unauthorized" });

        // 2) Query reservation (with table + payments)
        const r = await prisma.reservation.findUnique({
          where: { id: params.id },
          include: {
            table: {
              select: { id: true, number: true, type: true, hourlyRate: true },
            },
            payments: {
              select: {
                id: true,
                amount: true,
                method: true,
                status: true,
                paidAt: true,
                referenceCode: true,
              },
              orderBy: { createdAt: "asc" },
            },
          },
        });

        // 3) Ownership & existence
        if (!r || r.userId !== decoded.id) {
          // ซ่อนรายละเอียดหากไม่ใช่เจ้าของ
          return status(404, { message: "Reservation not found" });
        }

        // 4) Shape response
        return status(200, {
          message: "Reservation detail",
          data: {
            id: r.id,
            status: r.status,
            startTime: r.startTime?.toISOString() ?? null,
            endTime: r.endTime?.toISOString() ?? null,
            duration: r.duration ?? null,
            totalPrice: r.totalPrice ?? null,
            table: r.table
              ? {
                  id: r.table.id,
                  number: r.table.number,
                  type: r.table.type,
                  hourlyRate: r.table.hourlyRate,
                }
              : null,
            payments: r.payments.map((p) => ({
              id: p.id,
              amount: p.amount,
              method: p.method,
              status: p.status,
              paidAt: p.paidAt ? p.paidAt.toISOString() : null,
              referenceCode: p.referenceCode ?? null,
            })),
          },
        });
      },
      {
        params: t.Object({
          id: t.String({ format: "uuid" }),
        }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              status: t.Union([
                t.Literal("PENDING"),
                t.Literal("CONFIRMED"),
                t.Literal("COMPLETED"),
                t.Literal("CANCELLED"),
              ]),
              startTime: t.Nullable(t.String({ format: "date-time" })),
              endTime: t.Nullable(t.String({ format: "date-time" })),
              duration: t.Nullable(t.Number()),
              totalPrice: t.Nullable(t.Number()),
              table: t.Nullable(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  number: t.Number(),
                  type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
                  hourlyRate: t.Number(),
                })
              ),
              payments: t.Array(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  amount: t.Number(),
                  method: t.Union([
                    t.Literal("CASH"),
                    t.Literal("WALLET_BALANCE"),
                    t.Literal("BANK_TRANSFER"),
                    t.Literal("QR_PAYMENT"),
                  ]),
                  status: t.Union([
                    t.Literal("PENDING"),
                    t.Literal("PAID"),
                    t.Literal("CANCELLED"),
                  ]),
                  paidAt: t.Nullable(t.String({ format: "date-time" })),
                  referenceCode: t.Nullable(t.String()),
                })
              ),
            }),
          }),
          401: t.Object({ message: t.String() }),
          404: t.Object({ message: t.String() }),
        },
      }
    );

    app.get(
      "/reservations",
      async ({ jwt, headers, query, status }) => {
        // 1) Auth
        const auth = headers.authorization;
        if (!auth) return status(401, { message: "Unauthorized" });

        const token = auth.split(" ")[1];

        // Blacklist check
        const blacklisted = await prisma.blacklistedToken.findUnique({
          where: { token },
        });
        if (blacklisted) return status(401, { message: "Unauthorized" });

        const decoded = await jwt.verify(token);
        if (!decoded || typeof decoded.id !== "string") {
          return status(401, { message: "Unauthorized" });
        }

        // 2) Build filter
        const where: any = { userId: decoded.id as string };
        if (query.status) {
          where.status = query.status; // PENDING | CONFIRMED | COMPLETED | CANCELLED
        }

        // 3) Query reservations (include table + first payment)
        const reservations = await prisma.reservation.findMany({
          where,
          include: {
            table: { select: { id: true, number: true, type: true, hourlyRate: true } },
            payments: {
              select: { id: true, amount: true, method: true, status: true, paidAt: true },
              orderBy: { createdAt: "desc" },
              take: 1, // เอา payment ล่าสุดพอสำหรับหน้า list
            },
          },
          orderBy: { startTime: "desc" },
        });

        // 4) Shape response
        return status(200, {
          message: "My reservations",
          data: reservations.map((r) => ({
            id: r.id,
            status: r.status,
            startTime: r.startTime ? r.startTime.toISOString() : null,
            endTime: r.endTime ? r.endTime.toISOString() : null,
            duration: r.duration ?? null,
            totalPrice: r.totalPrice ?? null,
            table: r.table
              ? {
                  id: r.table.id,
                  number: r.table.number,
                  type: r.table.type,
                  hourlyRate: r.table.hourlyRate,
                }
              : null,
            lastPayment: r.payments[0]
              ? {
                  id: r.payments[0].id,
                  amount: r.payments[0].amount,
                  method: r.payments[0].method,
                  status: r.payments[0].status,
                  paidAt: r.payments[0].paidAt ? r.payments[0].paidAt.toISOString() : null,
                }
              : null,
          })),
        });
      },
      {
        query: t.Object({
          status: t.Optional(
            t.Union([
              t.Literal("PENDING"),
              t.Literal("CONFIRMED"),
              t.Literal("COMPLETED"),
              t.Literal("CANCELLED"),
            ])
          ),
        }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Array(
              t.Object({
                id: t.String({ format: "uuid" }),
                status: t.Union([
                  t.Literal("PENDING"),
                  t.Literal("CONFIRMED"),
                  t.Literal("COMPLETED"),
                  t.Literal("CANCELLED"),
                ]),
                startTime: t.Nullable(t.String({ format: "date-time" })),
                endTime: t.Nullable(t.String({ format: "date-time" })),
                duration: t.Nullable(t.Number()),
                totalPrice: t.Nullable(t.Number()),
                table: t.Nullable(
                  t.Object({
                    id: t.String({ format: "uuid" }),
                    number: t.Number(),
                    type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
                    hourlyRate: t.Number(),
                  })
                ),
                lastPayment: t.Nullable(
                  t.Object({
                    id: t.String({ format: "uuid" }),
                    amount: t.Number(),
                    method: t.Union([
                      t.Literal("CASH"),
                      t.Literal("WALLET_BALANCE"),
                      t.Literal("BANK_TRANSFER"),
                      t.Literal("QR_PAYMENT"),
                    ]),
                    status: t.Union([
                      t.Literal("PENDING"),
                      t.Literal("PAID"),
                      t.Literal("CANCELLED"),
                    ]),
                    paidAt: t.Nullable(t.String({ format: "date-time" })),
                  })
                ),
              })
            ),
          }),
          401: t.Object({ message: t.String() }),
        },
      }
    );


    return app;
  });
