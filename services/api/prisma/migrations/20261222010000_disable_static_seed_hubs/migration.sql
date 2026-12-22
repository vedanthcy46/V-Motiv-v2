-- Deactivate static demo seed hubs that were not created as active Admin branches.
UPDATE "ServiceHub" sh
SET "isActive" = false
WHERE sh."code" IN ('HUB-CHN-01', 'HUB-BLR-01', 'HUB-HYD-01', 'HUB-COI-01')
  AND NOT EXISTS (
    SELECT 1
    FROM "Branch" b
    WHERE b."id" = sh."branchId"
      AND b."active" = true
      AND b."code" = sh."code"
  );
