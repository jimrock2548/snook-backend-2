import { Elysia, t } from "elysia";
import { PrismaClient, TableStatus } from "@prisma/client";


const prisma = new PrismaClient();


function mergeIntervals(intervals: { start: number; end: number }[]) {
  if (!intervals.length) return [];
  const sorted = intervals.sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  let cur = { ...sorted[0] };
  for (let i = 1; i < sorted.length; i++) {
    const it = sorted[i];
    if (it.start <= cur.end) {
      cur.end = Math.max(cur.end, it.end);
    } else {
      merged.push(cur);
      cur = { ...it };
    }
  }
  merged.push(cur);
  return merged;
}

export const reservationGuest = new Elysia().group( 
  "/api/v1/reservation/guest", 
  (app) =>{
     app.get(
      "/availability",
      async ({ query, status }) => {
        const { tableId, date, openHour = 10, closeHour = 24, slotMinutes = 60 } =
          query;

        // 1) ตรวจโต๊ะ
        const table = await prisma.table.findUnique({
          where: { id: tableId },
          select: { id: true, number: true, type: true, hourlyRate: true, status: true },
        });
        if (!table) return status(404, { message: "Table not found" });
        if (table.status === TableStatus.MAINTENANCE)
          return status(409, { message: "Table under maintenance" });

        // 2) คำนวณขอบเขตเวลาของวันนั้น (อ้างอิง timezone ของ server)
        // สมมติ date เป็นรูปแบบ YYYY-MM-DD
        const dayStartLocal = new Date(`${date}T00:00:00`);
        const open = new Date(dayStartLocal);
        open.setHours(openHour, 0, 0, 0);
        const close = new Date(dayStartLocal);
        close.setHours(closeHour, 0, 0, 0);

        if (open >= close) {
          return status(400, { message: "Invalid open/close hours" });
        }

        // 3) ดึง reservation ที่ block ตาราง (PENDING/CONFIRMED) และมี overlap กับช่วงเปิดให้บริการ
        const reservations = await prisma.reservation.findMany({
          where: {
            tableId,
            status: { in: ["PENDING", "CONFIRMED"] },
            // overlap condition: start < close && end > open
            startTime: { lt: close },
            endTime: { gt: open },
          },
          select: {
            id: true,
            userId: true,
            guestName: true,
            status: true,
            startTime: true,
            endTime: true,
            duration: true,
            totalPrice: true,
          },
          orderBy: { startTime: "asc" },
        });

        const busyBlocks = reservations.map((r) => ({
          start: Math.max(new Date(r.startTime!).getTime(), open.getTime()),
          end: Math.min(new Date(r.endTime!).getTime(), close.getTime()),
          raw: r,
        }));

        // 4) รวมช่วง busy ที่ซ้อนกัน
        const mergedBusy = mergeIntervals(busyBlocks.map(b => ({ start: b.start, end: b.end })));

        // 5) หา free blocks จาก open→close หัก mergedBusy
        const freeBlocks: { start: number; end: number }[] = [];
        let cur = open.getTime();

        for (const b of mergedBusy) {
          if (cur < b.start) freeBlocks.push({ start: cur, end: b.start });
          cur = Math.max(cur, b.end);
        }
        if (cur < close.getTime()) freeBlocks.push({ start: cur, end: close.getTime() });

        // 6) แตก free blocks เป็น slots ตามความยาว slotMinutes
        const slotMs = slotMinutes * 60 * 1000;
        const slots: { start: string; end: string }[] = [];
        for (const fb of freeBlocks) {
          let s = fb.start;
          while (s + slotMs <= fb.end) {
            slots.push({
              start: new Date(s).toISOString(),
              end: new Date(s + slotMs).toISOString(),
            });
            s += slotMs;
          }
        }

        return status(200, {
          message: "Availability",
          data: {
            table: {
              id: table.id,
              number: table.number,
              type: table.type,
              hourlyRate: table.hourlyRate,
              status: table.status,
            },
            date,
            openTime: open.toISOString(),
            closeTime: close.toISOString(),
            slotMinutes,
            busy: mergedBusy.map(b => ({
              start: new Date(b.start).toISOString(),
              end: new Date(b.end).toISOString(),
            })),
            // รายละเอียด reservation ที่ block (ให้ UI ใช้ highlight ได้)
            reservations: reservations.map(r => ({
              id: r.id,
              startTime: r.startTime?.toISOString() ?? null,
              endTime: r.endTime?.toISOString() ?? null,
              status: r.status,
              userId: r.userId,
              guestName: r.guestName ?? null,
              duration: r.duration ?? null,
              totalPrice: r.totalPrice ?? null,
            })),
            slots, // ช่องที่ว่างเป็นช่วง ๆ ตาม slotMinutes
          },
        });
      },
      {
        query: t.Object({
          tableId: t.String({ format: "uuid" }),
          date: t.String({ pattern: "^\\d{4}-\\d{2}-\\d{2}$" }), // YYYY-MM-DD
          openHour: t.Optional(t.Number({ minimum: 0, maximum: 24 })),  // default 10
          closeHour: t.Optional(t.Number({ minimum: 0, maximum: 24 })), // default 24
          slotMinutes: t.Optional(t.Number({ minimum: 15, maximum: 240 })), // default 60
        }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              table: t.Object({
                id: t.String({ format: "uuid" }),
                number: t.Number(),
                type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
                hourlyRate: t.Number(),
                status: t.Union([t.Literal("ACTIVE"), t.Literal("MAINTENANCE")]),
              }),
              date: t.String(),
              openTime: t.String({ format: "date-time" }),
              closeTime: t.String({ format: "date-time" }),
              slotMinutes: t.Number(),
              busy: t.Array(
                t.Object({
                  start: t.String({ format: "date-time" }),
                  end: t.String({ format: "date-time" }),
                })
              ),
              reservations: t.Array(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  startTime: t.Nullable(t.String({ format: "date-time" })),
                  endTime: t.Nullable(t.String({ format: "date-time" })),
                  status: t.Union([
                    t.Literal("PENDING"),
                    t.Literal("CONFIRMED"),
                    t.Literal("COMPLETED"),
                    t.Literal("CANCELLED"),
                  ]),
                  userId: t.Nullable(t.String({ format: "uuid" })),
                  guestName: t.Nullable(t.String()),
                  duration: t.Nullable(t.Number()),
                  totalPrice: t.Nullable(t.Number()),
                })
              ),
              slots: t.Array(
                t.Object({
                  start: t.String({ format: "date-time" }),
                  end: t.String({ format: "date-time" }),
                })
              ),
            }),
          }),
          400: t.Object({ message: t.String() }),
          404: t.Object({ message: t.String() }),
          409: t.Object({ message: t.String() }),
        },
      }
    );
    
    return app; 
  } 
); 
