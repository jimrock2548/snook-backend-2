import { Elysia } from "elysia";  
export const paymentGuest = new Elysia().group( 
  "/api/v1/payment/guest", 
  (app) =>{
    return app; 
  } 
); 
