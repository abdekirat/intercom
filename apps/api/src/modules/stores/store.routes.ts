import type { FastifyInstance } from "fastify"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import {
  CreateStoreSchema,
  SenderAddressSchema,
  StoreRoleSchema,
  UpdateStoreSchema,
  type StoreSummaryDTO,
} from "@intercom/shared"
import { config } from "../../config.js"
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  verifyWebhookSignature,
} from "../../lib/crypto.js"
import { prisma } from "../../lib/prisma.js"
import {
  assertStoreAccess,
  getAuthorizedStoreIds,
  getUserStoreRole,
  requireAuth,
  type AuthenticatedUser,
} from "../../middleware/auth.js"
import {
  MedusaV2Client,
  deserializeMedusaCredential,
  serializeMedusaCredential,
} from "../medusa/medusa-v2.client.js"
import type { RawMedusaOrder } from "../medusa/medusa-v2.mapper.js"
import {
  DomainError,
  syncStoreOrders,
  upsertOrderFromMedusa,
} from "../orders/order.service.js"

const WebhookBodySchema = z.object({
  event: z.string().default("order.placed"),
  order: z.record(z.unknown()).optional(),
  data: z.object({ id: z.string() }).optional(),
})

function serializeStore(
  store: {
    id: string
    name: string
    slug: string
    color: string
    medusaUrl: string
    allowInsecureTls: boolean
    isActive: boolean
    shippingProvider: "COLISSIMO_DIRECT" | "MOCK"
    colissimoProductCode: string
    senderAddressJson: unknown
    alertEmail: string | null
    syncIntervalSec: number
    lastSyncedAt: Date | null
    medusaApiKeyEncrypted: string
    webhookSecretEncrypted: string
    colissimoContractNumberEncrypted: string | null
    colissimoPasswordEncrypted: string | null
    _count?: { orders: number }
  },
  user: AuthenticatedUser
): StoreSummaryDTO {
  const myRole =
    user.globalRole === "SUPER_ADMIN"
      ? "STORE_ADMIN"
      : getUserStoreRole(user, store.id)

  let medusaAuthType: "API_KEY" | "EMAIL_PASSWORD" = "API_KEY"
  let medusaAdminEmail: string | null = null
  try {
    const cred = deserializeMedusaCredential(
      decryptSecret(store.medusaApiKeyEncrypted, config.ENCRYPTION_KEY)
    )
    medusaAuthType = cred.type
    if (cred.type === "EMAIL_PASSWORD") {
      medusaAdminEmail = cred.email
    }
  } catch {
    // Ignore decryption error in summary
  }

  return {
    id: store.id,
    name: store.name,
    slug: store.slug,
    color: store.color,
    medusaUrl: store.medusaUrl,
    medusaAuthType,
    medusaAdminEmail,
    allowInsecureTls: store.allowInsecureTls,
    isActive: store.isActive,
    shippingProvider: store.shippingProvider,
    colissimoProductCode: store.colissimoProductCode,
    senderAddress: SenderAddressSchema.parse(store.senderAddressJson),
    alertEmail: store.alertEmail,
    syncIntervalSec: store.syncIntervalSec,
    lastSyncedAt: store.lastSyncedAt?.toISOString() ?? null,
    myRole,
    pendingCount: store._count?.orders ?? 0,
    hasMedusaApiKey: Boolean(store.medusaApiKeyEncrypted),
    hasWebhookSecret: Boolean(store.webhookSecretEncrypted),
    hasColissimoCredentials: Boolean(
      store.colissimoContractNumberEncrypted && store.colissimoPasswordEncrypted
    ),
  }
}

