import { Elysia } from "elysia";  
export const authRestricted = new Elysia().group( 
  "/api/v1/auth/restricted", 
  (app) => {
    return app; 
  } 
); 
