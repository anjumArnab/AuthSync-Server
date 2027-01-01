-- CreateTable
CREATE TABLE "User" (
    "uid" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT,
    "displayName" TEXT,
    "photoURL" TEXT,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "preferredUid" TEXT,
    "lastActiveAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "LinkedAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerUid" TEXT NOT NULL,
    "linkedUid" TEXT NOT NULL,
    "nickname" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" DATETIME,
    CONSTRAINT "LinkedAccount_ownerUid_fkey" FOREIGN KEY ("ownerUid") REFERENCES "User" ("uid") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LinkedAccount_linkedUid_fkey" FOREIGN KEY ("linkedUid") REFERENCES "User" ("uid") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "User_preferredUid_idx" ON "User"("preferredUid");

-- CreateIndex
CREATE INDEX "LinkedAccount_ownerUid_createdAt_idx" ON "LinkedAccount"("ownerUid", "createdAt");

-- CreateIndex
CREATE INDEX "LinkedAccount_ownerUid_lastUsedAt_idx" ON "LinkedAccount"("ownerUid", "lastUsedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LinkedAccount_ownerUid_linkedUid_key" ON "LinkedAccount"("ownerUid", "linkedUid");
