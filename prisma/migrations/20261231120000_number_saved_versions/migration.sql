-- The V1, V2, V3 shown in the chat: the number of the reply that a saved version belongs to.
-- Empty for older saves that no reply stands for any more.
ALTER TABLE "WorkspaceSnapshot" ADD COLUMN "number" INTEGER;

-- Every reply is one finished build, so counting the replies before a save gives its number. A build's save was
-- written together with its reply, sometimes a moment earlier. When a version was saved more than once, because
-- its code was edited by hand or restored, the newest save is how its owner left it.
WITH counted AS (
    SELECT s."id", s."workspaceId", s."createdAt", s."version",
        (
            SELECT count(*)
            FROM "WorkspaceMessage" AS m
            WHERE m."workspaceId" = s."workspaceId"
              AND m."role" = 'assistant'
              AND m."createdAt" <= s."createdAt"
                  + CASE WHEN s."source" IN ('generate', 'improve') THEN interval '5 seconds' ELSE interval '0' END
        )::integer AS "number"
    FROM "WorkspaceSnapshot" AS s
),
ranked AS (
    SELECT "id", "number",
        row_number() OVER (PARTITION BY "workspaceId", "number" ORDER BY "createdAt" DESC, "version" DESC) AS place
    FROM counted
    WHERE "number" > 0
)
UPDATE "WorkspaceSnapshot" AS s
SET "number" = ranked."number"
FROM ranked
WHERE ranked."id" = s."id" AND ranked.place = 1;

CREATE UNIQUE INDEX "WorkspaceSnapshot_workspaceId_number_key" ON "WorkspaceSnapshot"("workspaceId", "number");
