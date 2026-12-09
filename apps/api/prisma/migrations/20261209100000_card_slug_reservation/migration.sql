-- AlterTable
ALTER TABLE "RegistrationDraft" ADD COLUMN     "cardSlug" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationDraft_cardSlug_key" ON "RegistrationDraft"("cardSlug");

