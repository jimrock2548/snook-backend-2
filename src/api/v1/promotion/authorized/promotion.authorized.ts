import { Elysia, t } from "elysia";
import jwt from "@elysiajs/jwt";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
export const promotionAuthorized = new Elysia()
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "super-secrets",
      exp: "1h",
    })
  )
  .group("/api/v1/promotion/authorized", (app) => {
    app.post(
      "/apply",
      async ({ body, set, headers, jwt, status }) => {
        const auth = headers.authorization;
        if (!auth) return status(401, { message: "Unauthorized" });
        const token = auth.split(" ")[1];

        const decoded = await jwt.verify(token);
        if (!decoded || typeof decoded.id !== "string") {
          return status(401, { message: "Unauthorized" });
        }

        const { reservationId, method } = body as {
          reservationId: string;
          method?: "WALLET_BALANCE" | "CASH" | "BANK_TRANSFER" | "QR_PAYMENT";
        };

        // 1) โหลดข้อมูลที่ต้องใช้
        const r = await prisma.reservation.findUnique({
          where: { id: reservationId },
          include: {
            table: { select: { hourlyRate: true } },
            payments: { select: { status: true } },
          },
        });
        if (!r || !r.table) {
          set.status = 404;
          return {
            eligible: false,
            discountAmount: 0,
            finalAmount: 0,
            rewardType: "",
            message: "Reservation not found",
          };
        }

        // กันเคสที่ไม่ควรคิดโปรแล้ว
        const alreadyPaid = r.payments.some((p) => p.status === "PAID");
        if (r.status === "COMPLETED" || alreadyPaid) {
          return {
            eligible: false,
            discountAmount: 0,
            finalAmount: 0,
            rewardType: "",
            message: "Already paid or completed",
          };
        }

        const duration = Number(r.duration ?? 0);
        const rate = Number(r.table.hourlyRate ?? 0);
        const base = Math.max(0, duration * rate);

        // 2) ดึงโปรที่เปิดใช้งาน (โฟกัส rule: duration>=4 + free1hour)
        const promo = await prisma.promotion.findFirst({
          where: {
            isActive: true,
            condition: "duration>=4",
            reward: "free1hour",
          },
          select: { id: true, onlyWallet: true },
        });

        // 3) คำนวณส่วนลดจากโปร (ถ้าผ่านเงื่อนไข)
        let discount = 0;
        let rewardType = "";
        let message = "No applicable promotion";

        if (promo && duration >= 4) {
          discount = Math.min(rate, base); // ฟรี 1 ชม. (cap ไม่เกินยอดบิล)
          rewardType = "FREE_HOUR";
          message = promo.onlyWallet
            ? "Promotion applies only when paying with WALLET"
            : "Free 1 hour applied";

          // ถ้าระบุ method มา แล้วโปรนี้บังคับ wallet แต่ method ไม่ใช่ wallet → ยังบอกผลให้เห็น แต่แจ้งข้อความไว้
          if (promo.onlyWallet && method && method !== "WALLET_BALANCE") {
            message = "Promotion applies only when paying with WALLET";
          }
        }

        const finalAmount = Math.max(0, base - discount);

        // 4) ส่งกลับให้ UI เอาไปแสดงก่อนตัดเงิน
        return {
          eligible: discount > 0,
          discountAmount: Number(discount.toFixed(2)),
          finalAmount: Number(finalAmount.toFixed(2)),
          rewardType, // "", "FREE_HOUR"
          message,
        };
      },
      {
        body: t.Object({
          reservationId: t.String({ format: "uuid" }),
          method: t.Optional(
            t.Union([
              t.Literal("WALLET_BALANCE"),
              t.Literal("CASH"),
              t.Literal("BANK_TRANSFER"),
              t.Literal("QR_PAYMENT"),
            ])
          ),
        }),
      }
    );

    return app;
  });
