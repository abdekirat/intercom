import { useCallback, useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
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

function formatElapsed(isoDate: string): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 60_000))
  if (diffMin < 1) return "À l'instant"
  if (diffMin < 60) return `Il y a ${diffMin} min`
  const hours = Math.floor(diffMin / 60)
  if (hours < 24) return `Il y a ${hours} h`
  return `Il y a ${Math.floor(hours / 24)} j`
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

  return (
    <div className="space-y-5">
      {/* Project / Store Selector Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedStoreId("ALL")}
          className={`flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition cursor-pointer ${
            selectedStoreId === "ALL"
              ? "bg-slate-950 text-white shadow-md"
              : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
          }`}
        >
          <span>Toutes mes boutiques</span>
          <span className="rounded-full bg-sky-500/20 px-2 py-0.5 text-xs font-extrabold text-sky-600">
            {stores.reduce((acc, s) => acc + (s.pendingCount ?? 0), 0)}
          </span>
        </button>

        {stores.map((store) => {
          const active = selectedStoreId === store.id
          return (
            <button
              key={store.id}
              type="button"
              onClick={() => setSelectedStoreId(store.id)}
              className={`flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-bold transition cursor-pointer ${
                active
                  ? "bg-slate-950 text-white shadow-md"
                  : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              <span
                className="h-3 w-3 rounded-full shrink-0"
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

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="inline-flex rounded-2xl bg-white p-1.5 ring-1 ring-slate-200">
          <button
            type="button"
            onClick={() => setStatusTab("OPEN")}
            className={`rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
              statusTab === "OPEN" ? "bg-sky-500 text-slate-950" : "text-slate-600"
            }`}
          >
            À préparer
          </button>
          <button
            type="button"
            onClick={() => setStatusTab("SHIPPED")}
            className={`rounded-xl px-4 py-2.5 text-sm font-bold transition cursor-pointer ${
              statusTab === "SHIPPED" ? "bg-emerald-500 text-white" : "text-slate-600"
            }`}
          >
            Expédiées
          </button>
        </div>

        <div className="flex items-center gap-2 flex-1 sm:max-w-md">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher #commande, client, SKU…"
              className="w-full h-12 rounded-2xl bg-white pl-11 pr-4 text-sm font-medium ring-1 ring-slate-200 outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setRefreshing(true)
              void loadOrders()
            }}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
            title="Actualiser"
          >
            <RefreshCw className={`h-5 w-5 ${refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Orders Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-48 animate-pulse rounded-3xl bg-white ring-1 ring-slate-200" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl bg-white p-12 text-center ring-1 ring-slate-200">
          <CheckCircle2 className="h-14 w-14 text-emerald-500 mb-3" />
          <h2 className="text-xl font-bold text-slate-900">
            {statusTab === "OPEN" ? "Aucune commande en attente" : "Aucune commande expédiée"}
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Les nouvelles commandes Medusa v2 apparaîtront ici instantanément.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {orders.map((order) => {
            const progress = getOrderPickingProgress(order)
            const lockedByOther =
              Boolean(order.lockedBy) && order.lockedBy?.userId !== user?.id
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
                className={`group relative flex flex-col justify-between rounded-3xl bg-white p-5 shadow-sm ring-2 transition active:scale-[0.99] cursor-pointer ${
                  lockedByOther
                    ? "ring-amber-300 bg-amber-50/40"
                    : order.status === "SHIPPED"
                      ? "ring-emerald-200"
                      : "ring-slate-200 hover:ring-sky-400 hover:shadow-md"
                }`}
              >
                <div>
                  {/* Header: Store pill + Elapsed */}
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold text-white"
                      style={{ backgroundColor: order.storeColor }}
                    >
                      {order.storeName}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      {formatElapsed(order.medusaCreatedAt)}
                    </span>
                  </div>

                  {/* Order # + Customer */}
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-2xl font-black tracking-tight text-slate-950">
                      #{order.displayId}
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                      <Package className="h-3.5 w-3.5" />
                      {progress.totalUnits} article{progress.totalUnits > 1 ? "s" : ""}
                    </span>
                  </div>

                  <p className="mt-1 text-base font-semibold text-slate-800">
                    {order.customerName}
                  </p>
                  <p className="text-sm text-slate-500">
                    {order.shippingAddress.postalCode} {order.shippingAddress.city} (
                    {order.shippingAddress.countryCode})
                  </p>

                  {order.shippingMethod && (
                    <div className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 bg-sky-50 rounded-lg px-2.5 py-1">
                      <Truck className="h-3.5 w-3.5" />
                      <span>{order.shippingMethod}</span>
                    </div>
                  )}

                  {order.deliveryNotes && (
                    <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-amber-50 p-2.5 text-xs font-medium text-amber-900 ring-1 ring-amber-200">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                      <span className="line-clamp-2">{order.deliveryNotes}</span>
                    </div>
                  )}
                </div>

                {/* Footer: Progress / Lock / Tracking */}
                <div className="mt-4 pt-3 border-t border-slate-100">
                  {order.status === "SHIPPED" ? (
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-700">
                      <span className="inline-flex items-center gap-1">
                        <CheckCircle2 className="h-4 w-4" />
                        Expédiée
                      </span>
                      <span className="font-mono">{order.trackingNumber ?? "—"}</span>
                    </div>
                  ) : order.lockedBy ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-800">
                        <Lock className="h-4 w-4 text-amber-600" />
                        En cours : {order.lockedBy.userName}
                      </span>
                      {allowForceUnlock && (
                        <button
                          type="button"
                          onClick={(e) => void handleForceUnlock(e, order.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-200 px-2.5 py-1 text-xs font-bold text-amber-950 hover:bg-amber-300 cursor-pointer"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          Libérer
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">
                        {progress.checkedUnits}/{progress.totalUnits} validé
                        {progress.checkedUnits > 1 ? "s" : ""}
                      </span>
                      <span className="text-sm font-bold text-sky-600 group-hover:translate-x-0.5 transition">
                        Préparer →
                      </span>
                    </div>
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
