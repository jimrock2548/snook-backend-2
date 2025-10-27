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
    //PATCH เพื่อ Confirm reservationpayment สำหรับ Admin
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
    //GET payment เฉพาะ ID
    app.get(
      "/payments/:id",
      // handler หลัก
      async ({ params, status , headers ,adminJwt}) => {
        const auth = headers.authorization;
        if (!auth) return status(401, { message: "Unauthorized" });
        const token = auth.split(" ")[1];

        // verify token ด้วย adminJwt
        const decoded = await adminJwt.verify(token);
        if (!decoded || (decoded as any).tokenType !== "admin") {
          return status(403, { message: "Forbidden" });
        }

        const { id } = params;

        const payment = await prisma.payment.findUnique({
          where: { id },
          include: {
            // ผู้ชำระ
            user: { select: { id: true, name: true, phone: true, email: true } },
            // แอดมินที่ยืนยัน
            confirmedBy: {
              select: { id: true, name: true, username: true, role: true },
            },
            // การจองที่ผูกกับบิลนี้ + โต๊ะ + ผู้จอง (ถ้ามี)
            reservation: {
              select: {
                id: true,
                status: true,
                startTime: true,
                endTime: true,
                duration: true,
                totalPrice: true,
                table: { select: { id: true, number: true, type: true } },
                user: { select: { id: true, name: true, phone: true, email: true } },
                guestName: true,
                guestPhone: true,
              },
            },
            // การใช้โปร (ถ้ามี)
            promotionUsages: {
              select: {
                id: true,
                appliedAt: true,
                promotion: { select: { id: true, name: true } },
              },
              orderBy: { appliedAt: "desc" },
            },
          },
        });

        if (!payment) return status(404, { message: "Payment not found" });

        return status(200, {
          message: "Payment detail",
          data: {
            id: payment.id,
            status: payment.status, // "PENDING" | "PAID" | "CANCELLED"
            amount: payment.amount,
            method: payment.method, // "CASH" | "WALLET_BALANCE" | "BANK_TRANSFER" | "QR_PAYMENT"
            referenceCode: payment.referenceCode ?? null,
            createdAt: payment.createdAt.toISOString(),
            paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,

            user: payment.user
              ? {
                  id: payment.user.id,
                  name: payment.user.name,
                  phone: payment.user.phone ?? null,
                  email: payment.user.email ?? null,
                }
              : null,

            confirmedBy: payment.confirmedBy
              ? {
                  id: payment.confirmedBy.id,
                  name: payment.confirmedBy.name,
                  username: payment.confirmedBy.username,
                  role: payment.confirmedBy.role, // "OWNER" | "STAFF"
                }
              : null,

            reservation: payment.reservation
              ? {
                  id: payment.reservation.id,
                  status: payment.reservation.status,
                  startTime: payment.reservation.startTime
                    ? payment.reservation.startTime.toISOString()
                    : null,
                  endTime: payment.reservation.endTime
                    ? payment.reservation.endTime.toISOString()
                    : null,
                  duration: payment.reservation.duration ?? null,
                  totalPrice: payment.reservation.totalPrice ?? null,
                  table: payment.reservation.table
                    ? {
                        id: payment.reservation.table.id,
                        number: payment.reservation.table.number,
                        type: payment.reservation.table.type, // "SNOOKER" | "POOL"
                      }
                    : null,
                  // เผื่อกรณี guest
                  user: payment.reservation.user
                    ? {
                        id: payment.reservation.user.id,
                        name: payment.reservation.user.name,
                        phone: payment.reservation.user.phone ?? null,
                        email: payment.reservation.user.email ?? null,
                      }
                    : payment.reservation.guestName
                    ? {
                        id: null,
                        name: payment.reservation.guestName,
                        phone: payment.reservation.guestPhone ?? null,
                        email: null,
                      }
                    : null,
                }
              : null,

            promotions:
              payment.promotionUsages.length > 0
                ? payment.promotionUsages.map((u) => ({
                    id: u.id,
                    appliedAt: u.appliedAt.toISOString(),
                    promotion: { id: u.promotion.id, name: u.promotion.name },
                  }))
                : [],
          },
        });
      },
      {
        params: t.Object({ id: t.String({ format: "uuid" }) }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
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
              referenceCode: t.Nullable(t.String()),
              createdAt: t.String({ format: "date-time" }),
              paidAt: t.Nullable(t.String({ format: "date-time" })),
              user: t.Nullable(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  name: t.String(),
                  phone: t.Nullable(t.String()),
                  email: t.Nullable(t.String()),
                })
              ),
              confirmedBy: t.Nullable(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  name: t.String(),
                  username: t.String(),
                  role: t.Union([t.Literal("OWNER"), t.Literal("STAFF")]),
                })
              ),
              reservation: t.Nullable(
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
                    })
                  ),
                  user: t.Nullable(
                    t.Object({
                      id: t.Nullable(t.String({ format: "uuid" })),
                      name: t.String(),
                      phone: t.Nullable(t.String()),
                      email: t.Nullable(t.String()),
                    })
                  ),
                })
              ),
              promotions: t.Array(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  appliedAt: t.String({ format: "date-time" }),
                  promotion: t.Object({
                    id: t.String({ format: "uuid" }),
                    name: t.String(),
                  }),
                })
              ),
            }),
          }),
          401: t.Object({ message: t.String() }),
          403: t.Object({ message: t.String() }),
          404: t.Object({ message: t.String() }),
        },
      }
    );
    //PATCH เพื่อ Confirm การเติมเงิน TOPUP
     app.patch(
      "/topups/:id/confirm",
      async ({ params, headers, adminJwt, set }) => {

        const auth = headers.authorization;
        const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
        if (!token) {
          set.status = 401;
          return { message: "Unauthorized" };
        }
        const decoded = await adminJwt.verify(token).catch(() => null);
        if (
          !decoded ||
          (decoded as any).tokenType !== "admin" ||
          typeof (decoded as any).adminId !== "string"
        ) {
          set.status = 403;
          return { message: "Forbidden" };
        }
        const adminId = (decoded as any).adminId as string;

        // --- โหลดท็อปอัป ---
        const topup = await prisma.topup.findUnique({
          where: { id: params.id },
          select: { id: true, userId: true, amount: true, method: true, status: true },
        });
        if (!topup) {
          set.status = 404;
          return { message: "Topup not found" };
        }

        // อนุญาตเฉพาะ CASH
        if (topup.method !== "CASH") {
          set.status = 409;
          return { message: "Only CASH topups can be confirmed here (use slip check for BANK_TRANSFER/QR_CODE)" };
        }

        // ต้องอยู่สถานะ PENDING
        if (topup.status !== "PENDING") {
          set.status = 409;
          return { message: "Only PENDING topups can be confirmed" };
        }

        // --- ยืนยัน + บวก balance แบบ atomic ---
        const result = await prisma.$transaction(async (tx) => {
          // บวกเงินเข้ากระเป๋า
          const u = await tx.user.update({
            where: { id: topup.userId },
            data: { balance: { increment: topup.amount } },
            select: { id: true, balance: true },
          });

          // อัปเดตสถานะ topup
          const t = await tx.topup.update({
            where: { id: topup.id },
            data: {
              status: "COMPLETED",
              confirmedById: adminId,
            },
            select: { id: true, amount: true, method: true, status: true },
          });

          return { updatedTopup: t, user: u };
        });

        return {
          message: "Topup confirmed (CASH)",
          data: {
            id: result.updatedTopup.id,
            status: result.updatedTopup.status, // COMPLETED
            amount: result.updatedTopup.amount,
            method: result.updatedTopup.method, // CASH
            user: { id: result.user.id, balance: result.user.balance },
          },
        };
      },
      {
        params: t.Object({ id: t.String({ format: "uuid" }) }),
      }
    );


    return app; 
  } 
); 
