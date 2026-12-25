-- CreateTable
CREATE TABLE "ReviewLink" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "businessId" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "sender" TEXT NOT NULL DEFAULT '',
    "message" TEXT NOT NULL DEFAULT '',
    "hash" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL DEFAULT 'user',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "seenAt" DATETIME,
    CONSTRAINT "ReviewLink_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReviewItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "linkId" TEXT NOT NULL,
    "approvalId" TEXT NOT NULL,
    "answer" TEXT NOT NULL DEFAULT '',
    "comment" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'link',
    "answeredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewItem_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "ReviewLink" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "ReviewLink_hash_key" ON "ReviewLink"("hash");

-- CreateIndex
CREATE INDEX "ReviewLink_businessId_createdAt_idx" ON "ReviewLink"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "ReviewItem_approvalId_idx" ON "ReviewItem"("approvalId");

-- CreateIndex
CREATE UNIQUE INDEX "ReviewItem_linkId_approvalId_key" ON "ReviewItem"("linkId", "approvalId");

