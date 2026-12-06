-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "WorkspaceMessage" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "displayContent" TEXT,
    "imageUrl" TEXT,
    "attachedFiles" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceSnapshot" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'generate',
    "summary" TEXT NOT NULL DEFAULT '',
    "title" TEXT,
    "fileDataGzip" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkspaceMessage_workspaceId_seq_idx" ON "WorkspaceMessage"("workspaceId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceMessage_workspaceId_seq_key" ON "WorkspaceMessage"("workspaceId", "seq");

-- CreateIndex
CREATE INDEX "WorkspaceSnapshot_workspaceId_createdAt_idx" ON "WorkspaceSnapshot"("workspaceId", "createdAt");

-- AddForeignKey
ALTER TABLE "WorkspaceMessage" ADD CONSTRAINT "WorkspaceMessage_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceSnapshot" ADD CONSTRAINT "WorkspaceSnapshot_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Idempotent backfill of existing Workspace.messages JSONB into normalized WorkspaceMessage rows
INSERT INTO "WorkspaceMessage" (
    "id",
    "workspaceId",
    "seq",
    "role",
    "content",
    "displayContent",
    "imageUrl",
    "attachedFiles",
    "createdAt"
)
SELECT
    w."id" || '_m_' || (elem_ord.ord - 1)::text,
    w."id",
    (elem_ord.ord - 1)::integer,
    COALESCE(NULLIF(elem_ord.elem->>'role', ''), 'user'),
    COALESCE(elem_ord.elem->>'content', ''),
    NULLIF(elem_ord.elem->>'displayContent', ''),
    NULLIF(elem_ord.elem->>'imageUrl', ''),
    CASE
        WHEN elem_ord.elem ? 'attachedFiles' AND jsonb_typeof(elem_ord.elem->'attachedFiles') = 'array'
            THEN elem_ord.elem->'attachedFiles'
        ELSE NULL
    END,
    w."createdAt"
FROM "Workspace" AS w
CROSS JOIN LATERAL jsonb_array_elements(
    CASE
        WHEN jsonb_typeof(w."messages") = 'array' THEN w."messages"
        ELSE '[]'::jsonb
    END
) WITH ORDINALITY AS elem_ord(elem, ord)
WHERE elem_ord.elem->>'content' IS NOT NULL
ON CONFLICT ("workspaceId", "seq") DO NOTHING;
