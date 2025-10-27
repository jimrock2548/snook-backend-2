import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt";

const prisma = new PrismaClient();

export const adminAuthorized = new Elysia()
   .use(
    jwt({
      name: "adminJwt",
      secret: process.env.ADMIN_JWT_SECRET || "super-admin-secret",
      exp: "2h",
    })
  )
  .group("/api/v1/admin/authorized", (app) => {
    //GET การจองทั้งหมด
    app.get(
      "/reservations",
      async ({ adminJwt , headers , body , status}) => {
        //auth
        const auth = headers.authorization
        if(!auth) return status(401 , { message : "Unauthorized 1"})
        
        const token = auth.split(" ")[1];
        
        const decoded = await adminJwt.verify(token);

        if(
        !decoded ||
        (decoded as any).tokenType !== "admin" || typeof (decoded as any).adminId !== "string"){
          return status(401 , { message : "Unauthorized 2"})
        }
 
        /// main 
        const reservations = await prisma.reservation.findMany({
          include: {
            table: {
              select: {
                id: true,
                number: true,
                type: true,
                hourlyRate: true,
                status: true,
              },
            },
            user: {
              select: { id: true, name: true, phone: true, email: true },
            },
            payments: {
              select: {
                id: true,
                amount: true,
                method: true,
                status: true,
                paidAt: true,
                referenceCode: true,
              },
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
                  paidAt: r.payments[0].paidAt
                    ? r.payments[0].paidAt.toISOString()
                    : null,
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
                    status: t.Union([
                      t.Literal("ACTIVE"),
                      t.Literal("MAINTENANCE"),
                    ]),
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
      async ({ adminJwt , headers , params ,  body , status }) => {
         //auth
        const auth = headers.authorization
        if(!auth) return status(400 , { message : "Unauthorized 401"})
        
        const token = auth.split(" ")[1];
        
        const decoded = await adminJwt.verify(token);

        if(
        !decoded ||
        (decoded as any).tokenType !== "admin" || typeof (decoded as any).adminId !== "string"){
          return status(400 , { message : "Unauthorized 401"})
        }


        const { id } = params;
        const nextStatus = body.status as
          | "PENDING"
          | "CONFIRMED"
          | "COMPLETED"
          | "CANCELLED";

        // โหลดรายการ (รอบแรก) เอาพอใช้ตรวจ logic
        const r = await prisma.reservation.findUnique({
          where: { id },
          include: {
            payments: { select: { status: true } },
          },
        });
        if (!r) return status(404, { message: "Reservation not found" });

        const cur = r.status as
          | "PENDING"
          | "CONFIRMED"
          | "COMPLETED"
          | "CANCELLED";
        const changing = nextStatus !== cur;

        // ตรวจ transition เฉพาะตอนจะเปลี่ยน
        if (changing) {
          const allowed: Record<typeof cur, Array<typeof nextStatus>> = {
            PENDING: ["CONFIRMED", "CANCELLED"],
            CONFIRMED: ["COMPLETED", "CANCELLED"],
            COMPLETED: [],
            CANCELLED: [],
          };
          if (!allowed[cur]?.includes(nextStatus)) {
            return status(409, {
              message: `Illegal status transition: ${cur} → ${nextStatus}`,
            });
          }

          // ถ้าจะ CONFIRMED → ต้องไม่ชนคิวโต๊ะอื่นที่ PENDING/CONFIRMED
          if (nextStatus === "CONFIRMED") {
            if (!r.tableId || !r.startTime || !r.endTime) {
              return status(400, {
                message: "Reservation missing table/time to confirm",
              });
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
            const hasPaid = r.payments.some((p) => p.status === "PAID");
            if (!hasPaid)
              return status(409, {
                message: "Cannot complete without a PAID payment",
              });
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
              select: {
                id: true,
                amount: true,
                status: true,
                method: true,
                paidAt: true,
                referenceCode: true,
              },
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
            table: full.table
              ? {
                  id: full.table.id,
                  number: full.table.number,
                  type: full.table.type,
                }
              : null,
            lastPayment: full.payments[0]
              ? {
                  id: full.payments[0].id,
                  amount: full.payments[0].amount,
                  status: full.payments[0].status,
                  method: full.payments[0].method,
                  paidAt: full.payments[0].paidAt
                    ? full.payments[0].paidAt.toISOString()
                    : null,
                  referenceCode: full.payments[0].referenceCode ?? null,
                }
              : null,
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

    //////api สร้างการจองให้ guest สำหรับ admin
    app.post(
      "/reservations/guest",
      async ({ headers, adminJwt, body, status }) => {
        // 1) ตรวจสอบสิทธิ์แอดมินแบบสั้น
        const auth = headers.authorization
          if(!auth) return status(401 , { message : "Unauthorized 1"})
          
          const token = auth.split(" ")[1];
          
          const decoded = await adminJwt.verify(token);

          if(
          !decoded ||
          (decoded as any).tokenType !== "admin" || typeof (decoded as any).adminId !== "string"){
            return status(401 , { message : "Unauthorized 2"})
          }

        // 2) รับค่าจาก body
        const {
          tableId,
          startTime,       // ISO string
          duration,        // ชั่วโมง เช่น 0.5, 1, 1.5 ...
          guestName,
          guestPhone,
          createPayment,   // true/false
          method           // "CASH" | "BANK_TRANSFER" | "QR_PAYMENT"
        } = body as {
          tableId: string;
          startTime: string;
          duration: number;
          guestName?: string;
          guestPhone?: string;
          createPayment?: boolean;
          method?: "CASH" | "BANK_TRANSFER" | "QR_PAYMENT";
        };

        // 3) ตรวจโต๊ะ
        const table = await prisma.table.findUnique({
          where: { id: tableId },
          select: { id: true, number: true, type: true, status: true, hourlyRate: true }
        });
        if (!table) return status(404, { message: "Table not found" });
        if (table.status !== "ACTIVE") {
          return status(409, { message: "Table is not ACTIVE" });
        }

        // 4) ตรวจเวลา
        const start = new Date(startTime);
        if (isNaN(start.getTime())) return status(400, { message: "Invalid startTime" });
        if (duration <= 0) return status(400, { message: "Invalid duration" });
        const end = new Date(start.getTime() + duration * 60 * 60 * 1000);

        // 5) กันช่วงเวลาชนกับจองอื่น (สถานะที่ยังมีผล)
        const conflict = await prisma.reservation.findFirst({
          where: {
            tableId: table.id,
            status: { in: ["PENDING", "CONFIRMED"] },
            startTime: { lt: end },
            endTime: { gt: start }
          },
          select: { id: true }
        });
        if (conflict) return status(409, { message: "Time conflict on this table" });

        // 6) คำนวณราคาแบบง่าย
        const totalPrice = (table.hourlyRate ?? 0) * duration;

        // 7) ถ้าจะสร้างบิล ต้องมี method และต้องตั้งค่า GUEST_USER_ID
        const GUEST_USER_ID = process.env.GUEST_USER_ID;
        if (createPayment && !method) {
          return status(400, { message: "Payment method is required when createPayment = true" });
        }
        if (createPayment && !GUEST_USER_ID) {
          return status(500, { message: "Server not configured: GUEST_USER_ID is missing" });
        }

        // 8) ทำงานใน transaction
        const result = await prisma.$transaction(async (tx) => {
          // 8.1) สร้าง Reservation (แอดมินยืนยันให้เลย)
          const reservation = await tx.reservation.create({
            data: {
              tableId: table.id,
              startTime: start,
              endTime: end,
              duration,
              status: "CONFIRMED",
              totalPrice,
              guestName: guestName ?? null,
              guestPhone: guestPhone ?? null
            },
            include: {
              table: { select: { id: true, number: true, type: true } }
            }
          });

          // 8.2) สร้าง Payment (ออปชั่น)
          let payment:
            | {
                id: string;
                status: "PENDING" | "PAID" | "CANCELLED";
                amount: number;
                method: "CASH" | "BANK_TRANSFER" | "QR_PAYMENT" | "WALLET_BALANCE";
              }
            | undefined;

          if (createPayment && method) {
            // ใช้ "บัญชี guest กลาง" ถ้าไม่มี user เจ้าของ
            const ownerUserId = reservation.userId ?? GUEST_USER_ID!;
            // กันเคส ENV ชี้ไป id ที่ไม่มีจริง (ลดโอกาส FK error)
            const exists = await tx.user.findUnique({ where: { id: ownerUserId }, select: { id: true } });
            if (!exists) {
              throw new Error("GUEST_USER_ID is not found in User table");
            }

            // ใช้ **scalar FK** ล้วน (userId, reservationId) เพื่อลดปัญหา nested relation
            const p = await tx.payment.create({
              data: {
                reservationId: reservation.id,
                userId: ownerUserId,
                amount: totalPrice,
                method,
                status: "PENDING"
              }
            });

            payment = {
              id: p.id,
              status: p.status,
              amount: p.amount,
              method: p.method
            };
          }

          return { reservation, payment };
        });

        // 9) ตอบแบบกระชับ (เอาเฉพาะที่จำเป็น)
        // - ถ้าไม่มี payment จะ "ไม่ส่ง key payment" ออกไปเลย
        const base = {
          message: "Guest reservation created",
          reservation: {
            id: result.reservation.id,
            status: "CONFIRMED" as const,
            startTime: result.reservation.startTime.toISOString(),
            endTime: result.reservation.endTime?.toISOString() ?? null,
            table: {
              id: result.reservation.table!.id,
              number: result.reservation.table!.number,
              type: result.reservation.table!.type // "SNOOKER" | "POOL"
            },
            totalPrice: result.reservation.totalPrice ?? 0
          }
        };

        if (result.payment) {
          // แคบ method ตอนตอบ (ตัด WALLET_BALANCE ออก เพราะ guest ไม่ใช้)
          const methodOut = result.payment.method as "CASH" | "BANK_TRANSFER" | "QR_PAYMENT";
          return status(201, {
            ...base,
            payment: {
              id: result.payment.id,
              status: result.payment.status,
              amount: result.payment.amount,
              method: methodOut
            }
          });
        }

        return status(201, base);
      },
      {
        // validate แค่ฝั่ง body แบบพอใช้
        body: t.Object({
          tableId: t.String({ format: "uuid" }),
          startTime: t.String({ format: "date-time" }),
          duration: t.Number({ minimum: 0.5 }),
          guestName: t.Optional(t.String()),
          guestPhone: t.Optional(t.String()),
          createPayment: t.Optional(t.Boolean()),
          method: t.Optional(t.Union([t.Literal("CASH"), t.Literal("BANK_TRANSFER"), t.Literal("QR_PAYMENT")]))
        }),
        // response ไม่ประกาศละเอียด เพื่อลด type noise ให้มือใหม่อ่านง่าย
      }
    );


    return app;
  });
