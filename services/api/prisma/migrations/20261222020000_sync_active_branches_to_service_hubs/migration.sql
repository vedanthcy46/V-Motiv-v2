-- Ensure every Admin-managed Branch has a synchronized ServiceHub record.
UPDATE "ServiceHub" sh
SET
  "name" = b."name",
  "city" = b."city",
  "address" = COALESCE(NULLIF(BTRIM(b."address"), ''), b."city" || ' Hub Facility'),
  "isActive" = b."active",
  "supportsService" = b."supportsService",
  "supportsRentals" = b."supportsRentals",
  "updatedAt" = NOW()
FROM "Branch" b
WHERE sh."branchId" = b."id";

INSERT INTO "ServiceHub" (
  "id", "branchId", "code", "name", "city", "address",
  "isActive", "supportsService", "supportsRentals",
  "createdAt", "updatedAt"
)
SELECT
  gen_random_uuid(),
  b."id",
  b."code",
  b."name",
  b."city",
  COALESCE(NULLIF(BTRIM(b."address"), ''), b."city" || ' Hub Facility'),
  b."active",
  b."supportsService",
  b."supportsRentals",
  NOW(),
  NOW()
FROM "Branch" b
WHERE NOT EXISTS (
  SELECT 1 FROM "ServiceHub" sh WHERE sh."branchId" = b."id"
)
ON CONFLICT ("code") DO UPDATE
SET
  "branchId" = EXCLUDED."branchId",
  "name" = EXCLUDED."name",
  "city" = EXCLUDED."city",
  "address" = EXCLUDED."address",
  "isActive" = EXCLUDED."isActive",
  "supportsService" = EXCLUDED."supportsService",
  "supportsRentals" = EXCLUDED."supportsRentals",
  "updatedAt" = NOW();
