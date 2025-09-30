import { Elysia } from "elysia";
import cors from "@elysiajs/cors";

import { authAuthorized } from "./api/v1/auth/authorized/auth.authorized";
import { authGuest } from "./api/v1/auth/guest/auth.guest";
import { tableGuest } from "./api/v1/table/guest/table.guest";
import { adminGuest } from "./api/v1/admin/guest/admin.guest";


const app = new Elysia()
  .use(cors()).listen(3001)  

  .get("/", () => "Hello Elysia")
  
  .use(adminGuest)
  .use(authAuthorized)
  .use(authGuest)
  .use(tableGuest)
  .listen(3000);

console.log(
  `🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`
);