import type { OrderStatus, ShippingAddress } from "@intercom/shared"

export interface RawMedusaAddress {
  first_name?: string | null
  last_name?: string | null
  company?: string | null
  address_1?: string | null
  address_2?: string | null
  postal_code?: string | null
  city?: string | null
  country_code?: string | null
  phone?: string | null
  metadata?: Record<string, unknown> | null
}

export interface RawMedusaLineItem {
  id: string
  title?: string | null
  product_title?: string | null
  subtitle?: string | null
  variant_title?: string | null
  variant_sku?: string | null
  variant_barcode?: string | null
  thumbnail?: string | null
  quantity?: number | string | null
  requires_shipping?: boolean | null
  detail?: {
    quantity?: number | string | null
    raw_quantity?: { value?: string | number | null } | null
  } | null
  variant?: {
    id?: string
    title?: string | null
    sku?: string | null
    barcode?: string | null
    weight?: number | null
    product?: {
      title?: string | null
      thumbnail?: string | null
    } | null
  } | null
  // Monetary fields may exist in raw payloads — intentionally ignored
  [key: string]: unknown
}

export interface RawMedusaOrder {
  id: string
  display_id?: number | string | null
  status?: string | null
  fulfillment_status?: string | null
  email?: string | null
  created_at?: string | null
  metadata?: Record<string, unknown> | null
  shipping_address?: RawMedusaAddress | null
  shipping_methods?: Array<{ name?: string | null; [key: string]: unknown }> | null
  items?: RawMedusaLineItem[] | null
  fulfillments?: Array<{
    id: string
    shipped_at?: string | null
    canceled_at?: string | null
    labels?: Array<{ tracking_number?: string | null; tracking_url?: string | null }> | null
    items?: Array<{ line_item_id?: string | null; quantity?: number | null }> | null
  }> | null
  // Monetary fields may exist in raw payloads — intentionally ignored
  [key: string]: unknown
}

export interface NormalizedOrderItem {
  medusaLineItemId: string
  title: string
  variantTitle: string | null
  sku: string | null
  barcode: string | null
  thumbnail: string | null
  quantity: number
  weightGrams: number | null
}

export interface NormalizedMedusaOrder {
  medusaOrderId: string
  displayId: string
  status: OrderStatus
  customerName: string
  customerEmail: string | null
  shippingAddress: ShippingAddress
  shippingMethod: string | null
  deliveryNotes: string | null
  estimatedWeightGrams: number
  trackingNumber: string | null
  trackingUrl: string | null
  medusaCreatedAt: Date
  items: NormalizedOrderItem[]
}

function extractString(value: unknown): string | null {
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim()
  }
  return null
}

function resolveMedusaStatus(raw: RawMedusaOrder): OrderStatus {
  const status = (raw.status ?? "").toLowerCase()
  const fulfillmentStatus = (raw.fulfillment_status ?? "").toLowerCase()

  if (status === "canceled" || status === "cancelled") {
    return "CANCELED"
  }
  if (
    fulfillmentStatus === "shipped" ||
    fulfillmentStatus === "delivered" ||
    fulfillmentStatus === "partially_delivered"
  ) {
    return "SHIPPED"
  }
  return "PENDING"
}

/**
 * Strictly maps a raw Medusa v2 order into a price-free normalized order.
 * Monetary fields (unit_price, total, subtotal, tax_total, etc.) are dropped immediately.
 */
export function mapMedusaOrderToNormalized(raw: RawMedusaOrder): NormalizedMedusaOrder {
  const addr = raw.shipping_address ?? {}
  const firstName = (addr.first_name ?? "").trim()
  const lastName = (addr.last_name ?? "").trim()
  const fullName = `${firstName} ${lastName}`.trim() || addr.company?.trim() || "Client"

  const shippingAddress: ShippingAddress = {
    firstName,
    lastName,
    company: extractString(addr.company),
    address1: (addr.address_1 ?? "").trim(),
    address2: extractString(addr.address_2),
    postalCode: (addr.postal_code ?? "").trim(),
    city: (addr.city ?? "").trim(),
    countryCode: ((addr.country_code ?? "FR").trim() || "FR").toUpperCase(),
    phone: extractString(addr.phone),
  }

  const shippingMethod =
    raw.shipping_methods?.map((m) => extractString(m?.name)).find(Boolean) ?? null

  const meta = raw.metadata ?? {}
  const addrMeta = addr.metadata ?? {}
  const deliveryNotes =
    extractString(meta.delivery_notes) ??
    extractString(meta.delivery_instructions) ??
    extractString(meta.notes) ??
    extractString(meta.note) ??
    extractString(addrMeta.notes) ??
    null

  const resolveItemQuantity = (item: RawMedusaLineItem): number => {
    const rawQty =
      item.quantity ?? item.detail?.quantity ?? item.detail?.raw_quantity?.value ?? 0
    const parsed = Number(rawQty)
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0
  }

  const allPositiveItems = (raw.items ?? []).filter((item) => resolveItemQuantity(item) > 0)
  const shippableItems = allPositiveItems.filter((item) => item.requires_shipping !== false)
  // If a store hasn't flagged requires_shipping on products, still show all ordered items to preparers
  const rawItems = shippableItems.length > 0 ? shippableItems : allPositiveItems

  const items: NormalizedOrderItem[] = rawItems.map((item) => {
    const qty = Math.max(1, resolveItemQuantity(item))
    const rawWeight = item.variant?.weight
    const weightGrams =
      typeof rawWeight === "number" && Number.isFinite(rawWeight) && rawWeight > 0
        ? Math.round(rawWeight)
        : null

    return {
      medusaLineItemId: item.id,
      title:
        extractString(item.title) ??
        extractString(item.product_title) ??
        extractString(item.variant?.product?.title) ??
        "Article sans titre",
      variantTitle:
        extractString(item.variant_title) ??
        extractString(item.variant?.title) ??
        extractString(item.subtitle),
      sku: extractString(item.variant_sku) ?? extractString(item.variant?.sku),
      barcode: extractString(item.variant_barcode) ?? extractString(item.variant?.barcode),
      thumbnail:
        extractString(item.thumbnail) ?? extractString(item.variant?.product?.thumbnail),
      quantity: qty,
      weightGrams,
    }
  })

  const sumWeight = items.reduce((acc, item) => {
    const unitWeight = item.weightGrams ?? 0
    return acc + unitWeight * item.quantity
  }, 0)

  // Default to 500g if Medusa product variants don't carry weight data
  const estimatedWeightGrams = sumWeight > 0 ? Math.max(100, sumWeight) : 500

  const firstLabel = raw.fulfillments
    ?.filter((f) => !f.canceled_at)
    .flatMap((f) => f.labels ?? [])
    .find((l) => Boolean(l?.tracking_number))

  return {
    medusaOrderId: raw.id,
    displayId: raw.display_id != null ? String(raw.display_id) : raw.id.slice(-8),
    status: resolveMedusaStatus(raw),
    customerName: fullName,
    customerEmail: extractString(raw.email),
    shippingAddress,
    shippingMethod,
    deliveryNotes,
    estimatedWeightGrams,
    trackingNumber: extractString(firstLabel?.tracking_number),
    trackingUrl: extractString(firstLabel?.tracking_url),
    medusaCreatedAt: raw.created_at ? new Date(raw.created_at) : new Date(),
    items,
  }
}
