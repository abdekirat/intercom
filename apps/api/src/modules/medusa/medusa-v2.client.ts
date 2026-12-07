import https from "node:https"
import type { RawMedusaOrder } from "./medusa-v2.mapper.js"

// Additive fields (`+`) preserve 100% of Medusa v2's `defaultAdminRetrieveOrderFields`
// (which guarantees `items`, `items.detail`, `items.variant`, `shipping_address`, etc.)
// while also including `fulfillments` & tracking labels.
// All monetary fields are strictly stripped server-side by `mapMedusaOrderToNormalized`.
const MEDUSA_DETAIL_EXTRA_FIELDS = [
  "+fulfillments.*",
  "+fulfillments.labels.*",
  "+fulfillments.items.*",
].join(",")

export type MedusaCredential =
  | { type: "API_KEY"; apiKey: string }
  | { type: "EMAIL_PASSWORD"; email: string; password: string }

export function serializeMedusaCredential(cred: MedusaCredential): string {
  if (cred.type === "API_KEY") {
    return cred.apiKey.trim()
  }
  return JSON.stringify({
    type: "EMAIL_PASSWORD",
    email: cred.email.trim(),
    password: cred.password,
  })
}

export function deserializeMedusaCredential(raw: string): MedusaCredential {
  const trimmed = raw.trim()
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<{
        type: string
        email: string
        password: string
        apiKey: string
      }>
      if (parsed.type === "EMAIL_PASSWORD" && parsed.email && parsed.password) {
        return {
          type: "EMAIL_PASSWORD",
          email: parsed.email,
          password: parsed.password,
        }
      }
      if (parsed.apiKey) {
        return { type: "API_KEY", apiKey: parsed.apiKey }
      }
    } catch {
      // Fallback to raw API key
    }
  }
  return { type: "API_KEY", apiKey: trimmed }
}

export interface MedusaV2ClientOptions {
  baseUrl: string
  apiKey?: string
  credential?: MedusaCredential
  allowInsecureTls?: boolean
  fetchFn?: typeof fetch
}

export interface MedusaShipmentResult {
  fulfillmentId: string
  createdFulfillment: boolean
  shipped: boolean
}

interface SimpleHttpResponse {
  ok: boolean
  status: number
  statusText: string
  text: () => Promise<string>
  json: () => Promise<unknown>
}

