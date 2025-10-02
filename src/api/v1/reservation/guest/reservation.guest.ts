import { Elysia } from "elysia";  
export const reservationGuest = new Elysia().group( 
  "/api/v1/reservation/guest", 
  (app) =>{
    return app; 
  } 
); 
