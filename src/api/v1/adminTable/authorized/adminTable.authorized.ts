import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt";

const prisma = new PrismaClient();
export const adminTableAuthorized = new Elysia()
  .use(
    jwt({
      name: "adminJwt",
      secret: process.env.ADMIN_JWT_SECRET || "super-admin-secret",
      exp: "2h",
    })
  )
  .group("/api/v1/adminTable/authorized", (app) => {
    app.post(
      "/",
      async ({ adminJwt, headers, body, set }) => {
        // --- auth ---
        const auth = headers.authorization;
        if (!auth) {
          set.status = 401;
          return { message: "Unauthorized" };
        }
        const token = auth.split(" ")[1];

        const decoded = await adminJwt.verify(token).catch(() => null);
        if (!decoded || (decoded as any).tokenType !== "admin") {
          set.status = 403;
          return { message: "Forbidden" };
        }

        // body ถูก type ตาม schema ข้างล่างแล้ว ไม่ต้อง cast เอง
        const { number, type, hourlyRate, status: tableStatus } = body;

        // --- business rule: กันเลขโต๊ะซ้ำ ---
        const dup = await prisma.table.findFirst({ where: { number } });
        if (dup) {
          set.status = 409; // Conflict
          return { message: "Table number already exists" };
        }

        const row = await prisma.table.create({
          data: {
            number,
            type, // Prisma enum ok
            hourlyRate,
            status: tableStatus ?? "ACTIVE",
          },
          select: {
            id: true,
            number: true,
            type: true,
            hourlyRate: true,
            status: true,
          },
        });

        // ถ้า TS งอแงเรื่องชนิด enum vs literal ให้ cast ตอนส่งออก
        const payload = {
          id: row.id,
          number: row.number,
          type: row.type as "SNOOKER" | "POOL",
          hourlyRate: row.hourlyRate,
          status: row.status as "ACTIVE" | "MAINTENANCE",
        };

        set.status = 201;
        return { message: "Table created", data: payload };
      },
      {
        body: t.Object({
          number: t.Number({ minimum: 1 }),
          type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
          hourlyRate: t.Number({ minimum: 0 }),
          status: t.Optional(
            t.Union([t.Literal("ACTIVE"), t.Literal("MAINTENANCE")])
          ),
        }),
        response: {
          201: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              number: t.Number(),
              type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
              hourlyRate: t.Number(),
              status: t.Union([t.Literal("ACTIVE"), t.Literal("MAINTENANCE")]),
            }),
          }),
          401: t.Object({ message: t.String() }),
          403: t.Object({ message: t.String() }),
          409: t.Object({ message: t.String() }),
        },
      }
    );

    app.patch(
      "/:id",
      async ({ adminJwt, headers, params, body, set }) => {
        // --- auth ---
        const auth = headers.authorization;
        if (!auth) {
          set.status = 401;
          return { message: "Unauthorized" };
        }
        const token = auth.split(" ")[1];

        const decoded = await adminJwt.verify(token).catch(() => null);
        if (!decoded || (decoded as any).tokenType !== "admin") {
          set.status = 403;
          return { message: "Forbidden" };
        }

        const { id } = params as { id: string };

        const payload = body as Partial<{
          number: number;
          type: "SNOOKER" | "POOL";
          hourlyRate: number;
          status: "ACTIVE" | "MAINTENANCE";
        }>;

        // --- validate: ต้องมีอย่างน้อย 1 ฟิลด์ให้แก้ ---
        if (
          payload.number === undefined &&
          payload.type === undefined &&
          payload.hourlyRate === undefined &&
          payload.status === undefined
        ) {
          set.status = 400;
          return { message: "At least one field must be provided to update" };
        }

        const exists = await prisma.table.findUnique({ where: { id } });
        if (!exists) {
          set.status = 404;
          return { message: "Table not found" };
        }

        // --- กันเลขโต๊ะซ้ำถ้ามีการเปลี่ยน number ---
        if (payload.number !== undefined && payload.number !== exists.number) {
          const dup = await prisma.table.findFirst({
            where: { number: payload.number },
          });
          if (dup) {
            set.status = 409; // Conflict
            return { message: "Table number already exists" };
          }
        }

        const row = await prisma.table.update({
          where: { id },
          data: {
            number: payload.number ?? undefined,
            type: payload.type ?? undefined, // Prisma enum ok
            hourlyRate: payload.hourlyRate ?? undefined,
            status: payload.status ?? undefined, // Prisma enum ok
          },
          select: {
            id: true,
            number: true,
            type: true,
            hourlyRate: true,
            status: true,
          },
        });

        // --- cast ถ้า TS ขัดเรื่อง Prisma enum vs literal union ---
        const out = {
          id: row.id,
          number: row.number,
          type: row.type as "SNOOKER" | "POOL",
          hourlyRate: row.hourlyRate,
          status: row.status as "ACTIVE" | "MAINTENANCE",
        };

        set.status = 200;
        return { message: "Table updated", data: out };
      },
      {
        params: t.Object({ id: t.String({ format: "uuid" }) }),
        body: t.Object({
          number: t.Optional(t.Number({ minimum: 1 })),
          type: t.Optional(t.Union([t.Literal("SNOOKER"), t.Literal("POOL")])),
          hourlyRate: t.Optional(t.Number({ minimum: 0 })),
          status: t.Optional(
            t.Union([t.Literal("ACTIVE"), t.Literal("MAINTENANCE")])
          ),
        }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              number: t.Number(),
              type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
              hourlyRate: t.Number(),
              status: t.Union([t.Literal("ACTIVE"), t.Literal("MAINTENANCE")]),
            }),
          }),
          400: t.Object({ message: t.String() }),
          401: t.Object({ message: t.String() }),
          403: t.Object({ message: t.String() }),
          404: t.Object({ message: t.String() }),
          409: t.Object({ message: t.String() }),
        },
      }
    );

    app.delete(
      "/:id",
      async ({ adminJwt, headers, params, set }) => {
        // --- auth ---
        const auth = headers.authorization;
        if (!auth) {
          set.status = 401;
          return { message: "Unauthorized" };
        }
        const token = auth.split(" ")[1];

        const decoded = await adminJwt.verify(token).catch(() => null);
        if (!decoded || (decoded as any).tokenType !== "admin") {
          set.status = 403;
          return { message: "Forbidden" };
        }

        const { id } = params as { id: string };

        const table = await prisma.table.findUnique({ where: { id } });
        if (!table) {
          set.status = 404;
          return { message: "Table not found" };
        }

        // --- archive แทนการลบจริง ---
        const updated = await prisma.table.update({
          where: { id },
          data: { status: "MAINTENANCE" },
          select: { id: true, number: true, type: true, status: true },
        });

        const out = {
          id: updated.id,
          number: updated.number,
          type: updated.type as "SNOOKER" | "POOL",
          status: updated.status as "ACTIVE" | "MAINTENANCE",
        };

        set.status = 200;
        return {
          message: "Table archived (set to MAINTENANCE)",
          data: out,
        };
      },
      {
        params: t.Object({ id: t.String({ format: "uuid" }) }),
        response: {
          200: t.Object({
            message: t.String(),
            data: t.Object({
              id: t.String({ format: "uuid" }),
              number: t.Number(),
              type: t.Union([t.Literal("SNOOKER"), t.Literal("POOL")]),
              status: t.Union([t.Literal("ACTIVE"), t.Literal("MAINTENANCE")]),
            }),
          }),
          401: t.Object({ message: t.String() }),
          403: t.Object({ message: t.String() }),
          404: t.Object({ message: t.String() }),
        },
      }
    );
    return app;
  });
