import { z } from "zod"

export const OrderStatusSchema = z.enum([
  "PENDING",
  "PICKING",
  "PACKED",
  "SHIPPED",
  "CANCELED",
])
export type OrderStatus = z.infer<typeof OrderStatusSchema>

export const ShippingAddressSchema = z
  .object({
    firstName: z.string().default(""),
    lastName: z.string().default(""),
    company: z.string().nullable().optional(),
    address1: z.string().default(""),
    address2: z.string().nullable().optional(),
    postalCode: z.string().default(""),
    city: z.string().default(""),
    countryCode: z.string().default("FR"),
    phone: z.string().nullable().optional(),
  })
  .strict()

export type ShippingAddress = z.infer<typeof ShippingAddressSchema>

/**
 * STRICT PRICE-FREE LINE ITEM DTO.
 * Never add unit_price, subtotal, total, tax_total, discount, or currency fields here.
 */
export const PickerOrderItemSchema = z
  .object({
    id: z.string(),
    medusaLineItemId: z.string(),
    title: z.string(),
    variantTitle: z.string().nullable(),
    sku: z.string().nullable(),
    barcode: z.string().nullable(),
    thumbnail: z.string().nullable(),
    quantity: z.number().int().positive(),
    checkedQuantity: z.number().int().min(0),
    weightGrams: z.number().int().nonnegative().nullable(),
  })
  .strict()

export type PickerOrderItemDTO = z.infer<typeof PickerOrderItemSchema>

export const OrderLockSchema = z
  .object({
    userId: z.string(),
    userName: z.string(),
    lockedAt: z.string(),
  })
  .strict()

export type OrderLockDTO = z.infer<typeof OrderLockSchema>

/**
 * STRICT PRICE-FREE ORDER DTO.
 * All endpoints and WebSocket broadcasts serving warehouse staff MUST parse
 * orders through PickerOrderSchema to guarantee zero monetary leakage.
 */
export const PickerOrderSchema = z
  .object({
    id: z.string(),
    storeId: z.string(),
    storeName: z.string(),
    storeColor: z.string(),
    medusaOrderId: z.string(),
    displayId: z.string(),
    status: OrderStatusSchema,
    customerName: z.string(),
    customerEmail: z.string().nullable(),
    shippingAddress: ShippingAddressSchema,
    shippingMethod: z.string().nullable(),
    deliveryNotes: z.string().nullable(),
    estimatedWeightGrams: z.number().int().positive(),
    finalWeightGrams: z.number().int().positive().nullable(),
    lockedBy: OrderLockSchema.nullable(),
    trackingNumber: z.string().nullable(),
    trackingUrl: z.string().nullable(),
    hasLabelPdf: z.boolean(),
    shippedAt: z.string().nullable(),
    isUrgent: z.boolean().optional().default(false),
  urgentAlertSentAt: z.string().nullable().optional(),
  medusaCreatedAt: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    items: z.array(PickerOrderItemSchema),
  })
  .strict()

export type PickerOrderDTO = z.infer<typeof PickerOrderSchema>

export const FORBIDDEN_PRICE_KEYS = [
  "price",
  "unit_price",
  "unitPrice",
  "subtotal",
  "total",
  "tax_total",
  "taxTotal",
  "shipping_total",
  "shippingTotal",
  "discount_total",
  "discountTotal",
  "original_total",
  "originalTotal",
  "item_total",
  "itemTotal",
  "amount",
  "currency",
  "currency_code",
  "currencyCode",
] as const

export function isOrderFullyChecked(order: Pick<PickerOrderDTO, "items">): boolean {
  if (order.items.length === 0) return false
  return order.items.every((item) => item.checkedQuantity >= item.quantity)
}

export function getOrderPickingProgress(order: Pick<PickerOrderDTO, "items">): {
  checkedUnits: number
  totalUnits: number
  percent: number
  isComplete: boolean
} {
  let checkedUnits = 0
  let totalUnits = 0
  for (const item of order.items) {
    totalUnits += item.quantity
    checkedUnits += Math.min(item.checkedQuantity, item.quantity)
  }
  const percent = totalUnits > 0 ? Math.round((checkedUnits / totalUnits) * 100) : 0
  return {
    checkedUnits,
    totalUnits,
    percent,
    isComplete: totalUnits > 0 && checkedUnits === totalUnits,
  }
}

/**
 * Recursively asserts that an object contains zero forbidden monetary field names.
 */
export function findForbiddenPriceKeys(payload: unknown, path = ""): string[] {
  const found: string[] = []
  if (Array.isArray(payload)) {
    payload.forEach((item, index) => {
      found.push(...findForbiddenPriceKeys(item, `${path}[${index}]`))
    })
    return found
  }
  if (payload && typeof payload === "object") {
    for (const [key, value] of Object.entries(payload)) {
      const nextPath = path ? `${path}.${key}` : key
      if ((FORBIDDEN_PRICE_KEYS as readonly string[]).includes(key)) {
        found.push(nextPath)
      }
      found.push(...findForbiddenPriceKeys(value, nextPath))
    }
  }
  return found
}

export const CheckOrderItemInputSchema = z.object({
  checkedQuantity: z.number().int().min(0),
})

export const ScanBarcodeInputSchema = z.object({
  code: z.string().trim().min(1),
})

export const ShipOrderInputSchema = z.object({
  printerId: z.string().min(1),
  weightGrams: z.number().int().min(10).max(30000).optional(),
})
