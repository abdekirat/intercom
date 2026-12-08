import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  Flame,
  Inbox,
  Lock,
  Mail,
  Package,
  Receipt,
  RefreshCw,
  Search,
  Truck,
  Unlock,
} from "lucide-react"
import {
  canForceUnlock,
  getOrderPickingProgress,
  type PickerOrderDTO,
} from "@intercom/shared"
import { useApp } from "../context/AppContext"
import { api } from "../lib/api"
import { playUrgentOrderAlert } from "../lib/sound"

const URGENT_THRESHOLD_MS = 4 * 60 * 60 * 1000

function isOrderUrgentNow(order: PickerOrderDTO, nowMs: number): boolean {
  if (order.status === "SHIPPED" || order.status === "CANCELED") return false
  if (order.isUrgent) return true
  return nowMs - new Date(order.medusaCreatedAt).getTime() >= URGENT_THRESHOLD_MS
}

function formatElapsed(isoDate: string, nowMs: number): { label: string; hours: number } {
  const diffMs = Math.max(0, nowMs - new Date(isoDate).getTime())
  const diffMin = Math.floor(diffMs / 60_000)
  const hours = diffMs / 3_600_000
  if (diffMin < 1) return { label: "À l'instant", hours }
  if (diffMin < 60) return { label: `Il y a ${diffMin} min`, hours }
  const wholeHours = Math.floor(diffMin / 60)
  if (wholeHours < 24) {
    const remMin = diffMin % 60
    return {
      label: remMin > 0 ? `${wholeHours} h ${String(remMin).padStart(2, "0")}` : `${wholeHours} h`,
      hours,
    }
  }
  return { label: `Il y a ${Math.floor(wholeHours / 24)} j`, hours }
}

