import { Elysia } from "elysia";  
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

export const adminAuthorized = new Elysia().group( 
  "/api/v1/admin/authorized", 
  (app) =>{
    

    return app; 
  } 
); 
