import https from "node:https"
import type { RawMedusaOrder } from "./medusa-v2.mapper.js"

const MEDUSA_ORDER_FIELDS = [
  "id",
  "display_id",
  "status",
  "fulfillment_status",
  "email",
  "created_at",
  "metadata",
  "*shipping_address",
  "*shipping_methods",
  "*items",
  "*items.variant",
  "*fulfillments",
  "*fulfillments.labels",
  "*fulfillments.items",
].join(",")

export interface MedusaV2ClientOptions {
  baseUrl: string
  apiKey: string
  allowInsecureTls?: boolean
  fetchFn?: typeof fetch
}

export interface MedusaShipmentResult {
  fulfillmentId: string
  createdFulfillment: boolean
  shipped: boolean
}

function insecureHttpsRequest(
  url: string,
  options: { method: string; headers: Record<string, string>; body?: string; timeoutMs: number }
): Promise<{ ok: boolean; status: number; statusText: string; text: () => Promise<string>; json: () => Promise<unknown> }> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: options.method,
        headers: options.headers,
        rejectUnauthorized: false,
        timeout: options.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on("data", (chunk: Buffer) => chunks.push(chunk))
        res.on("end", () => {
          const raw = Buffer.concat(chunks).toString("utf8")
          const status = res.statusCode ?? 500
          const statusText = res.statusMessage ?? ""
          resolve({
            ok: status >= 200 && status < 300,
            status,
            statusText,
            text: async () => raw,
            json: async () => JSON.parse(raw),
          })
        })
      }
    )
    req.on("timeout", () => {
      req.destroy(new Error("Délai d'attente dépassé (15s)"))
    })
    req.on("error", reject)
    if (options.body) {
      req.write(options.body)
    }
    req.end()
  })
}

export class MedusaV2Client {
  private readonly baseUrl: string
  private readonly authHeader: string
  private readonly allowInsecureTls: boolean
  private readonly fetchFn: typeof fetch

