-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "User" (
    "uid" TEXT NOT NULL,
    "email" TEXT,
    "displayName" TEXT,
    "photoURL" TEXT,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "preferredUid" TEXT,
    "lastActiveAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("uid")
);

-- CreateTable
CREATE TABLE "LinkedAccount" (
    "id" TEXT NOT NULL,
    "ownerUid" TEXT NOT NULL,
    "linkedUid" TEXT NOT NULL,
    "nickname" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "LinkedAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "User_preferredUid_idx" ON "User"("preferredUid");

-- CreateIndex
CREATE INDEX "LinkedAccount_ownerUid_createdAt_idx" ON "LinkedAccount"("ownerUid", "createdAt");

-- CreateIndex
CREATE INDEX "LinkedAccount_ownerUid_lastUsedAt_idx" ON "LinkedAccount"("ownerUid", "lastUsedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LinkedAccount_ownerUid_linkedUid_key" ON "LinkedAccount"("ownerUid", "linkedUid");

-- AddForeignKey
ALTER TABLE "LinkedAccount" ADD CONSTRAINT "LinkedAccount_ownerUid_fkey" FOREIGN KEY ("ownerUid") REFERENCES "User"("uid") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LinkedAccount" ADD CONSTRAINT "LinkedAccount_linkedUid_fkey" FOREIGN KEY ("linkedUid") REFERENCES "User"("uid") ON DELETE CASCADE ON UPDATE CASCADE;
