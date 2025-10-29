import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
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
    app.post(
      "/topup",
      async ({ headers, body, jwt, set, status }) => {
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
          amount: t.Number(),
          method: t.Union([
            t.Literal("BANK_TRANSFER"),
            t.Literal("QR_CODE"),
            t.Literal("CASH"),
          ]),
        }),
      }
    );

    app.post(
      "/topups/qr",
      async ({ jwt, headers, body, set }) => {
        // --- auth ---
        const auth = headers.authorization;
        if (!auth) {
          set.status = 401;
          return { message: "Unauthorized" };
        }
        const token = auth.split(" ")[1];
        const decoded = await jwt.verify(token).catch(() => null);
        if (!decoded || typeof (decoded as any).id !== "string") {
          set.status = 401;
          return { message: "Unauthorized" };
        }
        const userId = (decoded as any).id as string;

        // --- parse body ---
        const amount =
          typeof body.amount === "string" ? Number(body.amount) : body.amount;
        const file = body.slip as File | undefined;

        if (!file || typeof (file as any).arrayBuffer !== "function") {
          set.status = 400;
          return { message: "Slip image is required" };
        }
        if (!Number.isFinite(amount) || amount < 1) {
          set.status = 400;
          return { message: "Invalid amount" };
        }

        // --- build form-data for SlipOK ---
        const formData = new FormData();
        formData.append("files", file, (file as any).name ?? "slip.jpg");
        formData.append("log", "false");
        formData.append("amount", String(amount));

        // --- call SlipOK ---
        const endpoint = `https://api.slipok.com/api/line/apikey/${process.env.SLIPOK_BRANCH_ID}`;
        const resp = await fetch(endpoint, {
          method: "POST",
          headers: { "x-authorization": process.env.SLIPOK_API_KEY ?? "" },
          body: formData,
        }).catch(() => null);
    
        if (!resp) {
          set.status = 502;
          return { message: "Cannot reach SlipOK" };
        }

        const raw = await resp.text();
        let slipok: any = null;
        try {
          slipok = JSON.parse(raw);
        } catch {
          // ไม่ใช่ JSON
        }
        // --- handle duplicate slip by SlipOK code ---
        // ตัวอย่าง: { code: 1012, message: "สลิปซ้ำ ...", data: {...} }
        if (slipok?.code === 1012) {
          set.status = 409;
          return { message: slipok?.message || "Duplicate slip" };
        }

        const ok =
          slipok?.data?.success === true ||
          slipok?.data?.status === true ||
          slipok?.status === true;

        if (!ok) {
          // console.debug("[SlipOK fail]", resp.status, raw);
          set.status = 400;
          return { message: "Slip verification failed" };
        }

        const transRef: string | null = slipok?.data?.transRef ?? null;
        const detectedAmount = Number(slipok?.data?.amount ?? 0);

        // --- เทียบยอดแบบ cents เพื่อกัน floating error ---
        const toCents = (n: number) => Math.round(n * 100);
        if (!Number.isFinite(detectedAmount) || toCents(detectedAmount) <= 0) {
          set.status = 400;
          return { message: "Invalid detected amount" };
        }
        if (toCents(detectedAmount) !== toCents(amount)) {
          set.status = 400;
          return { message: "Amount mismatch" };
        }

        // --- ทำธุรกรรมเติมเงิน ---
        try {
          const result = await prisma.$transaction(async (tx) => {
            const topup = await tx.topup.create({
              data: {
                userId,
                amount: detectedAmount,
                method: "QR_CODE",
                status: "COMPLETED",
                referenceCode: transRef ?? undefined,
              },
            });
            const user = await tx.user.update({
              where: { id: userId },
              data: { balance: { increment: detectedAmount } },
            });
            return {
              topupId: topup.id,
              amount: detectedAmount,
              balance: user.balance,
            };
          });

          set.status = 201;
          return { message: "Topup completed via slip image", data: result };
        } catch (e: any) {
          // เผื่อชน unique constraint กรณียิงซ้ำทันที
          if (String(e?.code) === "P2002") {
            set.status = 409;
            return { message: "This slip has already been used" };
          }
          // console.error(e);
          set.status = 500;
          return { message: "Internal error" };
        }
      },
      {
        type: "multipart/form-data",
        body: t.Object({
          amount: t.Numeric({ minimum: 1 }), // รับ "2" ได้
          slip: t.File(),
        }),
        response: {
          201: t.Object({
            message: t.String(),
            data: t.Object({
              topupId: t.String({ format: "uuid" }),
              amount: t.Number(),
              balance: t.Number(),
            }),
          }),
          400: t.Object({ message: t.String() }),
          401: t.Object({ message: t.String() }),
          409: t.Object({ message: t.String() }), // duplicate
          502: t.Object({ message: t.String() }), // SlipOK unreachable
          500: t.Object({ message: t.String() }),
        },
      }
    );
    return app;
  });
