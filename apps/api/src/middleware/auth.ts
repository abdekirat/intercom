import type { FastifyReply, FastifyRequest } from "fastify"
import type { GlobalRole, StoreRole } from "@intercom/shared"
import { hasStoreRole } from "@intercom/shared"
import { verifyAccessToken } from "../lib/jwt.js"
import { prisma } from "../lib/prisma.js"

export interface AuthenticatedUser {
  id: string
  email: string
  name: string
  globalRole: GlobalRole
  defaultPrinterId: string | null
  memberships: Array<{
    storeId: string
    storeName: string
    storeSlug: string
    storeColor: string
    role: StoreRole
  }>
}

declare module "fastify" {
  interface FastifyRequest {
    authUser?: AuthenticatedUser
  }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const authHeader = request.headers.authorization
  const bearerMatch = authHeader ? /^Bearer\s+(.+)$/i.exec(authHeader.trim()) : null
  const token = bearerMatch?.[1] ?? request.cookies?.intercom_token

  if (!token) {
    return reply.status(401).send({ error: "Authentification requise" })
  }

  try {
    const payload = await verifyAccessToken(token)
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: {
        memberships: {
          include: {
            store: { select: { id: true, name: true, slug: true, color: true } },
          },
        },
      },
    })

    if (!user || !user.isActive) {
      return reply.status(401).send({ error: "Compte désactivé ou introuvable" })
    }

    request.authUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      globalRole: user.globalRole,
      defaultPrinterId: user.defaultPrinterId,
      memberships: user.memberships.map((m) => ({
        storeId: m.store.id,
        storeName: m.store.name,
        storeSlug: m.store.slug,
        storeColor: m.store.color,
        role: m.role,
      })),
    }
  } catch {
    return reply.status(401).send({ error: "Session invalide ou expirée" })
  }
}

export function getUserStoreRole(
  user: AuthenticatedUser,
  storeId: string
): StoreRole | null {
  return user.memberships.find((m) => m.storeId === storeId)?.role ?? null
}

export function assertStoreAccess(
  user: AuthenticatedUser,
  storeId: string,
  minRole: StoreRole = "PREPARER"
): boolean {
  const role = getUserStoreRole(user, storeId)
  return hasStoreRole(user.globalRole, role, minRole)
}

export function getAuthorizedStoreIds(user: AuthenticatedUser): string[] | null {
  // null means SUPER_ADMIN (all stores)
  if (user.globalRole === "SUPER_ADMIN") return null
  return user.memberships.map((m) => m.storeId)
}
