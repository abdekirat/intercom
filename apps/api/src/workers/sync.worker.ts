import { prisma } from "../lib/prisma.js"
import { syncStoreOrders } from "../modules/orders/order.service.js"

/**
 * Fallback polling worker ensuring zero missed orders if a Medusa v2 webhook
 * fails during a transient network outage.
 */
export function startMedusaFallbackSyncWorker(
  logger: { info: (msg: string) => void; warn: (msg: string) => void }
): () => void {
  const tickIntervalMs = 30_000
  let running = false

  const timer = setInterval(async () => {
    if (running) return
    running = true
    try {
      const stores = await prisma.store.findMany({ where: { isActive: true } })
      const now = Date.now()

      for (const store of stores) {
        if (store.medusaUrl.includes("demo.medusa.local")) continue

        const dueMs = store.syncIntervalSec * 1000
        const lastSync = store.lastSyncedAt?.getTime() ?? 0
        if (now - lastSync < dueMs) continue

        try {
          const res = await syncStoreOrders(store.id)
          if (res.created > 0) {
            logger.info(
              `[SyncWorker] Store "${store.name}": synced ${res.synced} orders (${res.created} new)`
            )
          }
        } catch (err) {
          logger.warn(
            `[SyncWorker] Failed syncing store "${store.name}": ${(err as Error).message}`
          )
        }
      }
    } catch (err) {
      logger.warn(`[SyncWorker] Loop error: ${(err as Error).message}`)
    } finally {
      running = false
    }
  }, tickIntervalMs)

  timer.unref()
  return () => clearInterval(timer)
}
