-- Runs on a restored copy of a backup. Any error makes the backup job fail, which sends an email.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "User") THEN RAISE EXCEPTION 'The backup has no users'; END IF;
    IF NOT EXISTS (SELECT 1 FROM "Workspace") THEN RAISE EXCEPTION 'The backup has no projects'; END IF;
    IF EXISTS (SELECT 1 FROM "AuthSession") THEN RAISE EXCEPTION 'The backup holds login sessions'; END IF;
    IF EXISTS (
        SELECT 1 FROM "User" u JOIN "CreditTransaction" t ON t."userId" = u."id"
        GROUP BY u."id", u."credits", u."purchasedCredits"
        HAVING sum(t."amount") <> u."credits" OR sum(t."purchasedAmount") <> u."purchasedCredits"
    ) THEN RAISE EXCEPTION 'A credit balance does not match its history'; END IF;
END $$;
