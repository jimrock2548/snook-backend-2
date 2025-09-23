import { Elysia } from "elysia";  
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export const tableGuest = new Elysia().group(
  "/api/v1/table/guest",
  (app) => {
    app.get("/tables", async () => {
      const tables = await prisma.table.findMany({
        select: {
          id: true,
          number: true,
          type: true,
          status: true,
          hourlyRate: true,
          queueSessions: {
            where: {
              status: { in: ["WAITING", "PLAYING"] }, // ดึงเฉพาะคิวที่ยัง active
            },
            orderBy: { startTime: "desc" }, // คิวล่าสุดก่อน
            take: 1, // เอามาแค่คิวปัจจุบัน
            select: {
              id: true,
              user: {
                select: {
                  id: true,
                  name: true,
                },
              },
              guestName: true,
              status: true,
              startTime: true,
              endTime: true,
            },
          },
        },
      });

      return {
        message: "Tables with current queue",
        data: tables,
      };
    });

    return app;
  }
);
