import nodemailer, { type Transporter } from "nodemailer"
import type { PickerOrderDTO } from "@intercom/shared"
import { config } from "../config.js"

export interface UrgentEmailContent {
  subject: string
  text: string
  html: string
}

/**
 * Builds a strict price-free urgent order alert email for warehouse managers/admins.
 */
export function buildUrgentOrderEmail(
  order: PickerOrderDTO,
  elapsedHours: number,
  hubPublicUrl: string
): UrgentEmailContent {
  const roundedHours = Math.max(1, Math.round(elapsedHours * 10) / 10)
  const orderLink = `${hubPublicUrl.replace(/\/+$/, "")}/orders/${order.id}`
  const totalUnits = order.items.reduce((sum, item) => sum + item.quantity, 0)

  const subject = `[URGENT > ${config.URGENT_ORDER_HOURS}h] Commande #${order.displayId} (${order.storeName}) en attente`

  const itemLinesText = order.items
    .map(
      (i) =>
        `  - x${i.quantity} ${i.title}${i.variantTitle ? ` (${i.variantTitle})` : ""}${i.sku ? ` [SKU: ${i.sku}]` : ""}`
    )
    .join("\n")

  const text = [
    `ALERTE URGENCE — COMMANDE EN ATTENTE DEPUIS ${roundedHours} H`,
    "",
    `Boutique   : ${order.storeName}`,
    `Commande   : #${order.displayId}`,
    `Client     : ${order.customerName} (${order.shippingAddress.postalCode} ${order.shippingAddress.city})`,
    `Statut     : ${order.status}`,
    `Articles   : ${totalUnits} unité(s)`,
    itemLinesText || "  (aucun article détaillé)",
    "",
    `Ouvrir la commande dans Intercom : ${orderLink}`,
  ].join("\n")

  const itemRowsHtml = order.items
    .map(
      (i) => `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-weight:700;color:#0f172a;">×${i.quantity}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#0f172a;">
            ${escapeHtml(i.title)}${i.variantTitle ? ` <span style="color:#64748b;">(${escapeHtml(i.variantTitle)})</span>` : ""}
          </td>
          <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;font-size:12px;color:#475569;">${escapeHtml(i.sku ?? "—")}</td>
        </tr>`
    )
    .join("")

  const html = `
<!doctype html>
<html lang="fr">
  <body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:2px solid #ef4444;">
      <div style="background:#dc2626;color:#ffffff;padding:20px 24px;">
        <div style="font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">
          Intercom WMS · Alerte Urgence Logistique
        </div>
        <h1 style="margin:6px 0 0;font-size:22px;line-height:1.3;">
          Commande #${escapeHtml(order.displayId)} en attente depuis ${roundedHours} h
        </h1>
      </div>

      <div style="padding:24px;">
        <p style="margin:0 0 16px;font-size:14px;color:#334155;">
          La commande suivante de <strong>${escapeHtml(order.storeName)}</strong> dépasse le seuil d'urgence de <strong>${config.URGENT_ORDER_HOURS} heures</strong> et n'a pas encore été expédiée.
        </p>

        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin-bottom:18px;font-size:14px;">
          <div><strong>Client :</strong> ${escapeHtml(order.customerName)}</div>
          <div><strong>Destination :</strong> ${escapeHtml(order.shippingAddress.postalCode)} ${escapeHtml(order.shippingAddress.city)} (${escapeHtml(order.shippingAddress.countryCode)})</div>
          ${order.shippingMethod ? `<div><strong>Transporteur :</strong> ${escapeHtml(order.shippingMethod)}</div>` : ""}
          ${order.lockedBy ? `<div><strong>Verrouillée par :</strong> ${escapeHtml(order.lockedBy.userName)}</div>` : ""}
        </div>

        <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:22px;">
          <thead>
            <tr style="background:#f1f5f9;text-align:left;color:#475569;font-size:11px;text-transform:uppercase;">
              <th style="padding:8px 10px;">Qté</th>
              <th style="padding:8px 10px;">Article</th>
              <th style="padding:8px 10px;">SKU</th>
            </tr>
          </thead>
          <tbody>
            ${itemRowsHtml || '<tr><td colspan="3" style="padding:10px;color:#64748b;">Aucun article</td></tr>'}
          </tbody>
        </table>

        <a href="${escapeHtml(orderLink)}" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:10px;">
          Ouvrir la commande #${escapeHtml(order.displayId)} dans Intercom →
        </a>
      </div>
    </div>
  </body>
</html>`.trim()

  return { subject, text, html }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

let cachedTransporter: Transporter | null = null

function getTransporter(): Transporter | null {
  if (!config.SMTP_HOST) return null
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      ...(config.SMTP_USER
        ? {
            auth: {
              user: config.SMTP_USER,
              pass: config.SMTP_PASS,
            },
          }
        : {}),
    })
  }
  return cachedTransporter
}

export async function sendUrgentOrderEmail(
  recipients: string[],
  order: PickerOrderDTO,
  elapsedHours: number
): Promise<{ sent: boolean; reason?: string }> {
  const unique = Array.from(
    new Set(recipients.map((r) => r.trim()).filter((r) => r.includes("@")))
  )
  if (unique.length === 0) {
    return { sent: false, reason: "Aucun email destinataire configuré" }
  }

  const transporter = getTransporter()
  if (!transporter) {
    return { sent: false, reason: "SMTP_HOST non configuré" }
  }

  const content = buildUrgentOrderEmail(order, elapsedHours, config.HUB_PUBLIC_URL)
  await transporter.sendMail({
    from: config.SMTP_FROM,
    to: unique.join(", "),
    subject: content.subject,
    text: content.text,
    html: content.html,
  })

  return { sent: true }
}
