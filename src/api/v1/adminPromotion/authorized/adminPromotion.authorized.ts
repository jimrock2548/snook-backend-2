import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt";

const prisma = new PrismaClient();
export const adminPromotionAuthorized = new Elysia()
  .use(
    jwt({
      name: "adminJwt",
      secret: process.env.ADMIN_JWT_SECRET || "super-admin-secret",
      exp: "2h",
    })
  )
  .group("/api/v1/adminPromotion/authorized", (app) => {
    //POST create or edit Promotion
    app.post(
      "/create",
      async ({ adminJwt, headers, body, status }) => {
        const token = headers.authorization?.split(" ")[1];
        if (!token) return status(401, { message: "Unauthorized" });

        const decoded = await adminJwt.verify(token).catch(() => null);
        if (!decoded || (decoded as any).tokenType !== "admin")
          return status(403, { message: "Forbidden" });

        let { id, name, description, condition, reward, onlyWallet } = body;
        if (typeof description === "undefined") description = "";

        if (id) {
          const exists = await prisma.promotion.findUnique({ where: { id } });
          if (!exists) return status(404, { message: "Promotion not found" });

          const promotion = await prisma.promotion.update({
            where: { id },
            data: { name, description, condition, reward, onlyWallet },
          });

          return status(200, {
            message: "Promotion updated",
            data: {
              id: promotion.id,
              name: promotion.name,
              condition: promotion.condition,
              reward: promotion.reward,
              onlyWallet: promotion.onlyWallet,
            },
          });
        } else {
          const promotion = await prisma.promotion.create({
            data: {
              name,
              description,
              condition,
              reward,
              onlyWallet: onlyWallet ?? false,
            },
          });

          return status(201, {
            message: "Promotion created",
            data: {
              id: promotion.id,
              name: promotion.name,
              condition: promotion.condition,
              reward: promotion.reward,
              onlyWallet: promotion.onlyWallet,
            },
          });
        }
      },
      {
        body: t.Object({
          id: t.Optional(t.String({})),
          name: t.String(),
          description: t.Optional(t.String()),
          condition: t.String(),
          reward: t.String(),
          onlyWallet: t.Optional(t.Boolean()),
        }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              name: t.String(),
              condition: t.String(),
              reward: t.String(),
              onlyWallet: t.Boolean(),
            }),
          }),
          201: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              name: t.String(),
              condition: t.String(),
              reward: t.String(),
              onlyWallet: t.Boolean(),
            }),
          }),
          401: t.Object({ message: t.String() }),
          403: t.Object({ message: t.String() }),
          404: t.Object({ message: t.String() }),
        },
      }
    );
    //GET ALL promotion ACTIVE/INACTIVE
    app.get(
      "/",
      async ({ headers, adminJwt, set }) => {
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

        const promotions = await prisma.promotion.findMany({
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            name: true,
            description: true,
            condition: true,
            reward: true,
            onlyWallet: true,
          },
        });

        return {
          message: "ALL promotions",
          data: promotions,
        };
      },
      {
        response: t.Object({
          message: t.String(),
          data: t.Array(
            t.Object({
              id: t.String({ format: "uuid" }),
              name: t.String(),
              description: t.String(),
              condition: t.String(),
              reward: t.String(),
              onlyWallet: t.Boolean(),
            })
          ),
        }),
      }
    );
    
    return app;
  });
