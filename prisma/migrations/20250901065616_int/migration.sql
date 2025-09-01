/*
  Warnings:

  - You are about to drop the column `email` on the `telegramUser` table. All the data in the column will be lost.

*/
-- DropIndex
DROP INDEX "public"."telegramUser_email_key";

-- AlterTable
ALTER TABLE "public"."telegramUser" DROP COLUMN "email";
