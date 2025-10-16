import { Elysia , t} from "elysia";  
import { PrismaClient } from "@prisma/client";
import { adminGuard } from "../admin.guard";

const prisma = new PrismaClient();

export const adminAuthorized = new Elysia()
  .use(adminGuard)
.group( 
  "/api/v1/admin/authorized", 
  (app) =>{
     app.get(
      "/reservations",
      async () => {
        const reservations = await prisma.reservation.findMany({
          include: {
            table: {
              select: { id: true, number: true, type: true, hourlyRate: true, status: true },
            },
            user: { select: { id: true, name: true, phone: true, email: true } },
            payments: {
              select: { id: true, amount: true, method: true, status: true, paidAt: true, referenceCode: true },
              orderBy: { createdAt: "desc" },
              take: 1, // last payment
            },
          },
          orderBy: { startTime: "desc" },
        });

        return {
          message: "All reservations (admin)",
          data: reservations.map((r) => ({
            id: r.id,
            status: r.status,
            startTime: r.startTime?.toISOString() ?? null,
            endTime: r.endTime?.toISOString() ?? null,
            duration: r.duration ?? null,
            totalPrice: r.totalPrice ?? null,
            table: r.table
              ? {
                  id: r.table.id,
                  number: r.table.number,
                  type: r.table.type,
                  hourlyRate: r.table.hourlyRate,
                  status: r.table.status,
                }
              : null,
            user: r.user
              ? {
                  id: r.user.id,
                  name: r.user.name,
                  phone: r.user.phone ?? null,
                  email: r.user.email ?? null,
                }
              : r.guestName
              ? {
                  id: null,
                  name: r.guestName,
                  phone: r.guestPhone ?? null,
                  email: null,
                }
              : null,
            lastPayment: r.payments[0]
              ? {
                  id: r.payments[0].id,
                  amount: r.payments[0].amount,
                  method: r.payments[0].method,
                  status: r.payments[0].status,
                  paidAt: r.payments[0].paidAt ? r.payments[0].paidAt.toISOString() : null,
                  referenceCode: r.payments[0].referenceCode ?? null,
                }
              : null,
          })),
        };
      },
      {
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Array(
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
                    hourlyRate: t.Number(),
                    status: t.Union([t.Literal("ACTIVE"), t.Literal("MAINTENANCE")]),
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
                lastPayment: t.Nullable(
                  t.Object({
                    id: t.String({ format: "uuid" }),
                    amount: t.Number(),
                    method: t.Union([
                      t.Literal("CASH"),
                      t.Literal("WALLET_BALANCE"),
                      t.Literal("BANK_TRANSFER"),
                      t.Literal("QR_PAYMENT"),
                    ]),
                    status: t.Union([
                      t.Literal("PENDING"),
                      t.Literal("PAID"),
                      t.Literal("CANCELLED"),
                    ]),
                    paidAt: t.Nullable(t.String({ format: "date-time" })),
                    referenceCode: t.Nullable(t.String()),
                  })
                ),
              })
            ),
          }),
          401: t.Object({ message: t.String() }),
          403: t.Object({ message: t.String() }),
        },
      }
    );
    //PATCH สถานะของการจอง PENDING เป็น CONFIRMED ไรงี้
     app.patch(
      "/reservations/:id/status",
      async ({ params, body, status }) => {
        const { id } = params;
        const nextStatus = body.status as "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELLED";

        // โหลดรายการ (รอบแรก) เอาพอใช้ตรวจ logic
        const r = await prisma.reservation.findUnique({
          where: { id },
          include: {
            payments: { select: { status: true } },
          },
        });
        if (!r) return status(404, { message: "Reservation not found" });

        const cur = r.status as "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELLED";
        const changing = nextStatus !== cur;

        // ตรวจ transition เฉพาะตอนจะเปลี่ยน
        if (changing) {
          const allowed: Record<typeof cur, Array<typeof nextStatus>> = {
            PENDING:   ["CONFIRMED", "CANCELLED"],
            CONFIRMED: ["COMPLETED", "CANCELLED"],
            COMPLETED: [],
            CANCELLED: [],
          };
          if (!allowed[cur]?.includes(nextStatus)) {
            return status(409, { message: `Illegal status transition: ${cur} → ${nextStatus}` });
          }

          // ถ้าจะ CONFIRMED → ต้องไม่ชนคิวโต๊ะอื่นที่ PENDING/CONFIRMED
          if (nextStatus === "CONFIRMED") {
            if (!r.tableId || !r.startTime || !r.endTime) {
              return status(400, { message: "Reservation missing table/time to confirm" });
            }
            const conflict = await prisma.reservation.findFirst({
              where: {
                id: { not: r.id },
                tableId: r.tableId,
                status: { in: ["PENDING", "CONFIRMED"] },
                startTime: { lt: r.endTime },
                endTime: { gt: r.startTime },
              },
              select: { id: true },
            });
            if (conflict) {
              return status(409, { message: "Time conflict on this table" });
            }
          }

          // ถ้าจะ COMPLETED → ต้องมี payment = PAID อย่างน้อย 1
          if (nextStatus === "COMPLETED") {
            const hasPaid = r.payments.some(p => p.status === "PAID");
            if (!hasPaid) return status(409, { message: "Cannot complete without a PAID payment" });
          }

          // ผ่านหมด → อัปเดตสถานะ (ถ้าไม่เปลี่ยนจะข้ามบล็อคนี้)
          await prisma.reservation.update({
            where: { id: r.id },
            data: { status: nextStatus },
          });
        }

        // ดึงข้อมูล "ครั้งเดียวท้ายสุด" เพื่อส่งกลับ (shape เดียวเสมอ)
        const full = await prisma.reservation.findUnique({
          where: { id },
          include: {
            table: { select: { id: true, number: true, type: true } },
            payments: {
              select: { id: true, amount: true, status: true, method: true, paidAt: true, referenceCode: true },
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        });
        if (!full) return status(404, { message: "Reservation not found" });

        return status(200, {
          message: changing ? "Reservation status updated" : "No change",
          data: {
            id: full.id,
            status: full.status,
            startTime: full.startTime ? full.startTime.toISOString() : null,
            endTime: full.endTime ? full.endTime.toISOString() : null,
            duration: full.duration ?? null,
            totalPrice: full.totalPrice ?? null,
            table: full.table ? {
              id: full.table.id,
              number: full.table.number,
              type: full.table.type,
            } : null,
            lastPayment: full.payments[0] ? {
              id: full.payments[0].id,
              amount: full.payments[0].amount,
              status: full.payments[0].status,
              method: full.payments[0].method,
              paidAt: full.payments[0].paidAt ? full.payments[0].paidAt.toISOString() : null,
              referenceCode: full.payments[0].referenceCode ?? null,
            } : null,
          },
        });
      },
      {
        params: t.Object({ id: t.String({ format: "uuid" }) }),
        body: t.Object({
          status: t.Union([
            t.Literal("PENDING"),
            t.Literal("CONFIRMED"),
            t.Literal("COMPLETED"),
            t.Literal("CANCELLED"),
          ]),
        }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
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
              lastPayment: t.Nullable(
                t.Object({
                  id: t.String({ format: "uuid" }),
                  amount: t.Number(),
                  status: t.Union([
                    t.Literal("PENDING"),
                    t.Literal("PAID"),
                    t.Literal("CANCELLED"),
                  ]),
                  method: t.Union([
                    t.Literal("CASH"),
                    t.Literal("WALLET_BALANCE"),
                    t.Literal("BANK_TRANSFER"),
                    t.Literal("QR_PAYMENT"),
                  ]),
                  paidAt: t.Nullable(t.String({ format: "date-time" })),
                  referenceCode: t.Nullable(t.String()),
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
