import { describe, expect, it } from "vitest"
import {
  PickerOrderSchema,
  canForceUnlock,
  canManageStore,
  canPickAndPrint,
  findForbiddenPriceKeys,
  getOrderPickingProgress,
  isOrderFullyChecked,
} from "../index.js"

const baseOrder = {
  id: "ord_1",
  storeId: "store_1",
  storeName: "Boutique Alpha",
  storeColor: "#2563eb",
  medusaOrderId: "order_01J",
  displayId: "1042",
  status: "PENDING" as const,
  customerName: "Camille Dupont",
  customerEmail: "camille@example.com",
  shippingAddress: {
    firstName: "Camille",
    lastName: "Dupont",
    company: null,
    address1: "12 Rue de la Paix",
    address2: null,
    postalCode: "75002",
    city: "Paris",
    countryCode: "FR",
    phone: "+33612345678",
  },
  shippingMethod: "Colissimo Domicile",
  deliveryNotes: "Sonner à l'interphone",
  estimatedWeightGrams: 650,
  finalWeightGrams: null,
  lockedBy: null,
  trackingNumber: null,
  trackingUrl: null,
  hasLabelPdf: false,
  shippedAt: null,
  medusaCreatedAt: "2026-12-05T10:00:00.000Z",
  createdAt: "2026-12-05T10:00:01.000Z",
  updatedAt: "2026-12-05T10:00:01.000Z",
  items: [
    {
      id: "item_1",
      medusaLineItemId: "oli_1",
      title: "T-Shirt Coton Bio",
      variantTitle: "Noir / L",
      sku: "TSH-BLK-L",
      barcode: "3700123456789",
      thumbnail: null,
      quantity: 2,
      checkedQuantity: 1,
      weightGrams: 250,
    },
    {
      id: "item_2",
      medusaLineItemId: "oli_2",
      title: "Casquette Logo",
      variantTitle: "Unique",
      sku: "CAP-001",
      barcode: null,
      thumbnail: null,
      quantity: 1,
      checkedQuantity: 1,
      weightGrams: 150,
    },
  ],
}

describe("PickerOrderSchema & Zero-Price Guarantee", () => {
  it("accepts a valid price-free order and reports zero forbidden keys", () => {
    const parsed = PickerOrderSchema.parse(baseOrder)
    expect(findForbiddenPriceKeys(parsed)).toEqual([])
  })

  it("rejects any payload leaking price fields (strict schema)", () => {
    const withOrderTotal = { ...baseOrder, total: 9900 }
    expect(() => PickerOrderSchema.parse(withOrderTotal)).toThrow()

    const withItemUnitPrice = {
      ...baseOrder,
      items: [{ ...baseOrder.items[0], unit_price: 2900 }],
    }
    expect(() => PickerOrderSchema.parse(withItemUnitPrice)).toThrow()
  })

  it("detects nested forbidden price keys", () => {
    const dirty = {
      id: "1",
      subtotal: 100,
      items: [{ id: "a", unitPrice: 50 }],
    }
    expect(findForbiddenPriceKeys(dirty)).toEqual(["subtotal", "items[0].unitPrice"])
  })

  it("computes picking progress and 100% completion lock accurately", () => {
    expect(isOrderFullyChecked(baseOrder)).toBe(false)
    expect(getOrderPickingProgress(baseOrder)).toEqual({
      checkedUnits: 2,
      totalUnits: 3,
      percent: 67,
      isComplete: false,
    })

    const completed = {
      ...baseOrder,
      items: baseOrder.items.map((item) => ({ ...item, checkedQuantity: item.quantity })),
    }
    expect(isOrderFullyChecked(completed)).toBe(true)
    expect(getOrderPickingProgress(completed)).toEqual({
      checkedUnits: 3,
      totalUnits: 3,
      percent: 100,
      isComplete: true,
    })
  })
})

describe("Store RBAC helpers", () => {
  it("enforces role hierarchy per store", () => {
    expect(canPickAndPrint("USER", "PREPARER")).toBe(true)
    expect(canForceUnlock("USER", "PREPARER")).toBe(false)
    expect(canForceUnlock("USER", "MANAGER")).toBe(true)
    expect(canManageStore("USER", "MANAGER")).toBe(false)
    expect(canManageStore("USER", "STORE_ADMIN")).toBe(true)
    expect(canManageStore("SUPER_ADMIN", null)).toBe(true)
  })
})
