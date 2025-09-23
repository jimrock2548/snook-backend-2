import { Elysia } from "elysia";  
export const tableAuthorized = new Elysia().group( 
  "/api/v1/table/authorized", 
  (app) =>{
    return app; 
  } 
); 