export async function registerStoreRoutes(app: FastifyInstance): Promise<void> {
  // List stores visible to the current user (Project switcher)
  app.get("/api/stores", { preHandler: [requireAuth] }, async (request) => {
    const user = request.authUser!
    const allowedIds = getAuthorizedStoreIds(user)

    const stores = await prisma.store.findMany({
      where: allowedIds === null ? {} : { id: { in: allowedIds } },
      include: {
        _count: {
          select: {
            orders: { where: { status: { in: ["PENDING", "PICKING", "PACKED"] } } },
          },
        },
      },
      orderBy: { name: "asc" },
    })

    return { stores: stores.map((s) => serializeStore(s, user)) }
  })

  // Test a draft Medusa v2 connection before creating a store
  app.post("/api/stores/test-draft", { preHandler: [requireAuth] }, async (request, reply) => {
    if (request.authUser!.globalRole !== "SUPER_ADMIN") {
      return reply.status(403).send({ error: "Réservé au Super Admin" })
    }
    const body = z
      .object({
        medusaUrl: z.string().url(),
        medusaAuthType: z.enum(["API_KEY", "EMAIL_PASSWORD"]).default("API_KEY"),
        medusaApiKey: z.string().optional(),
        medusaAdminEmail: z.string().email().optional(),
        medusaAdminPassword: z.string().optional(),
        allowInsecureTls: z.boolean().optional().default(false),
      })
      .parse(request.body)

    const credential =
      body.medusaAuthType === "EMAIL_PASSWORD"
        ? (() => {
            if (!body.medusaAdminEmail || !body.medusaAdminPassword) {
              throw new DomainError(400, "Email et mot de passe Admin Medusa requis")
            }
            return {
              type: "EMAIL_PASSWORD" as const,
              email: body.medusaAdminEmail,
              password: body.medusaAdminPassword,
            }
          })()
        : (() => {
            if (!body.medusaApiKey || body.medusaApiKey.trim().length < 4) {
              throw new DomainError(400, "Secret API Key Medusa (sk_...) requise")
            }
            return {
              type: "API_KEY" as const,
              apiKey: body.medusaApiKey.trim(),
            }
          })()

    const client = new MedusaV2Client({
      baseUrl: body.medusaUrl,
      credential,
      allowInsecureTls: body.allowInsecureTls,
    })
    try {
      return await client.testConnection()
    } catch (err) {
      throw new DomainError(502, (err as Error).message)
    }
  })

  // Create a new Medusa v2 store/project (SUPER_ADMIN only)
  app.post("/api/stores", { preHandler: [requireAuth] }, async (request, reply) => {
    const user = request.authUser!
    if (user.globalRole !== "SUPER_ADMIN") {
      return reply.status(403).send({ error: "Réservé au Super Admin" })
    }

    const body = CreateStoreSchema.extend({
      autoSync: z.boolean().optional().default(true),
    }).parse(request.body)
    const webhookSecret = body.webhookSecret ?? generateOpaqueToken("whsec")

    const rawCredential =
      body.medusaAuthType === "EMAIL_PASSWORD"
        ? (() => {
            if (!body.medusaAdminEmail || !body.medusaAdminPassword) {
              throw new DomainError(400, "Email et mot de passe Admin Medusa requis")
            }
            return serializeMedusaCredential({
              type: "EMAIL_PASSWORD",
              email: body.medusaAdminEmail,
              password: body.medusaAdminPassword,
            })
          })()
        : (() => {
            if (!body.medusaApiKey || body.medusaApiKey.trim().length < 4) {
              throw new DomainError(400, "Secret API Key Medusa (sk_...) requise")
            }
            return serializeMedusaCredential({
              type: "API_KEY",
              apiKey: body.medusaApiKey.trim(),
            })
          })()

    const created = await prisma.store.create({
      data: {
        name: body.name,
        slug: body.slug,
        color: body.color,
        medusaUrl: body.medusaUrl.replace(/\/+$/, ""),
        allowInsecureTls: body.allowInsecureTls,
        medusaApiKeyEncrypted: encryptSecret(rawCredential, config.ENCRYPTION_KEY),
        webhookSecretEncrypted: encryptSecret(webhookSecret, config.ENCRYPTION_KEY),
        shippingProvider: body.shippingProvider,
        colissimoContractNumberEncrypted: body.colissimoContractNumber
          ? encryptSecret(body.colissimoContractNumber.trim(), config.ENCRYPTION_KEY)
          : null,
        colissimoPasswordEncrypted: body.colissimoPassword
          ? encryptSecret(body.colissimoPassword, config.ENCRYPTION_KEY)
          : null,
        colissimoProductCode: body.colissimoProductCode,
        senderAddressJson: body.senderAddress as unknown as Prisma.InputJsonValue,
        alertEmail: body.alertEmail?.trim() || null,
        syncIntervalSec: body.syncIntervalSec,
      },
      include: {
        _count: {
          select: { orders: { where: { status: { in: ["PENDING", "PICKING", "PACKED"] } } } },
        },
      },
    })

    let initialSync: { synced: number; created: number } | undefined
    let initialSyncError: string | undefined
    if (body.autoSync && !created.medusaUrl.includes("demo.medusa.local")) {
      try {
        initialSync = await syncStoreOrders(created.id)
      } catch (err) {
        initialSyncError = (err as Error).message
      }
    }

    return reply.status(201).send({
      store: serializeStore(created, user),
      webhookUrl: `${config.HUB_PUBLIC_URL.replace(/\/+$/, "")}/api/webhooks/medusa/${created.id}`,
      webhookSecret,
      initialSync,
      initialSyncError,
    })
  })

  // Delete a store/project (SUPER_ADMIN only — useful to clean up demo stores)
  app.delete<{ Params: { id: string } }>(
    "/api/stores/:id",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (request.authUser!.globalRole !== "SUPER_ADMIN") {
        return reply.status(403).send({ error: "Réservé au Super Admin" })
      }
      await prisma.store.delete({ where: { id: request.params.id } })
      return { ok: true }
    }
  )

  // Retrieve Webhook URL & secret for Medusa v2 subscriber configuration
  app.get<{ Params: { id: string } }>(
    "/api/stores/:id/webhook-info",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (!assertStoreAccess(request.authUser!, request.params.id, "STORE_ADMIN")) {
        return reply.status(403).send({ error: "Droits Admin boutique requis" })
      }
      const store = await prisma.store.findUniqueOrThrow({ where: { id: request.params.id } })
      const webhookSecret = decryptSecret(store.webhookSecretEncrypted, config.ENCRYPTION_KEY)
      const webhookUrl = `${config.HUB_PUBLIC_URL.replace(/\/+$/, "")}/api/webhooks/medusa/${store.id}`
      return { webhookUrl, webhookSecret }
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/stores/:id/rotate-webhook-secret",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (!assertStoreAccess(request.authUser!, request.params.id, "STORE_ADMIN")) {
        return reply.status(403).send({ error: "Droits Admin boutique requis" })
      }
      const webhookSecret = generateOpaqueToken("whsec")
      await prisma.store.update({
        where: { id: request.params.id },
        data: { webhookSecretEncrypted: encryptSecret(webhookSecret, config.ENCRYPTION_KEY) },
      })
      const webhookUrl = `${config.HUB_PUBLIC_URL.replace(/\/+$/, "")}/api/webhooks/medusa/${request.params.id}`
      return { webhookUrl, webhookSecret }
    }
  )

  // Update store configuration (STORE_ADMIN or SUPER_ADMIN)
  app.patch<{ Params: { id: string } }>(
    "/api/stores/:id",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const user = request.authUser!
      if (!assertStoreAccess(user, request.params.id, "STORE_ADMIN")) {
        return reply.status(403).send({ error: "Droits Admin boutique requis" })
      }

      const body = UpdateStoreSchema.parse(request.body)
      const data: Prisma.StoreUpdateInput = {}

      if (body.name !== undefined) data.name = body.name
      if (body.slug !== undefined) data.slug = body.slug
      if (body.color !== undefined) data.color = body.color
      if (body.medusaUrl !== undefined) data.medusaUrl = body.medusaUrl.replace(/\/+$/, "")
      if (body.allowInsecureTls !== undefined) data.allowInsecureTls = body.allowInsecureTls
      if (body.isActive !== undefined) data.isActive = body.isActive
      if (body.syncIntervalSec !== undefined) data.syncIntervalSec = body.syncIntervalSec
      if (body.shippingProvider !== undefined) data.shippingProvider = body.shippingProvider
      if (body.colissimoProductCode !== undefined) data.colissimoProductCode = body.colissimoProductCode
      if (body.senderAddress !== undefined) {
        data.senderAddressJson = body.senderAddress as unknown as Prisma.InputJsonValue
      }
      if (body.alertEmail !== undefined) {
        data.alertEmail = body.alertEmail.trim() || null
      }
      if (body.medusaAuthType === "EMAIL_PASSWORD") {
        if (body.medusaAdminEmail && body.medusaAdminPassword) {
          data.medusaApiKeyEncrypted = encryptSecret(
            serializeMedusaCredential({
              type: "EMAIL_PASSWORD",
              email: body.medusaAdminEmail,
              password: body.medusaAdminPassword,
            }),
            config.ENCRYPTION_KEY
          )
        }
      } else if (body.medusaApiKey) {
        data.medusaApiKeyEncrypted = encryptSecret(
          serializeMedusaCredential({ type: "API_KEY", apiKey: body.medusaApiKey }),
          config.ENCRYPTION_KEY
        )
      }
      if (body.webhookSecret) {
        data.webhookSecretEncrypted = encryptSecret(body.webhookSecret, config.ENCRYPTION_KEY)
      }
      if (body.colissimoContractNumber) {
        data.colissimoContractNumberEncrypted = encryptSecret(
          body.colissimoContractNumber,
          config.ENCRYPTION_KEY
        )
      }
      if (body.colissimoPassword) {
        data.colissimoPasswordEncrypted = encryptSecret(
          body.colissimoPassword,
          config.ENCRYPTION_KEY
        )
      }

      const updated = await prisma.store.update({
        where: { id: request.params.id },
        data,
        include: {
          _count: {
            select: { orders: { where: { status: { in: ["PENDING", "PICKING", "PACKED"] } } } },
          },
        },
      })

      return { store: serializeStore(updated, user) }
    }
  )

  // Test Medusa v2 API connection
  app.post<{ Params: { id: string } }>(
    "/api/stores/:id/test-connection",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (!assertStoreAccess(request.authUser!, request.params.id, "STORE_ADMIN")) {
        return reply.status(403).send({ error: "Droits Admin boutique requis" })
      }
      const store = await prisma.store.findUniqueOrThrow({ where: { id: request.params.id } })
      const apiKey = decryptSecret(store.medusaApiKeyEncrypted, config.ENCRYPTION_KEY)
      const client = new MedusaV2Client({
        baseUrl: store.medusaUrl,
        apiKey,
        allowInsecureTls: store.allowInsecureTls,
      })
      try {
        return await client.testConnection()
      } catch (err) {
        throw new DomainError(502, (err as Error).message)
      }
    }
  )

  // Trigger immediate order sync from Medusa v2
  app.post<{ Params: { id: string } }>(
    "/api/stores/:id/sync",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (!assertStoreAccess(request.authUser!, request.params.id, "MANAGER")) {
        return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
      }
      try {
        return await syncStoreOrders(request.params.id)
      } catch (err) {
        if (err instanceof DomainError) throw err
        throw new DomainError(502, (err as Error).message)
      }
    }
  )

  // Search Medusa v2 products/variants (strictly price-free) for Primera LX610e labels
  app.get<{ Params: { id: string } }>(
    "/api/stores/:id/medusa-products",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (!assertStoreAccess(request.authUser!, request.params.id, "PREPARER")) {
        return reply.status(403).send({ error: "Accès refusé à cette boutique" })
      }
      const query = z.object({ q: z.string().optional() }).parse(request.query)
      const store = await prisma.store.findUniqueOrThrow({ where: { id: request.params.id } })
      const apiKey = decryptSecret(store.medusaApiKeyEncrypted, config.ENCRYPTION_KEY)
      const client = new MedusaV2Client({
        baseUrl: store.medusaUrl,
        apiKey,
        allowInsecureTls: store.allowInsecureTls,
      })
      try {
        const products = await client.listProducts(query.q, 40)
        return { products }
      } catch (err) {
        throw new DomainError(502, (err as Error).message)
      }
    }
  )

  // Store RBAC memberships
  app.get<{ Params: { id: string } }>(
    "/api/stores/:id/members",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (!assertStoreAccess(request.authUser!, request.params.id, "MANAGER")) {
        return reply.status(403).send({ error: "Droits Responsable ou Admin requis" })
      }
      const members = await prisma.storeMembership.findMany({
        where: { storeId: request.params.id },
        include: { user: { select: { id: true, name: true, email: true, globalRole: true } } },
        orderBy: { user: { name: "asc" } },
      })
      return {
        members: members.map((m) => ({
          id: m.id,
          userId: m.userId,
          name: m.user.name,
          email: m.user.email,
          role: m.role,
        })),
      }
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/stores/:id/members",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (!assertStoreAccess(request.authUser!, request.params.id, "STORE_ADMIN")) {
        return reply.status(403).send({ error: "Droits Admin boutique requis" })
      }
      const body = z
        .object({
          userId: z.string().min(1),
          role: StoreRoleSchema,
        })
        .parse(request.body)

      const membership = await prisma.storeMembership.upsert({
        where: {
          userId_storeId: {
            userId: body.userId,
            storeId: request.params.id,
          },
        },
        update: { role: body.role },
        create: {
          userId: body.userId,
          storeId: request.params.id,
          role: body.role,
        },
        include: { user: { select: { id: true, name: true, email: true } } },
      })

      return reply.status(201).send({
        member: {
          id: membership.id,
          userId: membership.userId,
          name: membership.user.name,
          email: membership.user.email,
          role: membership.role,
        },
      })
    }
  )

  app.delete<{ Params: { id: string; userId: string } }>(
    "/api/stores/:id/members/:userId",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      if (!assertStoreAccess(request.authUser!, request.params.id, "STORE_ADMIN")) {
        return reply.status(403).send({ error: "Droits Admin boutique requis" })
      }
      await prisma.storeMembership.deleteMany({
        where: {
          storeId: request.params.id,
          userId: request.params.userId,
        },
      })
      return { ok: true }
    }
  )

  // Real-time Webhook Receiver for Medusa v2 subscribers
  app.post<{ Params: { storeId: string } }>(
    "/api/webhooks/medusa/:storeId",
    async (request, reply) => {
      const store = await prisma.store.findUnique({ where: { id: request.params.storeId } })
      if (!store || !store.isActive) {
        return reply.status(404).send({ error: "Store not found or inactive" })
      }

      const secret = decryptSecret(store.webhookSecretEncrypted, config.ENCRYPTION_KEY)
      const signature = request.headers["x-intercom-signature"] as string | undefined
      const rawBody =
        (request as unknown as { rawBody?: string }).rawBody ?? JSON.stringify(request.body ?? {})

      if (!verifyWebhookSignature(rawBody, secret, signature)) {
        return reply.status(401).send({ error: "Invalid HMAC webhook signature" })
      }

      const parsed = WebhookBodySchema.parse(request.body)

      let rawOrder: RawMedusaOrder | null = null
      if (parsed.order && typeof parsed.order.id === "string") {
        rawOrder = parsed.order as unknown as RawMedusaOrder
      } else if (parsed.data?.id) {
        const apiKey = decryptSecret(store.medusaApiKeyEncrypted, config.ENCRYPTION_KEY)
        const client = new MedusaV2Client({ baseUrl: store.medusaUrl, apiKey })
        rawOrder = await client.getOrder(parsed.data.id)
      }

      if (!rawOrder) {
        return reply.status(400).send({ error: "Missing order payload or data.id" })
      }

      if (parsed.event === "order.canceled") {
        rawOrder = { ...rawOrder, status: "canceled" }
      }

      const result = await upsertOrderFromMedusa(store.id, rawOrder)
      return {
        received: true,
        created: result.created,
        orderId: result.order.id,
        displayId: result.order.displayId,
      }
    }
  )
}
