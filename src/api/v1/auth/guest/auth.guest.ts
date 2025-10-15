import { Elysia, t } from "elysia";
import { PrismaClient } from "@prisma/client";
import jwt from "@elysiajs/jwt";
import * as argon2 from "argon2";

const prisma = new PrismaClient();

export const authGuest = new Elysia()
  .use(
    jwt({
      name: "jwt",
      secret: process.env.JWT_SECRET || "super-secrets",
      exp: "1h",
    })
  )
  .group("/api/v1/auth/guest", (app) => {
    app.post(
      "/register",
      async ({ body }) => {
        const { name, phone, email, password, confirmPassword } = body; 
        if (password !== confirmPassword) {
          return { message: "รหัสผ่านไม่ตรงกัน" };
        }

        const existUser = await prisma.user.findFirst({ where: { email } });
        if (existUser) {
          return { message: "มีอีเมล์นี้อยู่เเล้ว" };
        }

        const hashedPassword = await argon2.hash(password);
        const newUser = await prisma.user.create({
          data: {
            name,
            phone,
            email,
            password: hashedPassword,
          },
        });
        return {
          message: "สมัครสมาชิกสำเร็จ",
        };
      },
      {
        body: t.Object({
          name: t.String({ minLength: 1 }),
          phone: t.String({ pattern: "^[0-9]{9,10}$" }),
          email: t.String({ pattern: "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$" }),
          password: t.String({ minLength: 4 }),
          confirmPassword: t.String({ minLength: 4 }),
        }),
        response: {
          201: t.Object({
            message: t.String(),
          }),
          409: t.Object({ message: t.String() }),
        },
      }
    );

    app.post(
      "/login",
      async ({ body, jwt }) => {
        const { email, password , username} = body;
        const user = await prisma.user.findFirst({ where: { email } });
        const admin = await prisma.admin.findFirst({ where: { username }});
        if (!user || !user.password) {
          return { message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" };
        }

        const isVlaid = await argon2.verify(user.password, password);

        if (!isVlaid) {
          return { message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" };
        }

        const token = await jwt.sign({
          id: user.id,
          email: user.email,
        });
        return {
          message: "เข้าสู่ระบบสำเร็จ",
          data: {
            token,
          },
        };
      },
      {
        body: t.Object({
          email: t.String({ pattern: "^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$" }),
          password: t.String({ minLength: 4 }),
        }),
        response: {
          201: t.Object({
            message: t.String(),
          }),
          409: t.Object({ message: t.String() }),
        },
      }
    );
    return app;
  });
