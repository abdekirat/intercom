import { z } from "zod"

export const GlobalRoleSchema = z.enum(["SUPER_ADMIN", "USER"])
export type GlobalRole = z.infer<typeof GlobalRoleSchema>

export const StoreRoleSchema = z.enum(["STORE_ADMIN", "MANAGER", "PREPARER"])
export type StoreRole = z.infer<typeof StoreRoleSchema>

const STORE_ROLE_RANK: Record<StoreRole, number> = {
  PREPARER: 1,
  MANAGER: 2,
  STORE_ADMIN: 3,
}

export function hasStoreRole(
  globalRole: GlobalRole,
  storeRole: StoreRole | null | undefined,
  requiredRole: StoreRole
): boolean {
  if (globalRole === "SUPER_ADMIN") return true
  if (!storeRole) return false
  return STORE_ROLE_RANK[storeRole] >= STORE_ROLE_RANK[requiredRole]
}

export function canPickAndPrint(
  globalRole: GlobalRole,
  storeRole: StoreRole | null | undefined
): boolean {
  return hasStoreRole(globalRole, storeRole, "PREPARER")
}

export function canForceUnlock(
  globalRole: GlobalRole,
  storeRole: StoreRole | null | undefined
): boolean {
  return hasStoreRole(globalRole, storeRole, "MANAGER")
}

export function canManageStore(
  globalRole: GlobalRole,
  storeRole: StoreRole | null | undefined
): boolean {
  return hasStoreRole(globalRole, storeRole, "STORE_ADMIN")
}

export function canManagePrinters(
  globalRole: GlobalRole,
  memberships: Array<{ role: StoreRole }>
): boolean {
  if (globalRole === "SUPER_ADMIN") return true
  return memberships.some((m) => STORE_ROLE_RANK[m.role] >= STORE_ROLE_RANK.MANAGER)
}
