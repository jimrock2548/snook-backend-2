/*
  Warnings:

  - The values [AVAILABLE,IN_USE] on the enum `TableStatus` will be removed. If these variants are still used in the database, this will fail.
  - You are about to drop the column `queueSessionId` on the `Payment` table. All the data in the column will be lost.
  - You are about to drop the `QueueSession` table. If the table is not empty, all the data it contains will be lost.
  - Added the required column `reservationId` to the `Payment` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "public"."ReservationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED');

-- AlterEnum
BEGIN;
CREATE TYPE "public"."TableStatus_new" AS ENUM ('ACTIVE', 'MAINTENANCE');
ALTER TABLE "public"."Table" ALTER COLUMN "status" TYPE "public"."TableStatus_new" USING ("status"::text::"public"."TableStatus_new");
ALTER TYPE "public"."TableStatus" RENAME TO "TableStatus_old";
ALTER TYPE "public"."TableStatus_new" RENAME TO "TableStatus";
DROP TYPE "public"."TableStatus_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "public"."Payment" DROP CONSTRAINT "Payment_queueSessionId_fkey";

-- DropForeignKey
ALTER TABLE "public"."QueueSession" DROP CONSTRAINT "QueueSession_tableId_fkey";

-- DropForeignKey
ALTER TABLE "public"."QueueSession" DROP CONSTRAINT "QueueSession_userId_fkey";

-- AlterTable
ALTER TABLE "public"."Payment" DROP COLUMN "queueSessionId",
ADD COLUMN     "reservationId" TEXT NOT NULL;

-- DropTable
DROP TABLE "public"."QueueSession";

-- DropEnum
DROP TYPE "public"."QueueStatus";

-- CreateTable
CREATE TABLE "public"."Reservation" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "tableId" TEXT NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "duration" DOUBLE PRECISION NOT NULL,
    "status" "public"."ReservationStatus" NOT NULL,
    "totalPrice" DOUBLE PRECISION NOT NULL,
    "guestName" TEXT,
    "guestPhone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "public"."Reservation" ADD CONSTRAINT "Reservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Reservation" ADD CONSTRAINT "Reservation_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "public"."Table"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Payment" ADD CONSTRAINT "Payment_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "public"."Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
