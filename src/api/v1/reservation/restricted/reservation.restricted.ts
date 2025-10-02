import { Elysia } from "elysia";  
export const reservationRestricted = new Elysia().group( 
  "/api/v1/reservation/restricted", 
  (app) =>{
    return app; 
  } 
); 