  constructor(options: MedusaV2ClientOptions) {
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, "")
    const cleanKey = options.apiKey.trim()
    // Medusa v2 secret API keys (sk_...) MUST use HTTP Basic auth (`Basic base64(sk_...:)`)
    const encoded = Buffer.from(`${cleanKey}:`, "utf8").toString("base64")
    this.authHeader = `Basic ${encoded}`
    this.allowInsecureTls = Boolean(options.allowInsecureTls)
    this.fetchFn = options.fetchFn ?? fetch
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${path}`
    const headers: Record<string, string> = {
      Authorization: this.authHeader,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    }

    let response: {
      ok: boolean
      status: number
      statusText: string
      text: () => Promise<string>
      json: () => Promise<unknown>
    }

    try {
      if (this.allowInsecureTls && url.startsWith("https://") && this.fetchFn === fetch) {
        response = await insecureHttpsRequest(url, {
          method: init.method ?? "GET",
          headers,
          body: typeof init.body === "string" ? init.body : undefined,
          timeoutMs: 15_000,
        })
      } else {
        response = await this.fetchFn(url, {
          ...init,
          signal: init.signal ?? AbortSignal.timeout(15_000),
          headers,
        })
      }
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } })?.cause
      const detail = cause?.message || cause?.code || (err as Error).message
      const tlsHint =
        /cert|ssl|tls|self[- ]signed|unable to verify/i.test(detail)
          ? ' — Activez la case "Accepter un certificat SSL auto-signé (préprod)" ci-dessous.'
          : ""
      throw new Error(
        `Impossible de joindre le backend Medusa v2 (${this.baseUrl}) : ${detail}${tlsHint}`
      )
    }

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "")
      if (response.status === 401 || response.status === 403) {
        throw new Error(
          `Authentification Medusa v2 refusée (${response.status}). Vérifiez que vous utilisez bien une Secret API Key valide (commençant par sk_).`
        )
      }
      throw new Error(
        `Erreur API Medusa v2 (${response.status} ${response.statusText}) sur ${path}: ${errorBody.slice(0, 300)}`
      )
    }

    return (await response.json()) as T
  }

  async testConnection(): Promise<{ ok: boolean; orderCountSample: number }> {
    const data = await this.request<{ orders?: RawMedusaOrder[]; count?: number }>(
      `/admin/orders?limit=1&fields=id,display_id`
    )
    return {
      ok: true,
      orderCountSample: data.count ?? data.orders?.length ?? 0,
    }
  }

  async listOrders(limit = 50): Promise<RawMedusaOrder[]> {
    const params = new URLSearchParams({
      limit: String(limit),
      order: "-created_at",
      fields: MEDUSA_ORDER_FIELDS,
    })
    const data = await this.request<{ orders?: RawMedusaOrder[] }>(
      `/admin/orders?${params.toString()}`
    )
    return data.orders ?? []
  }

  async getOrder(medusaOrderId: string): Promise<RawMedusaOrder> {
    const params = new URLSearchParams({ fields: MEDUSA_ORDER_FIELDS })
    const data = await this.request<{ order: RawMedusaOrder }>(
      `/admin/orders/${encodeURIComponent(medusaOrderId)}?${params.toString()}`
    )
    return data.order
  }

  /**
   * Synchronizes shipping completion back to Medusa v2.
   * Handles BOTH store setups:
   * - Stores with auto-fulfillment (an active unshipped fulfillment already exists)
   * - Standard stores where Intercom creates the fulfillment first, then the shipment.
   */
  async completeOrderShipment(input: {
    medusaOrderId: string
    trackingNumber: string
    trackingUrl: string
    labelUrl?: string
  }): Promise<MedusaShipmentResult> {
    const order = await this.getOrder(input.medusaOrderId)
    const activeFulfillments = (order.fulfillments ?? []).filter((f) => !f.canceled_at)
    const unshippedFulfillment = activeFulfillments.find((f) => !f.shipped_at)

    const orderItems = (order.items ?? [])
      .filter((item) => item.requires_shipping !== false && Number(item.quantity ?? 0) > 0)
      .map((item) => ({
        id: item.id,
        quantity: Number(item.quantity ?? 1),
      }))

    let fulfillmentId: string
    let createdFulfillment = false

    if (unshippedFulfillment) {
      fulfillmentId = unshippedFulfillment.id
    } else if (
      activeFulfillments.length > 0 &&
      activeFulfillments.every((f) => Boolean(f.shipped_at))
    ) {
      return {
        fulfillmentId: activeFulfillments[0]!.id,
        createdFulfillment: false,
        shipped: true,
      }
    } else {
      const created = await this.request<{ order: { fulfillments?: Array<{ id: string }> } }>(
        `/admin/orders/${encodeURIComponent(input.medusaOrderId)}/fulfillments`,
        {
          method: "POST",
          body: JSON.stringify({
            items: orderItems,
            no_notification: true,
          }),
        }
      )
      const latest = created.order?.fulfillments?.at(-1)
      if (!latest?.id) {
        throw new Error(`Failed to resolve created fulfillment ID for order ${input.medusaOrderId}`)
      }
      fulfillmentId = latest.id
      createdFulfillment = true
    }

    await this.request(
      `/admin/orders/${encodeURIComponent(input.medusaOrderId)}/fulfillments/${encodeURIComponent(fulfillmentId)}/shipments`,
      {
        method: "POST",
        body: JSON.stringify({
          items: orderItems,
          labels: [
            {
              tracking_number: input.trackingNumber,
              tracking_url: input.trackingUrl,
              ...(input.labelUrl ? { label_url: input.labelUrl } : {}),
            },
          ],
          no_notification: false,
        }),
      }
    )

    return {
      fulfillmentId,
      createdFulfillment,
      shipped: true,
    }
  }
}
