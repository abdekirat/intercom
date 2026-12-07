import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Clock,
  Inbox,
  Lock,
  Package,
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

function formatElapsed(isoDate: string): { label: string; urgent: boolean } {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 60_000))
  if (diffMin < 1) return { label: "À l'instant", urgent: false }
  if (diffMin < 60) return { label: `Il y a ${diffMin} min`, urgent: false }
  const hours = Math.floor(diffMin / 60)
  if (hours < 24) return { label: `Il y a ${hours} h`, urgent: hours >= 3 }
  return { label: `Il y a ${Math.floor(hours / 24)} j`, urgent: true }
}

export function QueuePage() {
  const { user, stores, socket, refreshStores } = useApp()
  const navigate = useNavigate()

  const [selectedStoreId, setSelectedStoreId] = useState<string>("ALL")
  const [statusTab, setStatusTab] = useState<"OPEN" | "SHIPPED">("OPEN")
  const [search, setSearch] = useState("")
  const [orders, setOrders] = useState<PickerOrderDTO[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const loadOrders = useCallback(async () => {
    try {
      const res = await api.listOrders({
        storeId: selectedStoreId === "ALL" ? undefined : selectedStoreId,
        status: statusTab === "OPEN" ? "PENDING,PICKING,PACKED" : "SHIPPED",
        search: search.trim() || undefined,
      })
      setOrders(res.orders)
    } catch {
      // 401 is handled globally by AppContext; avoid flashing stale error states
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [selectedStoreId, statusTab, search])

  useEffect(() => {
    void loadOrders()
  }, [loadOrders])

  // Real-time Socket.IO queue updates
  useEffect(() => {
    if (!socket) return

    const upsertLocal = (incoming: PickerOrderDTO) => {
      if (selectedStoreId !== "ALL" && incoming.storeId !== selectedStoreId) return
      const matchesTab =
        statusTab === "OPEN"
          ? incoming.status === "PENDING" ||
            incoming.status === "PICKING" ||
            incoming.status === "PACKED"
          : incoming.status === "SHIPPED"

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
    socket.on("order:locked", onLocked)
    socket.on("order:unlocked", onUnlocked)

    return () => {
      socket.off("order:created", onCreated)
      socket.off("order:updated", onUpdated)
      socket.off("order:shipped", onShipped)
      socket.off("order:locked", onLocked)
      socket.off("order:unlocked", onUnlocked)
    }
  }, [socket, selectedStoreId, statusTab, refreshStores])

  const handleForceUnlock = async (e: React.MouseEvent, orderId: string) => {
    e.stopPropagation()
    await api.unlockOrder(orderId)
  }

  const totalPendingAll = stores.reduce((acc, s) => acc + (s.pendingCount ?? 0), 0)
  const inProgressCount = orders.filter((o) => Boolean(o.lockedBy) && o.status !== "SHIPPED").length
  const totalUnitsInView = orders.reduce(
    (acc, o) => acc + getOrderPickingProgress(o).totalUnits,
    0
  )

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-xs border border-slate-200/80">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
            <Inbox className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-500">Commandes en file</div>
            <div className="text-2xl font-extrabold tracking-tight text-slate-950">
              {totalPendingAll}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-xs border border-slate-200/80">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-500">En cours de préparation</div>
            <div className="text-2xl font-extrabold tracking-tight text-slate-950">
              {inProgressCount}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4 rounded-2xl bg-white p-4 shadow-xs border border-slate-200/80">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-slate-500">
              {statusTab === "OPEN" ? "Articles à préparer" : "Articles expédiés"}
            </div>
            <div className="text-2xl font-extrabold tracking-tight text-slate-950">
              {totalUnitsInView}
            </div>
          </div>
        </div>
      </div>

      {/* Project / Store Switcher + Controls */}
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedStoreId("ALL")}
            className={`flex items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
              selectedStoreId === "ALL"
                ? "bg-slate-950 text-white shadow-sm"
                : "bg-white text-slate-700 border border-slate-200/80 hover:border-slate-300 hover:bg-slate-50"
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
                    : "bg-white text-slate-700 border border-slate-200/80 hover:border-slate-300 hover:bg-slate-50"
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

      {/* Orders Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-56 animate-pulse rounded-3xl bg-white border border-slate-200/80"
            />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl bg-white p-14 text-center border border-slate-200/80 shadow-xs">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-4">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-950">
            {statusTab === "OPEN" ? "Tout est préparé !" : "Aucune commande expédiée"}
          </h2>
          <p className="mt-1.5 max-w-sm text-sm text-slate-500">
            Les nouvelles commandes Medusa v2 apparaîtront ici automatiquement avec une alerte sonore.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {orders.map((order) => {
            const progress = getOrderPickingProgress(order)
            const elapsed = formatElapsed(order.medusaCreatedAt)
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
                className={`group relative overflow-hidden flex flex-col justify-between rounded-3xl bg-white shadow-xs border transition-all duration-150 active:scale-[0.99] cursor-pointer ${
                  lockedByOther
                    ? "border-amber-300 bg-amber-50/30"
                    : lockedByMe
                      ? "border-sky-300 ring-2 ring-sky-500/15"
                      : order.status === "SHIPPED"
                        ? "border-emerald-200"
                        : "border-slate-200/90 hover:border-sky-400 hover:shadow-md hover:-translate-y-0.5"
                }`}
              >
                {/* Store Accent Bar */}
                <div className="h-1.5 w-full" style={{ backgroundColor: order.storeColor }} />

                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    {/* Header: Store pill + Elapsed */}
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: order.storeColor }}
                        />
                        {order.storeName}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          elapsed.urgent && order.status !== "SHIPPED"
                            ? "bg-amber-100 text-amber-800"
                            : "text-slate-500"
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        {elapsed.label}
                      </span>
                    </div>

                    {/* Order # + Units Badge */}
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-2xl font-extrabold tracking-tight text-slate-950">
                        #{order.displayId}
                      </h3>
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                        <Package className="h-3.5 w-3.5 text-slate-500" />
                        {progress.totalUnits} unité{progress.totalUnits > 1 ? "s" : ""}
                      </span>
                    </div>

                    <div className="mt-1.5">
                      <p className="text-sm font-bold text-slate-900">{order.customerName}</p>
                      <p className="text-xs font-medium text-slate-500">
                        {order.shippingAddress.postalCode} {order.shippingAddress.city} (
                        {order.shippingAddress.countryCode})
                      </p>
                    </div>

                    {/* Item Preview Chips */}
                    {order.items.length > 0 && (
                      <div className="mt-3 space-y-1 rounded-2xl bg-slate-50 p-2.5 border border-slate-100">
                        {order.items.slice(0, 2).map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate font-medium text-slate-700">
                              {item.title}
                              {item.variantTitle ? ` · ${item.variantTitle}` : ""}
                            </span>
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                                item.quantity > 1
                                  ? "bg-amber-100 text-amber-900"
                                  : "bg-slate-200/80 text-slate-700"
                              }`}
                            >
                              ×{item.quantity}
                            </span>
                          </div>
                        ))}
                        {order.items.length > 2 && (
                          <div className="text-[11px] font-semibold text-slate-400">
                            +{order.items.length - 2} autre
                            {order.items.length - 2 > 1 ? "s" : ""} ligne
                            {order.items.length - 2 > 1 ? "s" : ""}
                          </div>
                        )}
                      </div>
                    )}

                    {order.shippingMethod && (
                      <div className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 bg-sky-50 rounded-lg px-2.5 py-1">
                        <Truck className="h-3.5 w-3.5" />
                        <span>{order.shippingMethod}</span>
                      </div>
                    )}

                    {order.deliveryNotes && (
                      <div className="mt-2.5 flex items-start gap-2 rounded-xl bg-amber-50 p-2.5 text-xs font-semibold text-amber-900 border border-amber-200/80">
                        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                        <span className="line-clamp-2">{order.deliveryNotes}</span>
                      </div>
                    )}
                  </div>

                  {/* Footer: Progress / Lock / CTA */}
                  <div className="mt-4 pt-3.5 border-t border-slate-100 space-y-2.5">
                    {order.status !== "SHIPPED" && progress.checkedUnits > 0 && (
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full transition-all ${
                            progress.isComplete ? "bg-emerald-500" : "bg-sky-500"
                          }`}
                          style={{ width: `${progress.percent}%` }}
                        />
                      </div>
                    )}

                    {order.status === "SHIPPED" ? (
                      <div className="flex items-center justify-between text-xs font-bold text-emerald-700">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4" />
                          Expédiée
                        </span>
                        <span className="font-mono text-slate-600">
                          {order.trackingNumber ?? "—"}
                        </span>
                      </div>
                    ) : order.lockedBy ? (
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-bold ${
                            lockedByMe ? "text-sky-700" : "text-amber-800"
                          }`}
                        >
                          <Lock className="h-3.5 w-3.5" />
                          {lockedByMe ? "Votre préparation en cours" : `En cours : ${order.lockedBy.userName}`}
                        </span>
                        {allowForceUnlock ? (
                          <button
                            type="button"
                            onClick={(e) => void handleForceUnlock(e, order.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-200 px-2.5 py-1 text-xs font-bold text-amber-950 hover:bg-amber-300 cursor-pointer"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            Libérer
                          </button>
                        ) : (
                          lockedByMe && (
                            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-sky-600">
                              Reprendre <ArrowRight className="h-3.5 w-3.5" />
                            </span>
                          )
                        )}
                      </div>
                    ) : (
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-400">
                          Prête à préparer
                        </span>
                        <span className="inline-flex items-center gap-1 text-sm font-extrabold text-sky-600 group-hover:translate-x-0.5 transition">
                          Préparer <ArrowRight className="h-4 w-4" />
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
