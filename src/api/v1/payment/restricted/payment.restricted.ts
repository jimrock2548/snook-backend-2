import { Elysia } from "elysia";  
export const paymentRestricted = new Elysia().group( 
  "/api/v1/payment/restricted", 
  (app) =>{
    return app; 
  } 
); 
