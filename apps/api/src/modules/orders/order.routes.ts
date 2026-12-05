import type { FastifyInstance } from "fastify"
import { z } from "zod"
import {
  CheckOrderItemInputSchema,
  OrderStatusSchema,
  ScanBarcodeInputSchema,
  ShipOrderInputSchema,
} from "@intercom/shared"
import { prisma } from "../../lib/prisma.js"
import { getAuthorizedStoreIds, requireAuth } from "../../middleware/auth.js"
import {
  DomainError,
  ORDER_INCLUDE,
  checkOrderItemQuantity,
  getAuthorizedOrder,
  lockOrderForPicking,
  reprintOrderLabel,
  scanBarcodeForOrder,
  serializePickerOrder,
  shipAndPrintOrder,
  unlockOrderFromPicking,
} from "./order.service.js"

const ListOrdersQuerySchema = z.object({
  storeId: z.string().optional(),
  status: z.string().optional(),
  search: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
})

export async function registerOrderRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/orders", { preHandler: [requireAuth] }, async (request, reply) => {
    const user = request.authUser!
    const query = ListOrdersQuerySchema.parse(request.query)
    const allowedStoreIds = getAuthorizedStoreIds(user)

    if (query.storeId && allowedStoreIds !== null && !allowedStoreIds.includes(query.storeId)) {
      return reply.status(403).send({ error: "Accès refusé à cette boutique" })
    }

    const statuses = query.status
      ? query.status
          .split(",")
          .map((s) => s.trim().toUpperCase())
          .filter((s) => OrderStatusSchema.safeParse(s).success)
      : ["PENDING", "PICKING", "PACKED"]

    const where: Record<string, unknown> = {}
    if (query.storeId) {
      where.storeId = query.storeId
    } else if (allowedStoreIds !== null) {
      where.storeId = { in: allowedStoreIds }
    }

    if (statuses.length > 0) {
      where.status = { in: statuses }
    }

    if (query.search?.trim()) {
      const q = query.search.trim()
      where.OR = [
        { displayId: { contains: q, mode: "insensitive" } },
        { customerName: { contains: q, mode: "insensitive" } },
        { trackingNumber: { contains: q, mode: "insensitive" } },
        { items: { some: { sku: { contains: q, mode: "insensitive" } } } },
      ]
    }

    const orders = await prisma.order.findMany({
      where,
      include: ORDER_INCLUDE,
      orderBy: [{ medusaCreatedAt: "asc" }],
      take: query.limit,
    })

    return { orders: orders.map(serializePickerOrder) }
  })

  app.get<{ Params: { id: string } }>(
    "/api/orders/:id",
    { preHandler: [requireAuth] },
    async (request) => {
      const order = await getAuthorizedOrder(request.params.id, request.authUser!)
      return { order: serializePickerOrder(order) }
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/orders/:id/lock",
    { preHandler: [requireAuth] },
    async (request) => {
      const order = await lockOrderForPicking(request.params.id, request.authUser!)
      return { order }
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/orders/:id/unlock",
    { preHandler: [requireAuth] },
    async (request) => {
      const order = await unlockOrderFromPicking(request.params.id, request.authUser!)
      return { order }
    }
  )

  app.patch<{ Params: { id: string; itemId: string } }>(
    "/api/orders/:id/items/:itemId/check",
    { preHandler: [requireAuth] },
    async (request) => {
      const body = CheckOrderItemInputSchema.parse(request.body)
      const order = await checkOrderItemQuantity(
        request.params.id,
        request.params.itemId,
        body.checkedQuantity,
        request.authUser!
      )
      return { order }
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/orders/:id/scan",
    { preHandler: [requireAuth] },
    async (request) => {
      const body = ScanBarcodeInputSchema.parse(request.body)
      return scanBarcodeForOrder(request.params.id, body.code, request.authUser!)
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/orders/:id/ship",
    { preHandler: [requireAuth] },
    async (request) => {
      const body = ShipOrderInputSchema.parse(request.body)
      return shipAndPrintOrder(request.params.id, body, request.authUser!)
    }
  )

  app.post<{ Params: { id: string } }>(
    "/api/orders/:id/reprint",
    { preHandler: [requireAuth] },
    async (request) => {
      const body = z.object({ printerId: z.string().min(1) }).parse(request.body)
      const printJob = await reprintOrderLabel(request.params.id, body.printerId, request.authUser!)
      return { printJob }
    }
  )

  app.get<{ Params: { id: string } }>(
    "/api/orders/:id/label.pdf",
    { preHandler: [requireAuth] },
    async (request, reply) => {
      const order = await getAuthorizedOrder(request.params.id, request.authUser!)
      if (!order.labelPdfBase64) {
        throw new DomainError(404, "Aucune étiquette disponible pour cette commande")
      }
      const pdf = Buffer.from(order.labelPdfBase64, "base64")
      reply.header("Content-Type", "application/pdf")
      reply.header(
        "Content-Disposition",
        `inline; filename="colissimo-${order.displayId}.pdf"`
      )
      return reply.send(pdf)
    }
  )
}
