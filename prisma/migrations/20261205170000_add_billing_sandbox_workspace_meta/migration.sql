-- AlterTable
ALTER TABLE "User" ADD COLUMN "lastCreditGrantKey" TEXT;

-- AlterTable
ALTER TABLE "Workspace"
ADD COLUMN "firstPrompt" TEXT,
ADD COLUMN "messageCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "sandboxId" TEXT,
ADD COLUMN "activeRequestId" TEXT;

-- Backfill firstPrompt and messageCount from existing messages JSON
UPDATE "Workspace"
SET
  "messageCount" = CASE
    WHEN jsonb_typeof("messages") = 'array' THEN jsonb_array_length("messages")
    ELSE 0
  END,
  "firstPrompt" = (
    SELECT LEFT(elem->>'content', 120)
    FROM jsonb_array_elements(
      CASE
        WHEN jsonb_typeof("messages") = 'array' THEN "messages"
        ELSE '[]'::jsonb
      END
    ) AS elem
    WHERE elem->>'role' = 'user' AND elem->>'content' IS NOT NULL
    LIMIT 1
  );

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);