export function QueuePage() {
  const { user, stores, printers, socket, refreshStores } = useApp()
  const navigate = useNavigate()

  const [selectedStoreId, setSelectedStoreId] = useState<string>("ALL")
  const [statusTab, setStatusTab] = useState<"OPEN" | "URGENT" | "SHIPPED">("OPEN")
  const [search, setSearch] = useState("")
  const [orders, setOrders] = useState<PickerOrderDTO[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const alertedUrgentIdsRef = useRef<Set<string>>(new Set())

  // Refresh clock every 30s so orders crossing the 4h mark flip to URGENT live
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const loadOrders = useCallback(async () => {
    try {
      const res = await api.listOrders({
        storeId: selectedStoreId === "ALL" ? undefined : selectedStoreId,
        status: statusTab === "SHIPPED" ? "SHIPPED" : "PENDING,PICKING,PACKED",
        search: search.trim() || undefined,
      })
      setOrders(res.orders)
    } catch {
      // 401 is handled globally by AppContext
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [selectedStoreId, statusTab, search])

  useEffect(() => {
    void loadOrders()
  }, [loadOrders])

  // Trigger urgent sound once per newly urgent order detected on the live clock
  useEffect(() => {
    if (statusTab === "SHIPPED") return
    let foundNewUrgent = false
    for (const order of orders) {
      if (isOrderUrgentNow(order, nowMs) && !alertedUrgentIdsRef.current.has(order.id)) {
        alertedUrgentIdsRef.current.add(order.id)
        foundNewUrgent = true
      }
    }
    if (foundNewUrgent) {
      playUrgentOrderAlert()
    }
  }, [orders, nowMs, statusTab])

  // Real-time Socket.IO queue updates
  useEffect(() => {
    if (!socket) return

    const upsertLocal = (incoming: PickerOrderDTO) => {
      if (selectedStoreId !== "ALL" && incoming.storeId !== selectedStoreId) return
      const matchesTab =
        statusTab === "SHIPPED"
          ? incoming.status === "SHIPPED"
          : incoming.status === "PENDING" ||
            incoming.status === "PICKING" ||
            incoming.status === "PACKED"

      setOrders((prev) => {
        const filtered = prev.filter((o) => o.id !== incoming.id)
        if (!matchesTab) return filtered
        return [...filtered, incoming].sort(
          (a, b) => new Date(a.medusaCreatedAt).getTime() - new Date(b.medusaCreatedAt).getTime()
        )
      })
      void refreshStores()
    }

    const onCreated = ({ order }: { order: PickerOrderDTO }) => upsertLocal(order)
    const onUpdated = ({ order }: { order: PickerOrderDTO }) => upsertLocal(order)
    const onShipped = ({ order }: { order: PickerOrderDTO }) => upsertLocal(order)
    const onUrgent = ({ order }: { order: PickerOrderDTO }) => {
      alertedUrgentIdsRef.current.add(order.id)
      upsertLocal(order)
    }
    const onLocked = ({
      orderId,
      lockedBy,
    }: {
      orderId: string
      lockedBy: { userId: string; userName: string; lockedAt: string }
    }) => {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, lockedBy } : o)))
    }
    const onUnlocked = ({ orderId }: { orderId: string }) => {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, lockedBy: null } : o)))
    }

    socket.on("order:created", onCreated)
    socket.on("order:updated", onUpdated)
    socket.on("order:shipped", onShipped)
    socket.on("order:urgent", onUrgent)
    socket.on("order:locked", onLocked)
    socket.on("order:unlocked", onUnlocked)

    return () => {
      socket.off("order:created", onCreated)
      socket.off("order:updated", onUpdated)
      socket.off("order:shipped", onShipped)
      socket.off("order:urgent", onUrgent)
      socket.off("order:locked", onLocked)
      socket.off("order:unlocked", onUnlocked)
    }
  }, [socket, selectedStoreId, statusTab, refreshStores])

  const handleForceUnlock = async (e: React.MouseEvent, orderId: string) => {
    e.stopPropagation()
    await api.unlockOrder(orderId)
  }

  const hasReceiptPrinter = printers.some((p) => p.role === "RECEIPT" || p.role === "BOTH")
  const [ticketNotice, setTicketNotice] = useState<string | null>(null)

  const handleQuickTicket = async (e: React.MouseEvent, order: PickerOrderDTO) => {
    e.stopPropagation()
    try {
      await api.printOrderReceipt(order.id, { widthMm: 80, copies: 1 })
      setTicketNotice(`Ticket prépa 80mm #${order.displayId} envoyé à l'imprimante de caisse !`)
      setTimeout(() => setTicketNotice(null), 3500)
    } catch (err) {
      setTicketNotice(
        `Erreur ticket #${order.displayId} : ${err instanceof Error ? err.message : "échec"}`
      )
      setTimeout(() => setTicketNotice(null), 4500)
    }
  }

  const totalPendingAll = stores.reduce((acc, s) => acc + (s.pendingCount ?? 0), 0)
  const urgentCount =
    statusTab === "SHIPPED"
      ? 0
      : orders.filter((o) => isOrderUrgentNow(o, nowMs)).length
  const inProgressCount = orders.filter((o) => Boolean(o.lockedBy) && o.status !== "SHIPPED").length
  const totalUnitsInView = orders.reduce(
    (acc, o) => acc + getOrderPickingProgress(o).totalUnits,
    0
  )

  const displayedOrders = (
    statusTab === "URGENT"
      ? orders.filter((o) => isOrderUrgentNow(o, nowMs))
      : orders
  ).slice().sort((a, b) => {
    // Urgent orders always pinned at top, then oldest first
    const aUrgent = isOrderUrgentNow(a, nowMs) ? 0 : 1
    const bUrgent = isOrderUrgentNow(b, nowMs) ? 0 : 1
    if (aUrgent !== bUrgent) return aUrgent - bUrgent
    return new Date(a.medusaCreatedAt).getTime() - new Date(b.medusaCreatedAt).getTime()
  })

  return (
    <div className="space-y-5">
      {ticketNotice && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm font-bold text-amber-950">
          {ticketNotice}
        </div>
      )}
      {/* KPI Strip (4 cards including Urgentes > 4h) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="flex items-center gap-3.5 rounded-2xl bg-white p-4 shadow-xs border border-slate-200/80">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
            <Inbox className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-500">En file</div>
            <div className="text-2xl font-extrabold tracking-tight text-slate-950">
              {totalPendingAll}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setStatusTab(urgentCount > 0 ? "URGENT" : "OPEN")}
          className={`flex items-center gap-3.5 rounded-2xl p-4 text-left shadow-xs border transition cursor-pointer ${
            urgentCount > 0
              ? "bg-rose-50 border-rose-300 hover:bg-rose-100/70"
              : "bg-white border-slate-200/80"
          }`}
        >
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              urgentCount > 0
                ? "bg-rose-600 text-white shadow-sm shadow-rose-600/30"
                : "bg-slate-100 text-slate-400"
            }`}
          >
            <Flame className={`h-5 w-5 ${urgentCount > 0 ? "animate-pulse" : ""}`} />
          </div>
          <div>
            <div
              className={`text-xs font-bold ${
                urgentCount > 0 ? "text-rose-700" : "text-slate-500"
              }`}
            >
              Urgentes (&gt; 4h)
            </div>
            <div
              className={`text-2xl font-extrabold tracking-tight ${
                urgentCount > 0 ? "text-rose-700" : "text-slate-950"
              }`}
            >
              {urgentCount}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-3.5 rounded-2xl bg-white p-4 shadow-xs border border-slate-200/80">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-500">En préparation</div>
            <div className="text-2xl font-extrabold tracking-tight text-slate-950">
              {inProgressCount}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl bg-white p-4 shadow-xs border border-slate-200/80">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-500">
              {statusTab === "SHIPPED" ? "Unités expédiées" : "Unités à préparer"}
            </div>
            <div className="text-2xl font-extrabold tracking-tight text-slate-950">
              {totalUnitsInView}
            </div>
          </div>
        </div>
      </div>

      {/* Project / Store Switcher + Filters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedStoreId("ALL")}
            className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
              selectedStoreId === "ALL"
                ? "bg-slate-950 text-white shadow-sm"
                : "bg-white text-slate-700 border border-slate-200/80 hover:border-slate-300"
            }`}
          >
            <span>Toutes mes boutiques</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                selectedStoreId === "ALL"
                  ? "bg-sky-500 text-slate-950"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              {totalPendingAll}
            </span>
          </button>

          {stores.map((store) => {
            const active = selectedStoreId === store.id
            return (
              <button
                key={store.id}
                type="button"
                onClick={() => setSelectedStoreId(store.id)}
                className={`flex items-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
                  active
                    ? "bg-slate-950 text-white shadow-sm"
                    : "bg-white text-slate-700 border border-slate-200/80 hover:border-slate-300"
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: store.color }}
                />
                <span>{store.name}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-extrabold ${
                    active ? "bg-white/15 text-white" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {store.pendingCount ?? 0}
                </span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="inline-flex rounded-2xl bg-white p-1 border border-slate-200/80 shadow-xs">
            <button
              type="button"
              onClick={() => setStatusTab("OPEN")}
              className={`rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer ${
                statusTab === "OPEN"
                  ? "bg-slate-950 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              À préparer
            </button>
            <button
              type="button"
              onClick={() => setStatusTab("URGENT")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer ${
                statusTab === "URGENT"
                  ? "bg-rose-600 text-white shadow-xs"
                  : urgentCount > 0
                    ? "text-rose-600 hover:bg-rose-50"
                    : "text-slate-500 hover:text-slate-900"
              }`}
            >
              <Flame className="h-4 w-4" />
              <span>Urgentes</span>
              {urgentCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-black leading-none ${
                    statusTab === "URGENT"
                      ? "bg-white text-rose-700"
                      : "bg-rose-600 text-white"
                  }`}
                >
                  {urgentCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setStatusTab("SHIPPED")}
              className={`rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer ${
                statusTab === "SHIPPED"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Expédiées
            </button>
          </div>

          <div className="flex items-center gap-2 flex-1 sm:max-w-md">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher #commande, client, SKU…"
                className="w-full h-11 rounded-2xl bg-white pl-10 pr-4 text-sm font-medium border border-slate-200/80 shadow-xs outline-none focus:border-sky-500 focus:ring-4 focus:ring-sky-500/10 transition"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setRefreshing(true)
                void loadOrders()
              }}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-slate-600 border border-slate-200/80 shadow-xs hover:bg-slate-50 hover:text-slate-950 cursor-pointer transition"
              title="Actualiser"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {/* VERTICAL Orders Queue */}
      {loading ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-3xl bg-white border border-slate-200/80"
            />
          ))}
        </div>
      ) : displayedOrders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl bg-white p-14 text-center border border-slate-200/80 shadow-xs">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-4">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-950">
            {statusTab === "URGENT"
              ? "Aucune commande urgente (> 4h)"
              : statusTab === "OPEN"
                ? "Tout est préparé !"
                : "Aucune commande expédiée"}
          </h2>
          <p className="mt-1.5 max-w-sm text-sm text-slate-500">
            Les nouvelles commandes Medusa v2 apparaîtront ici automatiquement avec une alerte sonore.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {displayedOrders.map((order) => {
            const progress = getOrderPickingProgress(order)
            const elapsed = formatElapsed(order.medusaCreatedAt, nowMs)
            const urgent = isOrderUrgentNow(order, nowMs)
            const lockedByOther = Boolean(order.lockedBy) && order.lockedBy?.userId !== user?.id
            const lockedByMe = Boolean(order.lockedBy) && order.lockedBy?.userId === user?.id
            const storeRole = user?.memberships.find((m) => m.storeId === order.storeId)?.role
            const allowForceUnlock =
              lockedByOther && user && canForceUnlock(user.globalRole, storeRole)

            return (
              <div
                key={order.id}
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/orders/${order.id}`)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") navigate(`/orders/${order.id}`)
                }}
                className={`group relative overflow-hidden flex flex-col lg:flex-row lg:items-center gap-4 rounded-3xl bg-white p-4 sm:p-5 pl-6 shadow-xs border transition-all duration-150 active:scale-[0.995] cursor-pointer ${
                  urgent
                    ? "border-rose-400 bg-rose-50/40 ring-2 ring-rose-500/15 hover:border-rose-500 hover:shadow-md"
                    : lockedByOther
                      ? "border-amber-300 bg-amber-50/30"
                      : lockedByMe
                        ? "border-sky-300 ring-2 ring-sky-500/15"
                        : order.status === "SHIPPED"
                          ? "border-emerald-200"
                          : "border-slate-200/90 hover:border-sky-400 hover:shadow-md"
                }`}
              >
                {/* Left Vertical Accent Stripe (Red when urgent, Store color otherwise) */}
                <div
                  className="absolute inset-y-0 left-0 w-2"
                  style={{ backgroundColor: urgent ? "#dc2626" : order.storeColor }}
                />

                {/* Column 1: Order # + Store + Urgent + Customer */}
                <div className="lg:w-72 shrink-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xl font-extrabold tracking-tight text-slate-950">
                      #{order.displayId}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: order.storeColor }}
                      />
                      {order.storeName}
                    </span>
                    {urgent && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-[11px] font-black uppercase text-white shadow-xs">
                        <Flame className="h-3 w-3" />
                        Urgent
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="text-sm font-bold text-slate-900">{order.customerName}</div>
                    <div className="text-xs font-medium text-slate-500">
                      {order.shippingAddress.postalCode} {order.shippingAddress.city} (
                      {order.shippingAddress.countryCode})
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-xs font-bold ${
                        urgent
                          ? "bg-rose-100 text-rose-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      {elapsed.label}
                    </span>
                    {order.urgentAlertSentAt && urgent && (
                      <span
                        title={`Email d'alerte envoyé le ${new Date(order.urgentAlertSentAt).toLocaleString("fr-FR")}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-100/70 px-2 py-0.5 text-[11px] font-semibold text-rose-700"
                      >
                        <Mail className="h-3 w-3" />
                        Alerte envoyée
                      </span>
                    )}
                  </div>
                </div>

                {/* Column 2: Items Preview + Shipping Method + Delivery Notes */}
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                      <Package className="h-3.5 w-3.5 text-slate-500" />
                      {progress.totalUnits} unité{progress.totalUnits > 1 ? "s" : ""} (
                      {order.items.length} ligne{order.items.length > 1 ? "s" : ""})
                    </span>
                    {order.shippingMethod && (
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700">
                        <Truck className="h-3.5 w-3.5" />
                        {order.shippingMethod}
                      </span>
                    )}
                  </div>

                  {order.items.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {order.items.slice(0, 3).map((item) => (
                        <span
                          key={item.id}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200/70 max-w-full"
                        >
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                              item.quantity > 1
                                ? "bg-amber-100 text-amber-900"
                                : "bg-slate-200/80 text-slate-700"
                            }`}
                          >
                            ×{item.quantity}
                          </span>
                          <span className="truncate max-w-[220px]">
                            {item.title}
                            {item.variantTitle ? ` · ${item.variantTitle}` : ""}
                          </span>
                        </span>
                      ))}
                      {order.items.length > 3 && (
                        <span className="inline-flex items-center rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500">
                          +{order.items.length - 3} autres
                        </span>
                      )}
                    </div>
                  )}

                  {order.deliveryNotes && (
                    <div className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 border border-amber-200/80">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span className="line-clamp-1">{order.deliveryNotes}</span>
                    </div>
                  )}
                </div>

                {/* Column 3: Lock / Progress / Action Button */}
                <div className="lg:w-60 shrink-0 flex flex-row lg:flex-col items-center lg:items-end justify-between gap-2.5 pt-3 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                  {order.status === "SHIPPED" ? (
                    <div className="flex flex-col items-start lg:items-end gap-1">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-800">
                        <CheckCircle2 className="h-4 w-4" />
                        Expédiée
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        {order.trackingNumber ?? "—"}
                      </span>
                    </div>
                  ) : (
                    <>
                      {progress.checkedUnits > 0 && (
                        <div className="w-36 lg:w-full space-y-1">
                          <div className="flex justify-between text-[11px] font-bold text-slate-500">
                            <span>Picking</span>
                            <span>
                              {progress.checkedUnits}/{progress.totalUnits}
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full ${
                                progress.isComplete ? "bg-emerald-500" : "bg-sky-500"
                              }`}
                              style={{ width: `${progress.percent}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {order.lockedBy ? (
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-bold ${
                              lockedByMe
                                ? "bg-sky-50 text-sky-800"
                                : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            <Lock className="h-3.5 w-3.5" />
                            {lockedByMe ? "En cours (vous)" : order.lockedBy.userName}
                          </span>
                          {allowForceUnlock && (
                            <button
                              type="button"
                              onClick={(e) => void handleForceUnlock(e, order.id)}
                              className="inline-flex items-center gap-1 rounded-xl bg-amber-200 px-2.5 py-1 text-xs font-bold text-amber-950 hover:bg-amber-300 cursor-pointer"
                            >
                              <Unlock className="h-3.5 w-3.5" />
                              Libérer
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          {hasReceiptPrinter && (
                            <button
                              type="button"
                              onClick={(e) => void handleQuickTicket(e, order)}
                              title="Imprimer le ticket de préparation 80 mm (sans prix)"
                              className="inline-flex items-center gap-1 rounded-2xl bg-amber-50 px-3 py-2.5 text-xs font-extrabold text-amber-900 border border-amber-200 hover:bg-amber-100 cursor-pointer transition"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              Ticket
                            </button>
                          )}
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-extrabold transition ${
                              urgent
                                ? "bg-rose-600 text-white shadow-sm shadow-rose-600/25 group-hover:bg-rose-500"
                                : "bg-slate-950 text-white group-hover:bg-sky-600"
                            }`}
                          >
                            <span>{urgent ? "Traiter en urgence" : "Préparer"}</span>
                            <ArrowRight className="h-4 w-4 group-hover:translate-x-0.5 transition" />
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
