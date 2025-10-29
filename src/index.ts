import { Elysia } from "elysia";
import { swagger } from '@elysiajs/swagger'
import cors from "@elysiajs/cors";

import { authAuthorized } from "./api/v1/auth/authorized/auth.authorized";
import { authGuest } from "./api/v1/auth/guest/auth.guest";
import { tableGuest } from "./api/v1/table/guest/table.guest";
import { adminGuest } from "./api/v1/admin/guest/admin.guest";
import { adminAuthorized } from "./api/v1/admin/authorized/admin.authorized";
import { reservationAuthorized } from "./api/v1/reservation/authorized/reservation.authorized";
import { reservationGuest } from "./api/v1/reservation/guest/reservation.guest";
import { paymentAuthorized } from "./api/v1/payment/authorized/payment.authorized";
import { adminPaymentAuthorized } from "./api/v1/adminPayment/authorized/adminPayment.authorized";
import { topupAuthorized } from "./api/v1/topup/authorized/topup.authorized";
import { adminPromotionAuthorized } from "./api/v1/adminPromotion/authorized/adminPromotion.authorized";
import { promotionGuest } from "./api/v1/promotion/guest/promotion.guest";
import { promotionAuthorized } from "./api/v1/promotion/authorized/promotion.authorized";
import { adminTableAuthorized } from "./api/v1/adminTable/authorized/adminTable.authorized";

const app = new Elysia()
  .use(cors()).listen(3001)  
  .use(swagger({
    documentation: {
      security: [{ bearerAuth: [] }],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: "http",
            scheme: "bearer",
            bearerFormat: "JWT",
          },
        },
      },
    },
  }))
  .get("/", () => "Hello Elysia")
  .use(adminPaymentAuthorized)
  .use(adminGuest)
  .use(adminAuthorized)
  .use(authAuthorized)
  .use(authGuest)
  .use(tableGuest)
  .use(reservationAuthorized)
  .use(reservationGuest)
  .use(paymentAuthorized)
  .use(topupAuthorized)
  .use(adminPromotionAuthorized)
  .use(promotionGuest)
  .use(promotionAuthorized)
  .use(adminTableAuthorized)

console.log(
  `🦊 Elysia is running at ${app.server?.hostname}:${app.server?.port}`
);