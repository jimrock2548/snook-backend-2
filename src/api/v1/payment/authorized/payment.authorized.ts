import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt";

const prisma = new PrismaClient();

export const paymentAuthorized = new Elysia()
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "super-secrets",
      exp: "1h",
    })
  )
  .group("/api/v1/payment/authorized", (app) => {
    //POST สร้าง บิล ของโต๊ะ
    app.post(
      "/payments",
      async ({ jwt, headers, body, status }) => {
        // --- auth (user) ---
        const auth = headers.authorization;
        if (!auth) return status(401, { message: "Unauthorized" });
        const token = auth.split(" ")[1];

        const decoded = await jwt.verify(token).catch(() => null);
        if (!decoded || typeof (decoded as any).id !== "string") {
          return status(401, { message: "Unauthorized" });
        }
        const userId = (decoded as any).id as string;

        const { reservationId, method } = body as {
          reservationId: string;
          method: "WALLET_BALANCE" | "CASH" | "BANK_TRANSFER" | "QR_PAYMENT";
        };

        // --- โหลด reservation (ต้องเป็นของ user เอง) ---
        const reservation = await prisma.reservation.findUnique({
          where: { id: reservationId },
          include: {
            table: {
              select: { hourlyRate: true, id: true, number: true, type: true },
            },
            user: true,
            payments: true,
          },
        });
        if (!reservation)
          return status(404, { message: "Reservation not found" });
        if (reservation.userId !== userId)
          return status(403, { message: "Forbidden" });
        if (reservation.status === "CANCELLED") {
          return status(409, { message: "Reservation has been cancelled" });
        }
        if (reservation.payments.some((p) => p.status === "PAID")) {
          return status(409, { message: "Already paid" });
        }

        // --- กันสร้าง PENDING ซ้ำ (สำหรับวิธีอื่น) ---
        const hasPending = reservation.payments.some(
          (p) => p.status === "PENDING"
        );
        if (hasPending && method !== "WALLET_BALANCE") {
          return status(409, {
            message: "A pending payment already exists for this reservation",
          });
        }

        // =========================
        // ✅ แก้เฉพาะเคส WALLET เท่านั้น
        // =========================
        if (method === "WALLET_BALANCE") {
          // base = totalPrice หรือคำนวณจาก duration*rate
          const duration = Number(reservation.duration ?? 0);
          const rate = Number(reservation.table?.hourlyRate ?? 0);
          const base = Number(reservation.totalPrice ?? duration * rate);

          // โปร: duration>=4 -> free1hour (ไม่สน onlyWallet ที่นี่ เพราะ method คือ WALLET อยู่แล้ว)
          const promo = await prisma.promotion.findFirst({
            where: {
              isActive: true,
              condition: "duration>=4",
              reward: "free1hour",
            },
            select: { id: true },
          });

          let discount = 0;
          if (promo && duration >= 4) {
            discount = Math.min(rate, base); // ฟรี 1 ชม. (cap ไม่เกินยอดบิล)
          }

          const finalAmount = Math.max(0, base - discount);

          // หักเงิน + สร้าง payment + บันทึกการใช้โปร (ถ้ามี) ใน transaction เดียว
          const paidPayment = await prisma
            .$transaction(async (tx) => {
              // เช็ก balance
              const user = await tx.user.findUnique({
                where: { id: userId },
                select: { balance: true },
              });
              if (!user) throw new Error("USER_NOT_FOUND");
              if ((user.balance ?? 0) < finalAmount)
                throw new Error("INSUFFICIENT_BALANCE");

              // หักเงิน
              await tx.user.update({
                where: { id: userId },
                data: { balance: { decrement: finalAmount } },
              });

              // สร้าง payment = PAID
              const p = await tx.payment.create({
                data: {
                  userId,
                  reservationId,
                  amount: finalAmount,
                  method: "WALLET_BALANCE",
                  status: "PAID",
                  paidAt: new Date(),
                },
                include: {
                  reservation: {
                    select: {
                      id: true,
                      status: true,
                      startTime: true,
                      endTime: true,
                      table: { select: { id: true, number: true, type: true } },
                    },
                  },
                },
              });

              // บันทึกการใช้โปร (ถ้ามีส่วนลด)
              if (discount > 0 && promo?.id) {
                await tx.promotionUsage.create({
                  data: {
                    promotionId: promo.id,
                    userId,
                    paymentId: p.id,
                  },
                });
              }

              return p;
            })
            .catch((e) => {
              if (e instanceof Error && e.message === "INSUFFICIENT_BALANCE") {
                return null;
              }
              throw e;
            });

          if (!paidPayment) {
            return status(409, { message: "Insufficient wallet balance" });
          }

          // response คงรูปแบบเดิม
          return status(201, {
            message: "Payment completed with wallet",
            data: {
              id: paidPayment.id,
              status: "PAID",
              amount: paidPayment.amount, // = base - discount
              method: "WALLET_BALANCE",
              paidAt: paidPayment.paidAt?.toISOString() ?? null,
              reservation: {
                id: paidPayment.reservation.id,
                status: paidPayment.reservation.status,
                startTime:
                  paidPayment.reservation.startTime?.toISOString() ?? null,
                endTime: paidPayment.reservation.endTime?.toISOString() ?? null,
                table: paidPayment.reservation.table
                  ? {
                      id: paidPayment.reservation.table.id,
                      number: paidPayment.reservation.table.number,
                      type: paidPayment.reservation.table.type,
                    }
                  : null,
              },
            },
          });
        }

        // method อื่น ๆ QR / CASH

        const amount = reservation.totalPrice ?? 0;

        const payment = await prisma.payment.create({
          data: {
            userId,
            reservationId,
            amount,
            method, // CASH | BANK_TRANSFER | QR_PAYMENT
            status: "PENDING",
          },
          include: {
            reservation: {
              include: { table: true },
            },
          },
        });

        return status(201, {
          message: "Payment created",
          data: {
            id: payment.id,
            status: "PENDING",
            amount: payment.amount,
            method: payment.method,
            paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
            reservation: {
              id: payment.reservationId,
              status: payment.reservation.status,
              startTime: payment.reservation.startTime?.toISOString() ?? null,
              endTime: payment.reservation.endTime?.toISOString() ?? null,
              table: payment.reservation.table
                ? {
                    id: payment.reservation.table.id,
                    number: payment.reservation.table.number,
                    type: payment.reservation.table.type,
                  }
                : null,
            },
          },
        });
      },
      {
        body: t.Object({
          reservationId: t.String({ format: "uuid" }),
          method: t.Union([
            t.Literal("CASH"),
            t.Literal("WALLET_BALANCE"),
            t.Literal("BANK_TRANSFER"),
            t.Literal("QR_PAYMENT"),
          ]),
        }),
        response: {
          201: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              status: t.Union([t.Literal("PENDING"), t.Literal("PAID")]),
              amount: t.Number(),
              method: t.Union([
                t.Literal("CASH"),
                t.Literal("WALLET_BALANCE"),
                t.Literal("BANK_TRANSFER"),
                t.Literal("QR_PAYMENT"),
              ]),
              paidAt: t.Nullable(t.String({ format: "date-time" })),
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
    //GET payment ของตัวเอง
    app.get("/my", async ({ headers, jwt, set, status }) => {
      // --- ตรวจ token ---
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

      const userId = (decoded as any).userId;

      // --- ดึงรายการจ่ายของ user นี้ ---
      const payments = await prisma.payment.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        include: {
          reservation: {
            select: {
              id: true,
              status: true,
              startTime: true,
              endTime: true,
              table: { select: { number: true, type: true } },
            },
          },
        },
      });

      // --- แปลงให้เรียบง่าย ---
      const data = payments.map((p) => ({
        id: p.id,
        status: p.status, // PENDING | PAID | CANCELLED
        amount: p.amount,
        method: p.method, // CASH | WALLET_BALANCE | BANK_TRANSFER | QR_PAYMENT
        createdAt: p.createdAt.toISOString(),
        paidAt: p.paidAt ? p.paidAt.toISOString() : null,
        table: p.reservation?.table
          ? {
              number: p.reservation.table.number,
              type: p.reservation.table.type,
            }
          : null,
      }));

      return { message: "My payments", data };
    });

    
    return app;
  });
