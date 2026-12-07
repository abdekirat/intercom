import { config } from "../config.js"
import { sendUrgentOrderEmail } from "../lib/mailer.js"
import { prisma } from "../lib/prisma.js"
import { ORDER_INCLUDE, serializePickerOrder } from "../modules/orders/order.service.js"
import { realtimeHub } from "../ws/realtime.js"

export function isOrderPastUrgentThreshold(
  medusaCreatedAt: Date,
  status: string,
  nowMs = Date.now(),
  thresholdHours = config.URGENT_ORDER_HOURS
): boolean {
  if (status === "SHIPPED" || status === "CANCELED") return false
  return nowMs - medusaCreatedAt.getTime() >= thresholdHours * 60 * 60 * 1000
}

async function resolveUrgentRecipients(storeId: string, storeAlertEmail: string | null): Promise<string[]> {
  const recipients: string[] = []

  if (storeAlertEmail?.trim()) {
    recipients.push(
      ...storeAlertEmail
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    )
  }

  if (config.URGENT_ALERT_EMAIL.trim()) {
    recipients.push(
      ...config.URGENT_ALERT_EMAIL
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    )
  }

  // Fallback to Store Admins / Managers / Super Admins if no explicit alert email is set
  if (recipients.length === 0) {
    const [members, superAdmins] = await Promise.all([
      prisma.storeMembership.findMany({
        where: { storeId, role: { in: ["STORE_ADMIN", "MANAGER"] } },
        include: { user: { select: { email: true, isActive: true } } },
      }),
      prisma.user.findMany({
        where: { globalRole: "SUPER_ADMIN", isActive: true },
        select: { email: true },
      }),
    ])

    for (const m of members) {
      if (m.user.isActive && !m.user.email.endsWith(".local")) {
        recipients.push(m.user.email)
      }
    }
    for (const sa of superAdmins) {
      if (!sa.email.endsWith(".local")) {
        recipients.push(sa.email)
      }
    }
  }

  return Array.from(new Set(recipients))
}

/**
 * Checks open orders older than URGENT_ORDER_HOURS (default 4h) that have not yet
 * triggered an urgent alert, broadcasts `order:urgent` over WebSockets (sound + red banner),
 * and sends a single email notification per order.
 */
export async function checkUrgentOrdersOnce(
  logger: { info: (msg: string) => void; warn: (msg: string) => void }
): Promise<number> {
  const cutoff = new Date(Date.now() - config.URGENT_ORDER_HOURS * 60 * 60 * 1000)

  const overdueOrders = await prisma.order.findMany({
    where: {
      status: { in: ["PENDING", "PICKING", "PACKED"] },
      medusaCreatedAt: { lte: cutoff },
      urgentAlertSentAt: null,
    },
    include: {
      ...ORDER_INCLUDE,
      store: {
        select: { id: true, name: true, color: true, alertEmail: true },
      },
    },
    orderBy: { medusaCreatedAt: "asc" },
    take: 50,
  })

  for (const order of overdueOrders) {
    const elapsedHours = (Date.now() - order.medusaCreatedAt.getTime()) / (60 * 60 * 1000)

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: { urgentAlertSentAt: new Date() },
      include: ORDER_INCLUDE,
    })

    const dto = serializePickerOrder(updated)
    realtimeHub.emitOrderUrgent(dto, elapsedHours)
    realtimeHub.emitOrderUpdated(dto)

    try {
      const recipients = await resolveUrgentRecipients(order.storeId, order.store.alertEmail)
      const mailRes = await sendUrgentOrderEmail(recipients, dto, elapsedHours)
      if (mailRes.sent) {
        logger.info(
          `[UrgentWorker] Alerte email envoyée pour #${dto.displayId} (${dto.storeName}) → ${recipients.join(", ")}`
        )
      } else {
        logger.warn(
          `[UrgentWorker] Commande urgente #${dto.displayId} signalée en WebSocket (email ignoré : ${mailRes.reason})`
        )
      }
    } catch (err) {
      logger.warn(
        `[UrgentWorker] Erreur envoi email pour #${dto.displayId}: ${(err as Error).message}`
      )
    }
  }

  return overdueOrders.length
}

export function startUrgentOrderWorker(
  logger: { info: (msg: string) => void; warn: (msg: string) => void }
): () => void {
  let running = false

  const run = async () => {
    if (running) return
    running = true
    try {
      await checkUrgentOrdersOnce(logger)
    } catch (err) {
      logger.warn(`[UrgentWorker] Loop error: ${(err as Error).message}`)
    } finally {
      running = false
    }
  }

  const initialTimer = setTimeout(() => {
    void run()
  }, 15_000)
  initialTimer.unref()

  const interval = setInterval(() => {
    void run()
  }, 60_000)
  interval.unref()

  return () => {
    clearTimeout(initialTimer)
    clearInterval(interval)
  }
}
