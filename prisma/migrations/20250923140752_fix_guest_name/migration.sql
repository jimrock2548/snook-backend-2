/*
  Warnings:

  - You are about to drop the column `promotionId` on the `Payment` table. All the data in the column will be lost.
  - A unique constraint covering the columns `[referenceCode]` on the table `Payment` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[referenceCode]` on the table `Topup` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "public"."Payment" DROP CONSTRAINT "Payment_promotionId_fkey";

-- DropForeignKey
ALTER TABLE "public"."QueueSession" DROP CONSTRAINT "QueueSession_userId_fkey";

-- AlterTable
ALTER TABLE "public"."Payment" DROP COLUMN "promotionId";

-- AlterTable
ALTER TABLE "public"."QueueSession" ADD COLUMN     "guestName" TEXT,
ADD COLUMN     "guestPhone" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "public"."Topup" ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_referenceCode_key" ON "public"."Payment"("referenceCode");

-- CreateIndex
CREATE UNIQUE INDEX "Topup_referenceCode_key" ON "public"."Topup"("referenceCode");

-- AddForeignKey
ALTER TABLE "public"."QueueSession" ADD CONSTRAINT "QueueSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
