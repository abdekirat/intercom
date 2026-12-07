import type { Prisma } from "@prisma/client"
import {
  PickerOrderSchema,
  SenderAddressSchema,
  ShippingAddressSchema,
  canForceUnlock,
  isOrderFullyChecked,
  type PickerOrderDTO,
  type PrintJobSummaryDTO,
} from "@intercom/shared"
import { config } from "../../config.js"
import { decryptSecret } from "../../lib/crypto.js"
import { prisma } from "../../lib/prisma.js"
import { assertStoreAccess, getUserStoreRole, type AuthenticatedUser } from "../../middleware/auth.js"
import { realtimeHub } from "../../ws/realtime.js"
import { MedusaV2Client } from "../medusa/medusa-v2.client.js"
import { mapMedusaOrderToNormalized, type RawMedusaOrder } from "../medusa/medusa-v2.mapper.js"
import { dispatchPrintJob } from "../printing/print.service.js"
import { getShippingProvider } from "../shipping/index.js"

export class DomainError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message)
    this.name = "DomainError"
  }
}

export const ORDER_INCLUDE = {
  store: {
    select: { id: true, name: true, color: true },
  },
  lockedBy: {
    select: { id: true, name: true },
  },
  items: {
    orderBy: { id: "asc" as const },
  },
} satisfies Prisma.OrderInclude

export type OrderWithRelations = Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>

function isLockActive(lockedAt: Date | null): boolean {
  if (!lockedAt) return false
  const ttlMs = config.ORDER_LOCK_TTL_MINUTES * 60 * 1000
  return Date.now() - lockedAt.getTime() < ttlMs
}

/**
 * Strictly serializes a database order into a price-free PickerOrderDTO.
 * Parsed through PickerOrderSchema (.strict()) to guarantee zero price leakage.
 */
export function serializePickerOrder(order: OrderWithRelations): PickerOrderDTO {
  const shippingAddress = ShippingAddressSchema.parse(order.shippingAddressJson ?? {})
  const activeLock =
    order.lockedBy && order.lockedAt && isLockActive(order.lockedAt)
      ? {
          userId: order.lockedBy.id,
          userName: order.lockedBy.name,
          lockedAt: order.lockedAt.toISOString(),
        }
      : null

  const isUrgent =
    order.status !== "SHIPPED" &&
    order.status !== "CANCELED" &&
    Date.now() - order.medusaCreatedAt.getTime() >= config.URGENT_ORDER_HOURS * 60 * 60 * 1000

  return PickerOrderSchema.parse({
    id: order.id,
    storeId: order.storeId,
    storeName: order.store.name,
    storeColor: order.store.color,
    medusaOrderId: order.medusaOrderId,
    displayId: order.displayId,
    status: order.status,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    shippingAddress,
    shippingMethod: order.shippingMethod,
    deliveryNotes: order.deliveryNotes,
    estimatedWeightGrams: order.estimatedWeightGrams,
    finalWeightGrams: order.finalWeightGrams,
    lockedBy: activeLock,
    trackingNumber: order.trackingNumber,
    trackingUrl: order.trackingUrl,
    hasLabelPdf: Boolean(order.labelPdfBase64),
    shippedAt: order.shippedAt?.toISOString() ?? null,
    isUrgent,
    urgentAlertSentAt: order.urgentAlertSentAt?.toISOString() ?? null,
    medusaCreatedAt: order.medusaCreatedAt.toISOString(),
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
    items: order.items.map((item) => ({
      id: item.id,
      medusaLineItemId: item.medusaLineItemId,
      title: item.title,
      variantTitle: item.variantTitle,
      sku: item.sku,
      barcode: item.barcode,
      thumbnail: item.thumbnail,
      quantity: item.quantity,
      checkedQuantity: item.checkedQuantity,
      weightGrams: item.weightGrams,
    })),
  })
}

