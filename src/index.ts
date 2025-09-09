import { Elysia } from "elysia";

import { authAuthorized } from "./api/v1/auth/authorized/auth.authorized";
import { authGuest } from "./api/v1/auth/guest/auth.guest";

const app = new Elysia()

  .get("/", () => "Hello Elysia")
  .use(authAuthorized)
  .use(authGuest)
  .listen(3000);

console.log(
  `🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`
);