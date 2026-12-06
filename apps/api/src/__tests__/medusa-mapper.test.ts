import { describe, expect, it, vi } from "vitest"
import { findForbiddenPriceKeys } from "@intercom/shared"
import { MedusaV2Client } from "../modules/medusa/medusa-v2.client.js"
import { mapMedusaOrderToNormalized, type RawMedusaOrder } from "../modules/medusa/medusa-v2.mapper.js"

const rawMedusaOrderWithPrices: RawMedusaOrder = {
  id: "order_01JXYZ",
  display_id: 1099,
  status: "pending",
  fulfillment_status: "not_fulfilled",
  email: "client@example.fr",
  currency_code: "eur",
  total: 14950,
  subtotal: 13950,
  tax_total: 2325,
  shipping_total: 1000,
  discount_total: 500,
  created_at: "2026-12-05T18:00:00.000Z",
  metadata: {
    delivery_notes: "Laisser dans la boîte aux lettres",
  },
  shipping_address: {
    first_name: "Claire",
    last_name: "Martin",
    address_1: "5 Rue Victor Hugo",
    postal_code: "69002",
    city: "Lyon",
    country_code: "fr",
    phone: "0600000000",
  },
  shipping_methods: [{ name: "Colissimo Domicile", amount: 1000 }],
  items: [
    {
      id: "oli_1",
      title: "Veste Denim",
      variant_title: "Indigo / M",
      variant_sku: "VST-IND-M",
      variant_barcode: "370000000001",
      quantity: 1,
      unit_price: 9950,
      total: 9950,
      subtotal: 9950,
      tax_total: 1658,
      variant: { weight: 750, sku: "VST-IND-M" },
    },
    {
      id: "oli_2",
      title: "Bonnet Laine",
      variant_title: "Anthracite",
      quantity: 2,
      unit_price: 2000,
      total: 4000,
      variant: { weight: 120, sku: "BON-ANT" },
    },
  ],
}

describe("Medusa v2 Mapper (Strict Zero-Price Guarantee)", () => {
  it("strips every monetary field and preserves logistics data", () => {
    const normalized = mapMedusaOrderToNormalized(rawMedusaOrderWithPrices)

    expect(findForbiddenPriceKeys(normalized)).toEqual([])
    expect(normalized.displayId).toBe("1099")
    expect(normalized.customerName).toBe("Claire Martin")
    expect(normalized.deliveryNotes).toBe("Laisser dans la boîte aux lettres")
    expect(normalized.shippingMethod).toBe("Colissimo Domicile")
    expect(normalized.estimatedWeightGrams).toBe(750 + 2 * 120)
    expect(normalized.items).toHaveLength(2)
    expect(normalized.items[1]?.sku).toBe("BON-ANT")
  })

  it("extracts quantity from item.detail.quantity when top-level quantity is omitted", () => {
    const detailOnlyOrder: RawMedusaOrder = {
      id: "order_detail_qty",
      display_id: 1,
      items: [
        {
          id: "oli_d1",
          product_title: "Fleur CBD Indoor",
          variant_title: "5g",
          detail: { quantity: 3 },
          variant: {
            sku: "CBD-5G",
            product: {
              title: "Fleur CBD Indoor",
              thumbnail: "https://example.com/cbd.jpg",
            },
          },
        },
      ],
    }

    const normalized = mapMedusaOrderToNormalized(detailOnlyOrder)
    expect(normalized.items).toHaveLength(1)
    expect(normalized.items[0]?.quantity).toBe(3)
    expect(normalized.items[0]?.title).toBe("Fleur CBD Indoor")
    expect(normalized.items[0]?.thumbnail).toBe("https://example.com/cbd.jpg")
  })
})

describe("MedusaV2Client.completeOrderShipment", () => {
  it("reuses an existing unshipped fulfillment (compatible with auto-fulfillment stores)", async () => {
    const calls: Array<{ url: string; method: string }> = []
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      calls.push({ url, method: init?.method ?? "GET" })
      if (url.includes("/admin/orders/order_1?") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            order: {
              id: "order_1",
              items: [{ id: "oli_1", quantity: 2 }],
              fulfillments: [{ id: "ful_existing", shipped_at: null, canceled_at: null }],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      }
      return new Response(JSON.stringify({ order: { id: "order_1" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    }) as unknown as typeof fetch

    const client = new MedusaV2Client({
      baseUrl: "https://shop.example.com",
      apiKey: "sk_test_123",
      fetchFn: mockFetch,
    })

    const res = await client.completeOrderShipment({
      medusaOrderId: "order_1",
      trackingNumber: "6A12345678901",
      trackingUrl: "https://www.laposte.fr/outils/suivre-vos-envois?code=6A12345678901",
    })

    expect(res).toEqual({
      fulfillmentId: "ful_existing",
      createdFulfillment: false,
      shipped: true,
    })
    expect(calls.some((c) => c.url.endsWith("/fulfillments") && c.method === "POST")).toBe(false)
    expect(
      calls.some(
        (c) => c.url.includes("/fulfillments/ful_existing/shipments") && c.method === "POST"
      )
    ).toBe(true)
  })

  it("creates a fulfillment first when none exists, then attaches the shipment", async () => {
    const calls: Array<{ url: string; method: string }> = []
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? "GET"
      calls.push({ url, method })

      if (method === "GET") {
        return new Response(
          JSON.stringify({
            order: {
              id: "order_2",
              items: [{ id: "oli_2", quantity: 1 }],
              fulfillments: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      }

      if (url.endsWith("/fulfillments") && method === "POST") {
        return new Response(
          JSON.stringify({
            order: { fulfillments: [{ id: "ful_new_99" }] },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      }

      return new Response(JSON.stringify({ order: { id: "order_2" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    }) as unknown as typeof fetch

    const client = new MedusaV2Client({
      baseUrl: "https://shop.example.com",
      apiKey: "sk_test_123",
      fetchFn: mockFetch,
    })

    const res = await client.completeOrderShipment({
      medusaOrderId: "order_2",
      trackingNumber: "6A98765432100",
      trackingUrl: "https://www.laposte.fr/outils/suivre-vos-envois?code=6A98765432100",
    })

    expect(res).toEqual({
      fulfillmentId: "ful_new_99",
      createdFulfillment: true,
      shipped: true,
    })
    expect(calls.some((c) => c.url.endsWith("/fulfillments") && c.method === "POST")).toBe(true)
    expect(
      calls.some((c) => c.url.includes("/fulfillments/ful_new_99/shipments") && c.method === "POST")
    ).toBe(true)
  })
})
