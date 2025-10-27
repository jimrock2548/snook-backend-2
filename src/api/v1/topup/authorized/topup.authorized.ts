import { Elysia, t } from "elysia";
import { PrismaClient} from "@prisma/client";
import jwt from "@elysiajs/jwt";

const prisma = new PrismaClient();
export const topupAuthorized = new Elysia()
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "super-secrets",
      exp: "1h",
    })
  )
  .group("/api/v1/topup/authorized", (app) => {

    app.post("/topup", async ({ headers, body, jwt, set, status }) => {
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
      const userId = (decoded as any).id;
      const { amount, method } = body;

      // ตรวจสอบค่าที่ส่งมา
      if (!amount || amount <= 0) {
        set.status = 400;
        return { message: "Invalid amount" };
      }
      if (!["BANK_TRANSFER", "QR_CODE", "CASH"].includes(method)) {
        set.status = 400;
        return { message: "Invalid method" };
      }

      // --- สร้าง topup ---
      const topup = await prisma.topup.create({
        data: {
          userId,
          amount,
          method,
          status: "PENDING",
        },
      });

      return {
        message: "Topup created",
        data: {
          id: topup.id,
          amount: topup.amount,
          method: topup.method,
          status: topup.status,
          createdAt: topup.createdAt.toISOString(),
        },
      };
    },
    {
      body: t.Object({
        amount : t.Number(),
        method : t.Union([
          t.Literal("BANK_TRANSFER"),
          t.Literal("QR_CODE"),
          t.Literal("CASH")
        ])
      })
    }
  
  );

    return app;
  });