export async function upsertOrderFromMedusa(
  storeId: string,
  rawOrder: RawMedusaOrder
): Promise<{ order: PickerOrderDTO; created: boolean }> {
  const normalized = mapMedusaOrderToNormalized(rawOrder)

  const existing = await prisma.order.findUnique({
    where: {
      storeId_medusaOrderId: {
        storeId,
        medusaOrderId: normalized.medusaOrderId,
      },
    },
    include: { items: true },
  })

  if (!existing) {
    const created = await prisma.order.create({
      data: {
        storeId,
        medusaOrderId: normalized.medusaOrderId,
        displayId: normalized.displayId,
        status: normalized.status,
        customerName: normalized.customerName,
        customerEmail: normalized.customerEmail,
        shippingAddressJson: normalized.shippingAddress as unknown as Prisma.InputJsonValue,
        shippingMethod: normalized.shippingMethod,
        deliveryNotes: normalized.deliveryNotes,
        estimatedWeightGrams: normalized.estimatedWeightGrams,
        trackingNumber: normalized.trackingNumber,
        trackingUrl: normalized.trackingUrl,
        medusaCreatedAt: normalized.medusaCreatedAt,
        items: {
          create: normalized.items.map((item) => ({
            medusaLineItemId: item.medusaLineItemId,
            title: item.title,
            variantTitle: item.variantTitle,
            sku: item.sku,
            barcode: item.barcode,
            thumbnail: item.thumbnail,
            quantity: item.quantity,
            checkedQuantity: 0,
            weightGrams: item.weightGrams,
          })),
        },
      },
      include: ORDER_INCLUDE,
    })

    const dto = serializePickerOrder(created)
    realtimeHub.emitOrderCreated(dto)
    return { order: dto, created: true }
  }

  // Preserve Intercom picking progress unless Medusa canceled or shipped the order
  let nextStatus = existing.status
  if (normalized.status === "CANCELED") {
    nextStatus = "CANCELED"
  } else if (normalized.status === "SHIPPED") {
    nextStatus = "SHIPPED"
  }

  const updated = await prisma.order.update({
    where: { id: existing.id },
    data: {
      displayId: normalized.displayId,
      status: nextStatus,
      customerName: normalized.customerName,
      customerEmail: normalized.customerEmail,
      shippingAddressJson: normalized.shippingAddress as unknown as Prisma.InputJsonValue,
      shippingMethod: normalized.shippingMethod,
      deliveryNotes: normalized.deliveryNotes,
      estimatedWeightGrams: normalized.estimatedWeightGrams,
      trackingNumber: existing.trackingNumber ?? normalized.trackingNumber,
      trackingUrl: existing.trackingUrl ?? normalized.trackingUrl,
    },
    include: ORDER_INCLUDE,
  })

  // Upsert items while preserving checkedQuantity
  for (const item of normalized.items) {
    await prisma.orderItem.upsert({
      where: {
        orderId_medusaLineItemId: {
          orderId: existing.id,
          medusaLineItemId: item.medusaLineItemId,
        },
      },
      update: {
        title: item.title,
        variantTitle: item.variantTitle,
        sku: item.sku,
        barcode: item.barcode,
        thumbnail: item.thumbnail,
        quantity: item.quantity,
        weightGrams: item.weightGrams,
      },
      create: {
        orderId: existing.id,
        medusaLineItemId: item.medusaLineItemId,
        title: item.title,
        variantTitle: item.variantTitle,
        sku: item.sku,
        barcode: item.barcode,
        thumbnail: item.thumbnail,
        quantity: item.quantity,
        checkedQuantity: 0,
        weightGrams: item.weightGrams,
      },
    })
  }

  const refreshed = await prisma.order.findUniqueOrThrow({
    where: { id: updated.id },
    include: ORDER_INCLUDE,
  })
  const dto = serializePickerOrder(refreshed)
  realtimeHub.emitOrderUpdated(dto)
  return { order: dto, created: false }
}

