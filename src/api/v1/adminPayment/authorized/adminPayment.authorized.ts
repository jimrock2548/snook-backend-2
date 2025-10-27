import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt";

const prisma = new PrismaClient();
export const adminPaymentAuthorized = new Elysia()
.use(
    jwt({
      name: "adminJwt",
      secret: process.env.ADMIN_JWT_SECRET || "super-admin-secret",
      exp: "2h",
    })
  )
.group( 
  "/api/v1/adminPayment/authorized", 
  (app) =>{
    //PATCH เพื่อ Confirm payment สำหรับ Admin
     app.patch(
      "/payments/:id/confirm",
      async ({ params, body, headers, status, adminJwt }) => {
        // --- Auth ---
        const auth = headers.authorization;
        if (!auth) return status(401, { message: "Unauthorized" });
        const token = auth.split(" ")[1];

        // verify token ด้วย adminJwt
        const decoded = await adminJwt.verify(token);
        if (!decoded || (decoded as any).tokenType !== "admin") {
          return status(403, { message: "Forbidden" });
        }
        const adminId = (decoded as any).adminId as string;

        // --- Load Payment ---
        const { id } = params;
        const { referenceCode } = body;

        const payment = await prisma.payment.findUnique({
          where: { id },
          include: {
            reservation: { include: { table: true, user: true } },
            confirmedBy: {
              select: { id: true, name: true, username: true, role: true },
            },
          },
        });
        if (!payment) return status(404, { message: "Payment not found" });
        if (payment.status !== "PENDING") {
          return status(409, {
            message: "Only PENDING payment can be confirmed",
          });
        }

        // --- Update -> PAID ---
        const updated = await prisma.payment.update({
          where: { id: payment.id },
          data: {
            status: "PAID",
            paidAt: new Date(),
            confirmedById: adminId,
            referenceCode: referenceCode ?? payment.referenceCode ?? null,
          },
          include: {
            reservation: { include: { table: true, user: true } },
            confirmedBy: {
              select: { id: true, name: true, username: true, role: true },
            },
          },
        });

        // --- Response ---
        return status(200, {
          message: "Payment confirmed",
          data: {
            id: updated.id,
            status: "PAID" as const, // <- literal แก้ TypeScript error
            amount: updated.amount,
            method: updated.method,
            paidAt: updated.paidAt ? updated.paidAt.toISOString() : null,
            referenceCode: updated.referenceCode ?? null,
            confirmedBy: updated.confirmedBy
              ? {
                  id: updated.confirmedBy.id,
                  name: updated.confirmedBy.name,
                  username: updated.confirmedBy.username,
                  role: updated.confirmedBy.role,
                }
              : null,
            reservation: {
              id: updated.reservationId,
              status: updated.reservation.status,
              startTime: updated.reservation.startTime
                ? updated.reservation.startTime.toISOString()
                : null,
              endTime: updated.reservation.endTime
                ? updated.reservation.endTime.toISOString()
                : null,
              table: updated.reservation.table
                ? {
                    id: updated.reservation.table.id,
                    number: updated.reservation.table.number,
                    type: updated.reservation.table.type,
                  }
                : null,
              user: updated.reservation.user
                ? {
                    id: updated.reservation.user.id,
                    name: updated.reservation.user.name,
                    phone: updated.reservation.user.phone,
                    email: updated.reservation.user.email ?? null,
                  }
                : null,
            },
          },
        });
      },
      {
        params: t.Object({
          id: t.String({ format: "uuid" }),
        }),
        body: t.Object({
          referenceCode: t.Optional(t.String()),
        }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              status: t.Literal("PAID"),
              amount: t.Number(),
              method: t.Union([
                t.Literal("CASH"),
                t.Literal("WALLET_BALANCE"),
                t.Literal("BANK_TRANSFER"),
                t.Literal("QR_PAYMENT"),
              ]),
              paidAt: t.Nullable(t.String({ format: "date-time" })),
              referenceCode: t.Nullable(t.String()),
              confirmedBy: t.Nullable(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  name: t.String(),
                  username: t.String(),
                  role: t.Union([t.Literal("OWNER"), t.Literal("STAFF")]),
                })
              ),
              reservation: t.Object({
                id: t.String({ format: "uuid" }),
                status: t.Union([
                  t.Literal("PENDING"),
                  t.Literal("CONFIRMED"),
                  t.Literal("COMPLETED"),
                  t.Literal("CANCELLED"),
                ]),
                startTime: t.Nullable(t.String({ format: "date-time" })),
                endTime: t.Nullable(t.String({ format: "date-time" })),
                table: t.Nullable(
                  t.Object({
                    id: t.String({ format: "uuid" }),
                    number: t.Number(),
                    type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
                  })
                ),
                user: t.Nullable(
                  t.Object({
                    id: t.String({ format: "uuid" }),
                    name: t.String(),
                    phone: t.String(),
                    email: t.Nullable(t.String()),
                  })
                ),
              }),
            }),
          }),
          401: t.Object({ message: t.String() }),
          403: t.Object({ message: t.String() }),
          404: t.Object({ message: t.String() }),
          409: t.Object({ message: t.String() }),
        },
      }
    );
    //GET payment ทั้งหมด
     app.get(
      "/payments",
      async ({ headers, adminJwt, query, set }) => {
        // --- auth (admin) ---
        const auth = headers.authorization;
        if (!auth) {
          set.status = 401;
          return { message: "Unauthorized", data: [] };
        }
        const token = auth.split(" ")[1];

        const decoded = await adminJwt.verify(token);
        if (!decoded || (decoded as any).tokenType !== "admin") {
          set.status = 403;
          return { message: "Forbidden", data: [] };
        }

        // --- parse filters ---
        const {
          status: qStatus,
          dateStart,
          dateEnd,
          take,
        } = query as {
          status?: "PENDING" | "PAID" | "CANCELLED";
          dateStart?: string;
          dateEnd?: string;
          take?: string | number;
        };

        const takeNumRaw = Number(take ?? 50);
        const takeNum = Number.isFinite(takeNumRaw)
          ? Math.min(Math.max(1, Math.trunc(takeNumRaw)), 200)
          : 50;

        const where: any = {};
        if (qStatus) where.status = qStatus;

        if (dateStart || dateEnd) {
          where.createdAt = {};
          if (dateStart) where.createdAt.gte = new Date(dateStart);
          if (dateEnd) where.createdAt.lte = new Date(dateEnd);
        }

        // --- query หลัก ---
        const rows = await prisma.payment.findMany({
          where,
          orderBy: { createdAt: "desc" },
          take: takeNum,
          include: {
            user: { select: { id: true, name: true } },
            confirmedBy: { select: { id: true, name: true } },
            reservation: {
              select: {
                id: true,
                startTime: true,
                endTime: true,
                table: { select: { number: true, type: true } },
              },
            },
          },
        });

        // --- shape ให้ตรง schema ---
        const data = rows.map((p) => ({
          id: p.id,
          status: p.status, // "PENDING" | "PAID" | "CANCELLED"
          amount: p.amount,
          method: p.method, // "CASH" | "WALLET_BALANCE" | "BANK_TRANSFER" | "QR_PAYMENT"
          createdAt: p.createdAt.toISOString(),
          paidAt: p.paidAt ? p.paidAt.toISOString() : null,
          user: p.user ? { id: p.user.id, name: p.user.name } : null,
          confirmedBy: p.confirmedBy
            ? { id: p.confirmedBy.id, name: p.confirmedBy.name }
            : null,
          reservation: p.reservation
            ? {
                id: p.reservation.id,
                startTime: p.reservation.startTime
                  ? p.reservation.startTime.toISOString()
                  : null,
                endTime: p.reservation.endTime
                  ? p.reservation.endTime.toISOString()
                  : null,
                table: p.reservation.table
                  ? {
                      number: p.reservation.table.number,
                      type: p.reservation.table.type,
                    }
                  : null,
              }
            : null,
        }));

        set.status = 200;
        return { message: "Payments list", data };
      },
      {
        query: t.Object({
          status: t.Optional(
            t.Union([
              t.Literal("PENDING"),
              t.Literal("PAID"),
              t.Literal("CANCELLED"),
            ])
          ),
          dateStart: t.Optional(
            t.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" })
          ), // แถม anchor ปิดด้วย
          dateEnd: t.Optional(t.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" })),
          take: t.Optional(t.String()), // ส่งมาเป็น string เดี๋ยว parse
        }),
        response: t.Object({
          message: t.String(),
          data: t.Array(
            t.Object({
              id: t.String({ format: "uuid" }),
              status: t.Union([
                t.Literal("PENDING"),
                t.Literal("PAID"),
                t.Literal("CANCELLED"),
              ]),
              amount: t.Number(),
              method: t.Union([
                t.Literal("CASH"),
                t.Literal("WALLET_BALANCE"),
                t.Literal("BANK_TRANSFER"),
                t.Literal("QR_PAYMENT"),
              ]),
              createdAt: t.String({ format: "date-time" }),
              paidAt: t.Nullable(t.String({ format: "date-time" })),
              user: t.Nullable(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  name: t.String(),
                })
              ),
              confirmedBy: t.Nullable(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  name: t.String(),
                })
              ),
              reservation: t.Nullable(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  startTime: t.Nullable(t.String({ format: "date-time" })),
                  endTime: t.Nullable(t.String({ format: "date-time" })),
                  table: t.Nullable(
                    t.Object({
                      number: t.Number(),
                      type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
                    })
                  ),
                })
              ),
            })
          ),
        }),
      }
    );
    
    return app; 
  } 
); 
