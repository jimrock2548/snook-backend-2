import { Elysia } from "elysia";  
export const adminRestricted = new Elysia().group( 
  "/api/v1/admin/restricted", 
  (app) =>{
    return app; 
  } 
); 