export async function syncStoreOrders(storeId: string): Promise<{ synced: number; created: number }> {
  const store = await prisma.store.findUnique({ where: { id: storeId } })
  if (!store) {
    throw new DomainError(404, "Boutique introuvable")
  }

  const apiKey = decryptSecret(store.medusaApiKeyEncrypted, config.ENCRYPTION_KEY)
  const client = new MedusaV2Client({
    baseUrl: store.medusaUrl,
    apiKey,
    allowInsecureTls: store.allowInsecureTls,
  })
  const rawOrders = await client.listOrders(50)

  let createdCount = 0
  for (const raw of rawOrders) {
    const res = await upsertOrderFromMedusa(store.id, raw)
    if (res.created) createdCount += 1
  }

  await prisma.store.update({
    where: { id: store.id },
    data: { lastSyncedAt: new Date() },
  })

  return { synced: rawOrders.length, created: createdCount }
}

export async function getAuthorizedOrder(
  orderId: string,
  user: AuthenticatedUser
): Promise<OrderWithRelations> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: ORDER_INCLUDE,
  })
  if (!order) {
    throw new DomainError(404, "Commande introuvable")
  }
  if (!assertStoreAccess(user, order.storeId, "PREPARER")) {
    throw new DomainError(403, "Accès refusé à cette boutique")
  }
  return order
}

export async function lockOrderForPicking(
  orderId: string,
  user: AuthenticatedUser
): Promise<PickerOrderDTO> {
  const order = await getAuthorizedOrder(orderId, user)

  if (order.status === "SHIPPED" || order.status === "CANCELED") {
    throw new DomainError(409, `Impossible de verrouiller une commande au statut ${order.status}`)
  }

  if (
    order.lockedByUserId &&
    order.lockedByUserId !== user.id &&
    isLockActive(order.lockedAt)
  ) {
    throw new DomainError(
      409,
      `Commande déjà en cours de préparation par ${order.lockedBy?.name ?? "un autre préparateur"}`,
      {
        lockedBy: {
          userId: order.lockedByUserId,
          userName: order.lockedBy?.name ?? "Préparateur",
          lockedAt: order.lockedAt?.toISOString(),
        },
      }
    )
  }

  const now = new Date()
  const updated = await prisma.order.update({
    where: { id: order.id },
    data: {
      lockedByUserId: user.id,
      lockedAt: now,
      status: order.status === "PENDING" ? "PICKING" : order.status,
    },
    include: ORDER_INCLUDE,
  })

  const dto = serializePickerOrder(updated)
  realtimeHub.emitOrderLocked(order.storeId, order.id, {
    userId: user.id,
    userName: user.name,
    lockedAt: now.toISOString(),
  })
  realtimeHub.emitOrderUpdated(dto)
  return dto
}

export async function unlockOrderFromPicking(
  orderId: string,
  user: AuthenticatedUser
): Promise<PickerOrderDTO> {
  const order = await getAuthorizedOrder(orderId, user)

  const storeRole = getUserStoreRole(user, order.storeId)
  const isOwner = order.lockedByUserId === user.id
  if (
    order.lockedByUserId &&
    !isOwner &&
    isLockActive(order.lockedAt) &&
    !canForceUnlock(user.globalRole, storeRole)
  ) {
    throw new DomainError(
      403,
      "Seul le préparateur en cours ou un Responsable peut libérer cette commande"
    )
  }

  const hasAnyChecked = order.items.some((item) => item.checkedQuantity > 0)
  const updated = await prisma.order.update({
    where: { id: order.id },
    data: {
      lockedByUserId: null,
      lockedAt: null,
      status:
        order.status === "PICKING" && !hasAnyChecked
          ? "PENDING"
          : order.status,
    },
    include: ORDER_INCLUDE,
  })

  const dto = serializePickerOrder(updated)
  realtimeHub.emitOrderUnlocked(order.storeId, order.id)
  realtimeHub.emitOrderUpdated(dto)
  return dto
}

