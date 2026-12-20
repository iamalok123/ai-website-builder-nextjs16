-- AlterTable
ALTER TABLE "WorkspaceMessage" ADD COLUMN IF NOT EXISTS "agentProcess" JSONB;
