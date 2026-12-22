-- Ensure RBAC permissions for Festival Campaigns & Social/YouTube exist and are granted on existing databases
-- even if the earlier 20261221000000_festival_experience_and_youtube migration was already applied.
INSERT INTO "Permission" ("id", "key", "description")
VALUES
    (gen_random_uuid(), 'festival.manage', 'Create, configure, preview and submit festival celebration campaigns in the Operations portal.'),
    (gen_random_uuid(), 'festival.publish', 'Approve, reject, publish, pause, resume, cancel and prioritize festival celebration campaigns in Admin.'),
    (gen_random_uuid(), 'brand_social.manage', 'Configure official V MOTIV social channels and YouTube onboarding settings in Admin.')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r CROSS JOIN "Permission" p
WHERE p."key" = 'festival.manage' AND r."key"::text IN ('SUPER_ADMIN', 'ADMIN', 'OPERATIONS_MANAGER')
ON CONFLICT DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id" FROM "Role" r CROSS JOIN "Permission" p
WHERE p."key" IN ('festival.publish', 'brand_social.manage') AND r."key"::text IN ('SUPER_ADMIN', 'ADMIN')
ON CONFLICT DO NOTHING;