export async function checkOrderItemQuantity(
  orderId: string,
  itemId: string,
  checkedQuantity: number,
  user: AuthenticatedUser
): Promise<PickerOrderDTO> {
  const order = await getAuthorizedOrder(orderId, user)

  if (order.status === "SHIPPED" || order.status === "CANCELED") {
    throw new DomainError(409, "Cette commande n'est plus modifiable")
  }

  if (
    order.lockedByUserId &&
    order.lockedByUserId !== user.id &&
    isLockActive(order.lockedAt)
  ) {
    throw new DomainError(
      409,
      `Commande verrouillée par ${order.lockedBy?.name ?? "un autre préparateur"}`
    )
  }

  const item = order.items.find((i) => i.id === itemId)
  if (!item) {
    throw new DomainError(404, "Article introuvable dans cette commande")
  }

  const clamped = Math.max(0, Math.min(item.quantity, Math.round(checkedQuantity)))

  await prisma.orderItem.update({
    where: { id: item.id },
    data: { checkedQuantity: clamped },
  })

  const refreshedItems = order.items.map((i) =>
    i.id === item.id ? { ...i, checkedQuantity: clamped } : i
  )
  const allChecked =
    refreshedItems.length > 0 && refreshedItems.every((i) => i.checkedQuantity >= i.quantity)

  const updated = await prisma.order.update({
    where: { id: order.id },
    data: {
      lockedByUserId: user.id,
      lockedAt: new Date(),
      status: allChecked ? "PACKED" : "PICKING",
    },
    include: ORDER_INCLUDE,
  })

  const dto = serializePickerOrder(updated)
  realtimeHub.emitOrderUpdated(dto)
  return dto
}

export async function scanBarcodeForOrder(
  orderId: string,
  rawCode: string,
  user: AuthenticatedUser
): Promise<{
  matchedItemId: string
  matchedTitle: string
  order: PickerOrderDTO
}> {
  const order = await getAuthorizedOrder(orderId, user)
  const normalizedCode = rawCode.trim().toLowerCase()

  // Prefer an item matching barcode/SKU that still needs units checked
  const matchingItems = order.items.filter((item) => {
    const skuMatch = item.sku?.trim().toLowerCase() === normalizedCode
    const barcodeMatch = item.barcode?.trim().toLowerCase() === normalizedCode
    return skuMatch || barcodeMatch
  })

  if (matchingItems.length === 0) {
    throw new DomainError(404, `Code "${rawCode}" introuvable dans cette commande`)
  }

  const pendingItem = matchingItems.find((i) => i.checkedQuantity < i.quantity)
  if (!pendingItem) {
    throw new DomainError(
      409,
      `L'article "${matchingItems[0]!.title}" est déjà entièrement validé`
    )
  }

  const updatedOrder = await checkOrderItemQuantity(
    orderId,
    pendingItem.id,
    pendingItem.checkedQuantity + 1,
    user
  )

  return {
    matchedItemId: pendingItem.id,
    matchedTitle: pendingItem.title,
    order: updatedOrder,
  }
}