function insecureHttpsRequest(
  url: string,
  options: { method: string; headers: Record<string, string>; body?: string; timeoutMs: number }
): Promise<SimpleHttpResponse> {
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
  private readonly credential: MedusaCredential
  private readonly allowInsecureTls: boolean
  private readonly fetchFn: typeof fetch
  private cachedBearerToken: string | null = null

  constructor(options: MedusaV2ClientOptions) {
    this.baseUrl = options.baseUrl.trim().replace(/\/+$/, "")
    if (options.credential) {
      this.credential = options.credential
    } else if (options.apiKey) {
      this.credential = deserializeMedusaCredential(options.apiKey)
    } else {
      throw new Error("MedusaV2Client requires apiKey or credential")
    }
    this.allowInsecureTls = Boolean(options.allowInsecureTls)
    this.fetchFn = options.fetchFn ?? fetch
  }

  private async lowLevelFetch(
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string }
  ): Promise<SimpleHttpResponse> {
    try {
      if (this.allowInsecureTls && url.startsWith("https://") && this.fetchFn === fetch) {
        return await insecureHttpsRequest(url, {
          ...init,
          timeoutMs: 15_000,
        })
      }
      return await this.fetchFn(url, {
        method: init.method,
        headers: init.headers,
        body: init.body,
        signal: AbortSignal.timeout(15_000),
      })
    } catch (err) {
      const cause = (err as { cause?: { code?: string; message?: string } })?.cause
      const detail = cause?.message || cause?.code || (err as Error).message
      const tlsHint = /cert|ssl|tls|self[- ]signed|unable to verify/i.test(detail)
        ? ' — Activez la case "Accepter un certificat SSL auto-signé (préprod)" ci-dessous.'
        : ""
      throw new Error(
        `Impossible de joindre le backend Medusa v2 (${this.baseUrl}) : ${detail}${tlsHint}`
      )
    }
  }

  private async getAuthHeader(forceRefresh = false): Promise<string> {
    if (this.credential.type === "API_KEY") {
      // Medusa v2 secret API keys (sk_...) MUST use HTTP Basic auth (`Basic base64(sk_...:)`)
      const encoded = Buffer.from(`${this.credential.apiKey.trim()}:`, "utf8").toString("base64")
      return `Basic ${encoded}`
    }

    if (this.cachedBearerToken && !forceRefresh) {
      return `Bearer ${this.cachedBearerToken}`
    }

    const authUrl = `${this.baseUrl}/auth/user/emailpass`
    const response = await this.lowLevelFetch(authUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        email: this.credential.email,
        password: this.credential.password,
      }),
    })

    if (!response.ok) {
      const errText = await response.text().catch(() => "")
      throw new Error(
        `Connexion compte Admin Medusa refusée (${response.status}) sur /auth/user/emailpass. Vérifiez l'email et le mot de passe Admin. ${errText.slice(0, 150)}`
      )
    }

    const data = (await response.json()) as { token?: string }
    if (!data.token) {
      throw new Error("Réponse d'authentification Medusa invalide (token manquant)")
    }
    this.cachedBearerToken = data.token
    return `Bearer ${data.token}`
  }

  private async request<T>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
    const url = `${this.baseUrl}${path}`
    const authHeader = await this.getAuthHeader(retried)
    const headers: Record<string, string> = {
      Authorization: authHeader,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    }

    const response = await this.lowLevelFetch(url, {
      method: init.method ?? "GET",
      headers,
      body: typeof init.body === "string" ? init.body : undefined,
    })

    // Refresh JWT once if expired for EMAIL_PASSWORD mode
    if (response.status === 401 && this.credential.type === "EMAIL_PASSWORD" && !retried) {
      return this.request<T>(path, init, true)
    }

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "")
      if (response.status === 401 || response.status === 403) {
        const hint =
          this.credential.type === "API_KEY"
            ? "Vérifiez votre Secret API Key (sk_...)."
            : "Vérifiez les droits du compte Admin Medusa."
        throw new Error(`Authentification Medusa v2 refusée (${response.status}). ${hint}`)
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
      fields: "id,display_id,status,created_at",
    })
    const data = await this.request<{ orders?: Array<{ id: string }> }>(
      `/admin/orders?${params.toString()}`
    )
    const summaries = data.orders ?? []

    // Hydrate via GET /admin/orders/:id (defaultAdminRetrieveOrderFields) in batches of 5
    // so every order gets the exact same items/variants/addresses shown in Medusa Admin.
    const hydrated: RawMedusaOrder[] = []
    const batchSize = 5
    for (let i = 0; i < summaries.length; i += batchSize) {
      const batch = summaries.slice(i, i + batchSize)
      const results = await Promise.all(
        batch.map((summary) => this.getOrder(summary.id).catch(() => null))
      )
      for (const order of results) {
        if (order) hydrated.push(order)
      }
    }

    return hydrated
  }

  async getOrder(medusaOrderId: string): Promise<RawMedusaOrder> {
    const params = new URLSearchParams({ fields: MEDUSA_DETAIL_EXTRA_FIELDS })
    const data = await this.request<{ order: RawMedusaOrder }>(
      `/admin/orders/${encodeURIComponent(medusaOrderId)}?${params.toString()}`
    )
    return data.order
  }

  /**
   * Lists products and variants from Medusa v2 (strictly price-free logistics/label data)
   * so warehouse staff can auto-fill Primera LX610e product labels from Medusa catalog.
   */
  async listProducts(search?: string, limit = 30): Promise<
    Array<{
      productId: string
      productTitle: string
      thumbnail: string | null
      variantId: string
      variantTitle: string | null
      sku: string | null
      barcode: string | null
      weightGrams: number | null
      metadata: Record<string, string>
    }>
  > {
    const params = new URLSearchParams({
      limit: String(limit),
      fields: "id,title,thumbnail,metadata,*variants",
    })
    if (search?.trim()) {
      params.set("q", search.trim())
    }

    const data = await this.request<{
      products?: Array<{
        id: string
        title?: string | null
        thumbnail?: string | null
        metadata?: Record<string, unknown> | null
        variants?: Array<{
          id: string
          title?: string | null
          sku?: string | null
          barcode?: string | null
          weight?: number | null
          metadata?: Record<string, unknown> | null
        }> | null
      }>
    }>(`/admin/products?${params.toString()}`)

    const flattenMeta = (
      prodMeta?: Record<string, unknown> | null,
      varMeta?: Record<string, unknown> | null
    ): Record<string, string> => {
      const merged: Record<string, string> = {}
      for (const src of [prodMeta, varMeta]) {
        if (!src || typeof src !== "object") continue
        for (const [k, v] of Object.entries(src)) {
          if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
            merged[k] = String(v)
          }
        }
      }
      return merged
    }

    const results: Array<{
      productId: string
      productTitle: string
      thumbnail: string | null
      variantId: string
      variantTitle: string | null
      sku: string | null
      barcode: string | null
      weightGrams: number | null
      metadata: Record<string, string>
    }> = []

    for (const prod of data.products ?? []) {
      const variants = prod.variants ?? []
      if (variants.length === 0) {
        results.push({
          productId: prod.id,
          productTitle: prod.title ?? "Produit",
          thumbnail: prod.thumbnail ?? null,
          variantId: prod.id,
          variantTitle: null,
          sku: null,
          barcode: null,
          weightGrams: null,
          metadata: flattenMeta(prod.metadata, null),
        })
        continue
      }

      for (const v of variants) {
        results.push({
          productId: prod.id,
          productTitle: prod.title ?? "Produit",
          thumbnail: prod.thumbnail ?? null,
          variantId: v.id,
          variantTitle: v.title ?? null,
          sku: v.sku ?? null,
          barcode: v.barcode ?? null,
          weightGrams: typeof v.weight === "number" ? Math.round(v.weight) : null,
          metadata: flattenMeta(prod.metadata, v.metadata),
        })
      }
    }

    return results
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
      .map((item) => ({
        id: item.id,
        requires_shipping: item.requires_shipping,
        quantity: Number(item.quantity ?? item.detail?.quantity ?? 0),
      }))
      .filter((item) => item.requires_shipping !== false && item.quantity > 0)
      .map((item) => ({
        id: item.id,
        quantity: item.quantity,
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
