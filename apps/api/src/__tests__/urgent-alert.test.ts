import { describe, expect, it } from "vitest"
import type { PickerOrderDTO } from "@intercom/shared"
import { buildUrgentOrderEmail } from "../lib/mailer.js"
import { isOrderPastUrgentThreshold } from "../workers/urgent.worker.js"

const sampleOrder: PickerOrderDTO = {
  id: "ord_urgent_1",
  storeId: "store_1",
  storeName: "Greenbeux dev",
  storeColor: "#2563eb",
  medusaOrderId: "order_01",
  displayId: "42",
  status: "PENDING",
  customerName: "Abdessamad KIRAT",
  customerEmail: "client@example.com",
  shippingAddress: {
    firstName: "Abdessamad",
    lastName: "KIRAT",
    company: null,
    address1: "106 Rue d'Austerlitz",
    address2: null,
    postalCode: "59000",
    city: "Lille",
    countryCode: "FR",
    phone: null,
  },
  shippingMethod: "Colissimo Domicile",
  deliveryNotes: null,
  estimatedWeightGrams: 500,
  finalWeightGrams: null,
  lockedBy: null,
  trackingNumber: null,
  trackingUrl: null,
  hasLabelPdf: false,
  shippedAt: null,
  isUrgent: true,
  urgentAlertSentAt: null,
  medusaCreatedAt: "2026-12-07T04:00:00.000Z",
  createdAt: "2026-12-07T04:00:01.000Z",
  updatedAt: "2026-12-07T04:00:01.000Z",
  items: [
    {
      id: "item_1",
      medusaLineItemId: "oli_1",
      title: "Huile CBD 10%",
      variantTitle: "10ml",
      sku: "CBD-10ML",
      barcode: null,
      thumbnail: null,
      quantity: 2,
      checkedQuantity: 0,
      weightGrams: 120,
    },
  ],
}

describe("Urgent Order Detection (> 4h) & Email Content", () => {
  it("flags open orders older than 4 hours as urgent and ignores shipped/recent orders", () => {
    const now = new Date("2026-12-07T10:00:00.000Z").getTime()
    const fiveHoursAgo = new Date("2026-12-07T05:00:00.000Z")
    const twoHoursAgo = new Date("2026-12-07T08:00:00.000Z")

    expect(isOrderPastUrgentThreshold(fiveHoursAgo, "PENDING", now, 4)).toBe(true)
    expect(isOrderPastUrgentThreshold(fiveHoursAgo, "PICKING", now, 4)).toBe(true)
    expect(isOrderPastUrgentThreshold(fiveHoursAgo, "SHIPPED", now, 4)).toBe(false)
    expect(isOrderPastUrgentThreshold(fiveHoursAgo, "CANCELED", now, 4)).toBe(false)
    expect(isOrderPastUrgentThreshold(twoHoursAgo, "PENDING", now, 4)).toBe(false)
  })

  it("builds a price-free HTML + text urgent email with direct order link", () => {
    const mail = buildUrgentOrderEmail(sampleOrder, 5.2, "http://141.94.246.150:8088")

    expect(mail.subject).toContain("#42")
    expect(mail.subject).toContain("Greenbeux dev")
    expect(mail.html).toContain("http://141.94.246.150:8088/orders/ord_urgent_1")
    expect(mail.html).toContain("Huile CBD 10%")
    expect(mail.html).toContain("×2")
    expect(mail.html).not.toMatch(/\bEUR\b|€|\bprix\b|\btotal\b/i)
  })
})
