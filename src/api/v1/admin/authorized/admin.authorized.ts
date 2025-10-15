import { Elysia , t} from "elysia";  
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt"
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

    return app; 
  } 
); 