export async function shipAndPrintOrder(
  orderId: string,
  input: { printerId: string; weightGrams?: number },
  user: AuthenticatedUser
): Promise<{
  order: PickerOrderDTO
  printJob: PrintJobSummaryDTO
  medusaSyncWarning?: string
}> {
  const order = await getAuthorizedOrder(orderId, user)

  if (order.status === "SHIPPED") {
    throw new DomainError(409, "Cette commande est déjà expédiée. Utilisez Réimprimer si besoin.")
  }
  if (order.status === "CANCELED") {
    throw new DomainError(409, "Impossible d'expédier une commande annulée")
  }
  if (
    order.lockedByUserId &&
    order.lockedByUserId !== user.id &&
    isLockActive(order.lockedAt)
  ) {
    throw new DomainError(
      409,
      `Commande verrouillée par ${order.lockedBy?.name ?? "un autre préparateur"}`
    )
  }

  const dtoBefore = serializePickerOrder(order)
  if (!isOrderFullyChecked(dtoBefore)) {
    throw new DomainError(
      422,
      "Tous les articles de la commande doivent être cochés à 100 % avant d'imprimer l'étiquette."
    )
  }

  const store = await prisma.store.findUniqueOrThrow({ where: { id: order.storeId } })
  const sender = SenderAddressSchema.parse(store.senderAddressJson)
  const finalWeightGrams = input.weightGrams ?? order.estimatedWeightGrams

  const colissimoContractNumber = store.colissimoContractNumberEncrypted
    ? decryptSecret(store.colissimoContractNumberEncrypted, config.ENCRYPTION_KEY)
    : undefined
  const colissimoPassword = store.colissimoPasswordEncrypted
    ? decryptSecret(store.colissimoPasswordEncrypted, config.ENCRYPTION_KEY)
    : undefined

  // 1. Generate 10x15 Colissimo label (or Mock 10x15 thermal PDF)
  const provider = getShippingProvider(store.shippingProvider)
  const labelResult = await provider.generateLabel({
    storeName: store.name,
    orderDisplayId: order.displayId,
    medusaOrderId: order.medusaOrderId,
    weightGrams: finalWeightGrams,
    productCode: store.colissimoProductCode,
    sender,
    recipient: dtoBefore.shippingAddress,
    recipientEmail: order.customerEmail,
    contractNumber: colissimoContractNumber,
    password: colissimoPassword,
  })

  // 2. Persist label & shipped status in Intercom Hub
  const shippedOrder = await prisma.order.update({
    where: { id: order.id },
    data: {
      status: "SHIPPED",
      finalWeightGrams,
      trackingNumber: labelResult.trackingNumber,
      trackingUrl: labelResult.trackingUrl,
      labelPdfBase64: labelResult.pdfBuffer.toString("base64"),
      shippedAt: new Date(),
      lockedByUserId: null,
      lockedAt: null,
    },
    include: ORDER_INCLUDE,
  })

  // 3. Dispatch silent print job to Dymo 4XL via Print Agent or PrintNode
  const printJob = await dispatchPrintJob({
    printerId: input.printerId,
    pdfBuffer: labelResult.pdfBuffer,
    orderId: shippedOrder.id,
    orderDisplayId: shippedOrder.displayId,
    requestedByUserId: user.id,
  })

  // 4. Synchronize Fulfillment + Shipment + Tracking back to Medusa v2
  let medusaSyncWarning: string | undefined
  if (store.medusaUrl && !store.medusaUrl.includes("demo.medusa.local")) {
    try {
      const apiKey = decryptSecret(store.medusaApiKeyEncrypted, config.ENCRYPTION_KEY)
      const medusaClient = new MedusaV2Client({
        baseUrl: store.medusaUrl,
        apiKey,
        allowInsecureTls: store.allowInsecureTls,
      })
      await medusaClient.completeOrderShipment({
        medusaOrderId: shippedOrder.medusaOrderId,
        trackingNumber: labelResult.trackingNumber,
        trackingUrl: labelResult.trackingUrl,
      })
    } catch (err) {
      medusaSyncWarning = `Étiquette imprimée, mais la remontée vers Medusa v2 a échoué : ${(err as Error).message}`
    }
  }

  const dto = serializePickerOrder(shippedOrder)
  realtimeHub.emitOrderShipped(dto)

  return {
    order: dto,
    printJob,
    medusaSyncWarning,
  }
}

export async function reprintOrderLabel(
  orderId: string,
  printerId: string,
  user: AuthenticatedUser
): Promise<PrintJobSummaryDTO> {
  const order = await getAuthorizedOrder(orderId, user)
  if (!order.labelPdfBase64) {
    throw new DomainError(404, "Aucune étiquette enregistrée pour cette commande")
  }

  return dispatchPrintJob({
    printerId,
    pdfBuffer: Buffer.from(order.labelPdfBase64, "base64"),
    orderId: order.id,
    orderDisplayId: order.displayId,
    requestedByUserId: user.id,
  })
}
