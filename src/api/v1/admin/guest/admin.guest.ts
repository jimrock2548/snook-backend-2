import { Elysia , t} from "elysia";  
import { PrismaClient } from "@prisma/client";
import * as argon2 from "argon2";
import jwt from "@elysiajs/jwt";


const prisma = new PrismaClient();
export const adminGuest = new Elysia()
.use(
    jwt({
      name: "adminJwt",                       // ตั้งชื่อให้ต่างจาก user
      secret: process.env.ADMIN_JWT_SECRET || "super-admin-secret",
      exp: "2h",
    })
  )
.group( 
  "/api/v1/admin/guest", 
  (app) =>{
    app.post(
      "/login",
      async ({ body, adminJwt, status }) => {
        const { username, password } = body;
        const admin = await prisma.admin.findUnique({ where: { username } });
        if (!admin) return status(401, { message: "Invalid credentials" });

        const ok = await argon2.verify(admin.password, password);
        if (!ok) return status(401, { message: "Invalid credentials" });

        const token = await adminJwt.sign({
          tokenType: "admin",
          adminId: admin.id,
          role: admin.role, // "OWNER" | "STAFF"
        });

        return status(200, {
          message: "Admin login success",
          token,
          admin: { id: admin.id, name: admin.name, username: admin.username, role: admin.role },
        });
      },
      {
        body: t.Object({
          username: t.String(),
          password: t.String({ minLength: 4 }),
        }),
      }
    );



    /*app.get(
      "/reservations",
      async () => {
        const reservations = await prisma.reservation.findMany({
          include: {
            user: {
              select: {
                id: true,
                name: true,
              },
            },
            table: {
              select: {
                id: true,
                type: true,
                number: true,
              },
            },
            payments: {
              select: {
                id: true,
                amount: true,
                method: true,
                status: true,
              },
            },
          },
          orderBy: { startTime: "desc" },
        });

        return {
          message: "All reservations",
          data: reservations.map((r) => ({
            reservation_id: r.id,
            userId: r.user?.id ?? null,
            user_name: r.user?.name ?? null,
            guestName: r.guestName,
            status: r.status,
            startTime: r.startTime ? r.startTime.toISOString() : null,
            endTime: r.endTime ? r.endTime.toISOString() : null,
            duration: r.duration,
            totalPrice: r.totalPrice,
            table_type: r.table?.type ?? null,
            table_number: r.table?.number ?? null,
            payment_amount: r.payments[0]?.amount ?? null,
            payment_method: r.payments[0]?.method ?? null,
            payment_status: r.payments[0]?.status ?? null,
          })),
        };
      },
      {
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Array(
              t.Object({
                reservation_id: t.String(),
                userId: t.Nullable(t.String()),
                user_name: t.Nullable(t.String()),
                guestName: t.Nullable(t.String()),
                status: t.String(),
                startTime: t.Nullable(t.String()),
                endTime: t.Nullable(t.String()),
                duration: t.Nullable(t.Number()),
                totalPrice: t.Nullable(t.Number()),
                table_type: t.Nullable(t.String()),
                table_number: t.Nullable(t.Number()),
                payment_amount: t.Nullable(t.Number()),
                payment_method: t.Nullable(t.String()),
                payment_status: t.Nullable(t.String()),
              })
            ),
          }),
        },
      }
    );*/





    return app; 
  } 
); 
