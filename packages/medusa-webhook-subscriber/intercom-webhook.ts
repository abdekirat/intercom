import { createHmac } from "node:crypto"
import type { SubscriberArgs, SubscriberConfig } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Drop-in Medusa v2 Subscriber → Intercom WMS
 *
 * Copy this file into `src/subscribers/intercom-webhook.ts` of any Medusa v2 backend
 * and configure:
 *   INTERCOM_WEBHOOK_URL=https://intercom.votre-domaine.fr/api/webhooks/medusa/<storeId>
 *   INTERCOM_WEBHOOK_SECRET=whsec_...
 *
 * Note: Only logistics fields are queried (zero prices are fetched or transmitted).
 */
export default async function intercomOrderWebhookHandler({
  event,
  container,
}: SubscriberArgs<{ id: string }>) {
  const webhookUrl = process.env.INTERCOM_WEBHOOK_URL
  const webhookSecret = process.env.INTERCOM_WEBHOOK_SECRET

  if (!webhookUrl || !webhookSecret) {
    return
  }

  const logger = container.resolve("logger")
  const query = container.resolve(ContainerRegistrationKeys.QUERY)

  try {
    const { data: orders } = await query.graph({
      entity: "order",
      fields: [
        "id",
        "display_id",
        "status",
        "version",
        "fulfillment_status",
        "email",
        "created_at",
        "metadata",
        "shipping_address.first_name",
        "shipping_address.last_name",
        "shipping_address.company",
        "shipping_address.address_1",
        "shipping_address.address_2",
        "shipping_address.postal_code",
        "shipping_address.city",
        "shipping_address.country_code",
        "shipping_address.phone",
        "shipping_methods.name",
        "items.id",
        "items.title",
        "items.product_title",
        "items.subtitle",
        "items.variant_title",
        "items.variant_sku",
        "items.variant_barcode",
        "items.thumbnail",
        "items.quantity",
        "items.detail.quantity",
        "items.requires_shipping",
        "items.variant.title",
        "items.variant.sku",
        "items.variant.barcode",
        "items.variant.weight",
        "items.variant.product.title",
        "items.variant.product.thumbnail",
      ],
      filters: { id: event.data.id },
    })

    const order = orders[0]
    if (!order) {
      logger.warn(`[IntercomWebhook] Order ${event.data.id} not found`)
      return
    }

    const body = JSON.stringify({
      event: event.name,
      order,
    })

    const signature = createHmac("sha256", webhookSecret).update(body, "utf8").digest("hex")

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Intercom-Signature": `sha256=${signature}`,
      },
      body,
    })

    if (!response.ok) {
      const errText = await response.text().catch(() => "")
      logger.error(
        `[IntercomWebhook] Hub rejected event ${event.name} (${response.status}): ${errText}`
      )
    }
  } catch (err) {
    logger.error(`[IntercomWebhook] Failed forwarding ${event.name}: ${(err as Error).message}`)
  }
}

export const config: SubscriberConfig = {
  event: ["order.placed", "order.canceled"],
}
