-- CreateTable
CREATE TABLE "SandboxLedger" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SandboxLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SandboxToken" (
    "token" TEXT NOT NULL,
    "cardLast4" TEXT NOT NULL,
    "expiry" TEXT NOT NULL,
    "behaviour" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SandboxToken_pkey" PRIMARY KEY ("token")
);

-- CreateIndex
CREATE UNIQUE INDEX "SandboxLedger_idempotencyKey_key" ON "SandboxLedger"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SandboxLedger_ref_key" ON "SandboxLedger"("ref");
