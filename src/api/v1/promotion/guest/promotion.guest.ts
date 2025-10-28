import { Elysia,t } from "elysia";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
export const promotionGuest = new Elysia().group( 
  "/api/v1/promotion/guest", 
  (app) =>{
    //GET All promotion ที่ Active 
    app.get(
    "/",
    async () => {
      // ดึงเฉพาะโปรที่เปิดใช้งาน (isActive = true)
      const promotions = await prisma.promotion.findMany({
        where: { isActive: true },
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
        message: "Active promotions",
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
  } 
); 
