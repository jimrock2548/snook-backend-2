import { Elysia } from "elysia";  
export const tableRestricted = new Elysia().group( 
  "/api/v1/table/restricted", 
  (app) =>{
    return app; 
  } 
); 
