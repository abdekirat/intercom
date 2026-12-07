import type { FastifyInstance } from "fastify"
import { z } from "zod"
import { GlobalRoleSchema, type UserSummaryDTO } from "@intercom/shared"
import { config } from "../../config.js"
import { hashPassword, verifyPassword } from "../../lib/crypto.js"
import { signAccessToken } from "../../lib/jwt.js"
import { prisma } from "../../lib/prisma.js"
import { requireAuth } from "../../middleware/auth.js"

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

const PinLoginSchema = z.object({
  userId: z.string().min(1),
  pin: z.string().regex(/^\d{4,6}$/, "Le code PIN doit contenir 4 à 6 chiffres"),
})

const CreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  password: z.string().min(6),
  pin: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
  globalRole: GlobalRoleSchema.default("USER"),
})

function serializeUser(user: {
  id: string
  email: string
  name: string
  globalRole: "SUPER_ADMIN" | "USER"
  defaultPrinterId: string | null
  isActive: boolean
  pinHash: string | null
  memberships: Array<{
    role: "STORE_ADMIN" | "MANAGER" | "PREPARER"
    store: { id: string; name: string; slug: string; color: string }
  }>
}): UserSummaryDTO {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    globalRole: user.globalRole,
    defaultPrinterId: user.defaultPrinterId,
    isActive: user.isActive,
    hasPin: Boolean(user.pinHash),
    memberships: user.memberships.map((m) => ({
      storeId: m.store.id,
      storeName: m.store.name,
      storeSlug: m.store.slug,
      storeColor: m.store.color,
      role: m.role,
    })),
  }
}

export async function registerAuthRoutes(app: FastifyInstance): Promise<void> {
  // Public list of active preparers who have a PIN configured (for shared tablet quick-switch)
  app.get("/api/auth/pin-users", async () => {
    const users = await prisma.user.findMany({
      where: { isActive: true, pinHash: { not: null } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })
    return { users }
  })

  app.post("/api/auth/login", async (request, reply) => {
    const body = LoginSchema.parse(request.body)
    const user = await prisma.user.findUnique({
      where: { email: body.email.toLowerCase().trim() },
      include: {
        memberships: {
          include: { store: { select: { id: true, name: true, slug: true, color: true } } },
        },
      },
    })

    if (!user || !user.isActive || !verifyPassword(body.password, user.passwordHash)) {
      return reply.status(401).send({ error: "Identifiants invalides" })
    }

    const token = await signAccessToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      globalRole: user.globalRole,
    })

    reply.setCookie("intercom_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: config.HUB_PUBLIC_URL.startsWith("https://"),
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    })

    return { token, user: serializeUser(user) }
  })

  app.post("/api/auth/pin-login", async (request, reply) => {
    const body = PinLoginSchema.parse(request.body)
    const user = await prisma.user.findUnique({
      where: { id: body.userId },
      include: {
        memberships: {
          include: { store: { select: { id: true, name: true, slug: true, color: true } } },
        },
      },
    })

    if (!user || !user.isActive || !user.pinHash || !verifyPassword(body.pin, user.pinHash)) {
      return reply.status(401).send({ error: "Code PIN invalide" })
    }

    const token = await signAccessToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      globalRole: user.globalRole,
    })

    reply.setCookie("intercom_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: config.HUB_PUBLIC_URL.startsWith("https://"),
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    })

    return { token, user: serializeUser(user) }
  })

  app.post("/api/auth/logout", async (_request, reply) => {
    reply.clearCookie("intercom_token", { path: "/" })
    return { ok: true }
  })

  app.get("/api/auth/me", { preHandler: [requireAuth] }, async (request, reply) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: request.authUser!.id },
      include: {
        memberships: {
          include: { store: { select: { id: true, name: true, slug: true, color: true } } },
        },
      },
    })

    // Sliding session renewal: issue a fresh 7-day token whenever the client checks /me
    const token = await signAccessToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      globalRole: user.globalRole,
    })
    reply.setCookie("intercom_token", token, {
      httpOnly: true,
      sameSite: "lax",
      secure: config.HUB_PUBLIC_URL.startsWith("https://"),
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    })

    return { token, user: serializeUser(user) }
  })

  app.patch("/api/auth/me/printer", { preHandler: [requireAuth] }, async (request) => {
    const body = z.object({ printerId: z.string().nullable() }).parse(request.body)
    const updated = await prisma.user.update({
      where: { id: request.authUser!.id },
      data: { defaultPrinterId: body.printerId },
      include: {
        memberships: {
          include: { store: { select: { id: true, name: true, slug: true, color: true } } },
        },
      },
    })
    return { user: serializeUser(updated) }
  })

  // Admin: list & create users
  app.get("/api/users", { preHandler: [requireAuth] }, async (request, reply) => {
    const me = request.authUser!
    const isAnyStoreAdmin =
      me.globalRole === "SUPER_ADMIN" || me.memberships.some((m) => m.role === "STORE_ADMIN")
    if (!isAnyStoreAdmin) {
      return reply.status(403).send({ error: "Droits administrateur requis" })
    }

    const users = await prisma.user.findMany({
      include: {
        memberships: {
          include: { store: { select: { id: true, name: true, slug: true, color: true } } },
        },
      },
      orderBy: { name: "asc" },
    })

    return { users: users.map(serializeUser) }
  })

  app.post("/api/users", { preHandler: [requireAuth] }, async (request, reply) => {
    if (request.authUser!.globalRole !== "SUPER_ADMIN") {
      return reply.status(403).send({ error: "Réservé au Super Admin" })
    }

    const body = CreateUserSchema.parse(request.body)
    const created = await prisma.user.create({
      data: {
        email: body.email.toLowerCase().trim(),
        name: body.name.trim(),
        passwordHash: hashPassword(body.password),
        pinHash: body.pin ? hashPassword(body.pin) : null,
        globalRole: body.globalRole,
      },
      include: {
        memberships: {
          include: { store: { select: { id: true, name: true, slug: true, color: true } } },
        },
      },
    })

    return reply.status(201).send({ user: serializeUser(created) })
  })
}
