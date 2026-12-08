import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Lock,
  MapPin,
  Minus,
  Package,
  Phone,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Scale,
  Tag,
  Truck,
  Unlock,
} from "lucide-react"
import {
  canForceUnlock,
  getOrderPickingProgress,
  type PickerOrderDTO,
  type PickerOrderItemDTO,
  type PrintJobSummaryDTO,
} from "@intercom/shared"
import { ProductLabelPrintModal } from "../components/ProductLabelPrintModal"
import { useApp } from "../context/AppContext"
import { api, ApiError, getLabelPdfUrl } from "../lib/api"

function playTone(ok: boolean): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const ctx = new AudioCtx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = ok ? "sine" : "sawtooth"
    osc.frequency.value = ok ? 880 : 220
    gain.gain.value = 0.08
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + (ok ? 0.11 : 0.25))
  } catch {
    // Ignore browser audio restrictions
  }
}

export function PickingPage() {
  const { orderId } = useParams<{ orderId: string }>()
  const navigate = useNavigate()
  const { user, printers, activePrinterId, socket } = useApp()

  const [order, setOrder] = useState<PickerOrderDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [lockConflict, setLockConflict] = useState<string | null>(null)
  const [weightGrams, setWeightGrams] = useState<number>(500)
  const [scanInput, setScanInput] = useState("")
  const [toast, setToast] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null)
  const [shipping, setShipping] = useState(false)
  const [lastPrintJob, setLastPrintJob] = useState<PrintJobSummaryDTO | null>(null)
  const [labelModalItem, setLabelModalItem] = useState<PickerOrderItemDTO | null>(null)

  const hidBufferRef = useRef("")
  const hidLastKeyAtRef = useRef(0)

  const showToast = useCallback((kind: "ok" | "err" | "warn", text: string) => {
    setToast({ kind, text })
    window.setTimeout(() => {
      setToast((current) => (current?.text === text ? null : current))
    }, 4000)
  }, [])

  // Load order & acquire anti-duplicate picking lock
  useEffect(() => {
    if (!orderId) return
    let active = true
    setLoading(true)
    setLoadError(null)
    setLockConflict(null)

    api
      .getOrder(orderId)
      .then(async (res) => {
        if (!active) return
        setOrder(res.order)
        setWeightGrams(res.order.finalWeightGrams ?? res.order.estimatedWeightGrams)

        if (res.order.status !== "SHIPPED" && res.order.status !== "CANCELED") {
          try {
            const locked = await api.lockOrder(orderId)
            if (active) setOrder(locked.order)
          } catch (err) {
            if (active && err instanceof ApiError && err.status === 409) {
              setLockConflict(err.message)
            }
          }
        }
      })
      .catch((err) => {
        if (!active) return
        // 401 is handled globally by AppContext (auto-redirects to LoginPage)
        if (err instanceof ApiError && err.status === 401) return
        setLoadError(err instanceof ApiError ? err.message : "Commande introuvable")
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [orderId])

  // Real-time order & print status sync
  useEffect(() => {
    if (!socket || !orderId) return

    const onUpdated = ({ order: updated }: { order: PickerOrderDTO }) => {
      if (updated.id === orderId) setOrder(updated)
    }
    const onShipped = ({ order: shipped }: { order: PickerOrderDTO }) => {
      if (shipped.id === orderId) setOrder(shipped)
    }
    const onPrintStatus = (payload: {
      jobId: string
      status: PrintJobSummaryDTO["status"]
      errorMessage?: string | null
    }) => {
      setLastPrintJob((prev) =>
        prev && prev.id === payload.jobId
          ? { ...prev, status: payload.status, errorMessage: payload.errorMessage ?? null }
          : prev
      )
    }

    socket.on("order:updated", onUpdated)
    socket.on("order:shipped", onShipped)
    socket.on("print:status", onPrintStatus)
    return () => {
      socket.off("order:updated", onUpdated)
      socket.off("order:shipped", onShipped)
      socket.off("print:status", onPrintStatus)
    }
  }, [socket, orderId])

  const submitScan = useCallback(
    async (code: string) => {
      if (!orderId || !code.trim()) return
      try {
        const res = await api.scanBarcode(orderId, code.trim())
        setOrder(res.order)
        playTone(true)
        showToast("ok", `Scanné : ${res.matchedTitle}`)
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return
        playTone(false)
        showToast("err", err instanceof ApiError ? err.message : "Scan refusé")
      }
    },
    [orderId, showToast]
  )

  // Bluetooth HID Barcode Scanner listener (fast keystrokes ending with Enter)
  useEffect(() => {
    if (!order || order.status === "SHIPPED" || lockConflict) return

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")
      ) {
        return
      }

      const now = Date.now()
      if (now - hidLastKeyAtRef.current > 120) {
        hidBufferRef.current = ""
      }
      hidLastKeyAtRef.current = now

      if (e.key === "Enter") {
        const scanned = hidBufferRef.current.trim()
        hidBufferRef.current = ""
        if (scanned.length >= 3) {
          void submitScan(scanned)
        }
        return
      }

      if (e.key.length === 1) {
        hidBufferRef.current += e.key
      }
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [order, lockConflict, submitScan])

  const handleSetItemChecked = async (itemId: string, nextQty: number) => {
    if (!order || lockConflict) return
    try {
      const res = await api.checkOrderItem(order.id, itemId, nextQty)
      setOrder(res.order)
      playTone(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return
      playTone(false)
      showToast("err", err instanceof ApiError ? err.message : "Action refusée")
    }
  }

  const handleManualScanSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!scanInput.trim()) return
    void submitScan(scanInput)
    setScanInput("")
  }

  const handleReleaseAndBack = async () => {
    if (order && order.lockedBy?.userId === user?.id) {
      await api.unlockOrder(order.id).catch(() => {})
    }
    navigate("/")
  }

  const handleForceTakeover = async () => {
    if (!order) return
    await api.unlockOrder(order.id)
    const locked = await api.lockOrder(order.id)
    setOrder(locked.order)
    setLockConflict(null)
    showToast("ok", "Commande reprise sur votre poste")
  }

  const handleShipAndPrint = async () => {
    if (!order) return
    if (!activePrinterId) {
      showToast("err", "Aucune imprimante Dymo configurée. Ajoutez-en une dans Imprimantes.")
      return
    }
    setShipping(true)
    try {
      const res = await api.shipOrder(order.id, activePrinterId, weightGrams)
      setOrder(res.order)
      setLastPrintJob(res.printJob)
      playTone(true)
      if (res.medusaSyncWarning) {
        showToast("warn", res.medusaSyncWarning)
      } else {
        showToast("ok", `Étiquette Colissimo ${res.order.trackingNumber} envoyée à la Dymo !`)
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return
      playTone(false)
      showToast("err", err instanceof ApiError ? err.message : "Erreur lors de l'impression")
    } finally {
      setShipping(false)
    }
  }

  const handleReprint = async () => {
    if (!order || !activePrinterId) return
    try {
      const res = await api.reprintOrder(order.id, activePrinterId)
      setLastPrintJob(res.printJob)
      showToast("ok", "Réimpression lancée sur la Dymo")
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return
      showToast("err", err instanceof ApiError ? err.message : "Erreur de réimpression")
    }
  }

  const handlePrintReceipt = async () => {
    if (!order) return
    try {
      await api.printOrderReceipt(order.id, { widthMm: 80, copies: 1 })
      playTone(true)
      showToast("ok", `Ticket de préparation 80mm #${order.displayId} envoyé à l'imprimante caisse !`)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return
      playTone(false)
      showToast("err", err instanceof ApiError ? err.message : "Échec impression ticket caisse")
    }
  }

  const handlePrintA4 = async (type: "DELIVERY_NOTE" | "INVOICE") => {
    if (!order) return
    try {
      await api.printOrderA4(order.id, { type, copies: 1 })
      playTone(true)
      showToast(
        "ok",
        `${type === "INVOICE" ? "Facture A4" : "Bon de livraison A4"} #${order.displayId} envoyé sur Epson A4 !`
      )
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return
      playTone(false)
      showToast("err", err instanceof ApiError ? err.message : "Échec impression A4")
    }
  }

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 h-72 animate-pulse rounded-3xl bg-white border border-slate-200/80" />
        <div className="lg:col-span-8 space-y-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-3xl bg-white border border-slate-200/80"
            />
          ))}
        </div>
      </div>
    )
  }

  if (!order) {
    return (
      <div className="rounded-3xl bg-white p-12 text-center border border-slate-200/80 shadow-xs">
        <p className="text-lg font-extrabold text-slate-950">
          {loadError ?? "Commande introuvable"}
        </p>
        <button
          type="button"
          onClick={() => navigate("/")}
          className="mt-4 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-bold text-white cursor-pointer"
        >
          Retour à la file
        </button>
      </div>
    )
  }

  const progress = getOrderPickingProgress(order)
  const activePrinter = printers.find((p) => p.id === activePrinterId)
  const storeRole = user?.memberships.find((m) => m.storeId === order.storeId)?.role
  const canTakeover = Boolean(lockConflict && user && canForceUnlock(user.globalRole, storeRole))
  const isReadOnly = order.status === "SHIPPED" || order.status === "CANCELED" || Boolean(lockConflict)

  return (
    <div className="pb-32 space-y-5">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`animate-slide-down fixed top-20 right-4 z-50 max-w-md rounded-2xl px-5 py-3.5 text-sm font-bold shadow-xl ${
            toast.kind === "ok"
              ? "bg-emerald-600 text-white"
              : toast.kind === "warn"
                ? "bg-amber-500 text-slate-950"
                : "bg-rose-600 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Top Back & Identity Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => void handleReleaseAndBack()}
          className="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-bold text-slate-800 border border-slate-200/90 shadow-xs hover:bg-slate-50 cursor-pointer transition"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{order.lockedBy?.userId === user?.id ? "Libérer & Retour" : "Retour à la file"}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handlePrintReceipt()}
            title="Imprimer le ticket de préparation sur l'imprimante de caisse thermique (sans prix)"
            className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3.5 py-1.5 text-xs font-extrabold text-amber-900 border border-amber-200 hover:bg-amber-100 cursor-pointer transition"
          >
            <Receipt className="h-3.5 w-3.5" />
            Ticket 80mm
          </button>
          <button
            type="button"
            onClick={() => void handlePrintA4("DELIVERY_NOTE")}
            title="Imprimer le bon de livraison A4 sur Epson ET-2710"
            className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-slate-700 border border-slate-200 hover:bg-slate-50 cursor-pointer transition"
          >
            <FileText className="h-3.5 w-3.5" />
            Bon A4
          </button>
          {Boolean(user && canForceUnlock(user.globalRole, storeRole)) && (
            <button
              type="button"
              onClick={() => void handlePrintA4("INVOICE")}
              title="Imprimer la facture A4 (Admin / Responsable)"
              className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3.5 py-1.5 text-xs font-extrabold text-sky-800 border border-sky-200 hover:bg-sky-100 cursor-pointer transition"
            >
              <Printer className="h-3.5 w-3.5" />
              Facture A4
            </button>
          )}
          <span className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 border border-slate-200/80 shadow-xs">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: order.storeColor }}
            />
            {order.storeName}
          </span>
          <span className="rounded-full bg-slate-950 px-4 py-1.5 text-xs font-extrabold text-white shadow-xs">
            Commande #{order.displayId}
          </span>
        </div>
      </div>

      {/* Anti-Duplicate Lock Conflict Banner */}
      {lockConflict && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-amber-50 p-5 text-amber-950 border-2 border-amber-300">
          <div className="flex items-center gap-3">
            <Lock className="h-7 w-7 text-amber-600 shrink-0" />
            <div>
              <p className="text-base font-extrabold">{lockConflict}</p>
              <p className="text-sm text-amber-900">
                Lecture seule activée pour éviter une double expédition.
              </p>
            </div>
          </div>
          {canTakeover && (
            <button
              type="button"
              onClick={() => void handleForceTakeover()}
              className="inline-flex items-center gap-2 rounded-2xl bg-amber-950 px-5 py-3 text-sm font-bold text-white cursor-pointer"
            >
              <Unlock className="h-4 w-4" />
              Forcer la reprise
            </button>
          )}
        </div>
      )}

      {/* Shipped Confirmation Banner */}
      {order.status === "SHIPPED" && (
        <div className="rounded-3xl bg-gradient-to-r from-emerald-600 to-teal-600 p-6 text-white shadow-lg shadow-emerald-600/20">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15">
                <CheckCircle2 className="h-8 w-8 text-white" />
              </div>
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold">
                  Commande expédiée & étiquette générée
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-emerald-100 text-sm">
                  <span>Suivi Colissimo :</span>
                  <span className="font-mono font-bold text-white bg-black/15 rounded-lg px-2 py-0.5">
                    {order.trackingNumber ?? "—"}
                  </span>
                  {order.trackingNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(order.trackingNumber!)
                        showToast("ok", "Numéro de suivi copié")
                      }}
                      className="rounded-lg bg-white/15 p-1 hover:bg-white/25 cursor-pointer"
                      title="Copier le numéro de suivi"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                {lastPrintJob && (
                  <p className="mt-1 text-xs font-semibold text-emerald-100">
                    Impression ({lastPrintJob.printerName}) :{" "}
                    <span className="uppercase">{lastPrintJob.status}</span>
                    {lastPrintJob.errorMessage ? ` — ${lastPrintJob.errorMessage}` : ""}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {order.hasLabelPdf && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleReprint()}
                    className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-sm font-extrabold text-emerald-950 shadow-sm cursor-pointer hover:bg-emerald-50 transition"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Réimprimer sur Dymo
                  </button>
                  <a
                    href={getLabelPdfUrl(order.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 rounded-2xl bg-white/15 px-4 py-3 text-sm font-bold text-white hover:bg-white/25 transition"
                  >
                    <ExternalLink className="h-4 w-4" />
                    PDF 10×15
                  </a>
                </>
              )}
              <button
                type="button"
                onClick={() => navigate("/")}
                className="rounded-2xl bg-slate-950 px-5 py-3 text-sm font-bold text-white hover:bg-slate-900 cursor-pointer transition"
              >
                Commande suivante →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2-Column Warehouse Workspace (Landscape Tablet / Desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sidebar: Recipient, Notes, Progress, Scanner */}
        <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
          {/* Progress Card */}
          <div className="rounded-3xl bg-white p-5 border border-slate-200/80 shadow-xs">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Avancement picking
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                  progress.isComplete
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-sky-100 text-sky-800"
                }`}
              >
                {progress.percent}%
              </span>
            </div>
            <div className="text-2xl font-extrabold text-slate-950">
              {progress.checkedUnits} / {progress.totalUnits}{" "}
              <span className="text-sm font-semibold text-slate-500">
                unité{progress.totalUnits > 1 ? "s" : ""} validée
                {progress.checkedUnits > 1 ? "s" : ""}
              </span>
            </div>
            <div className="mt-3 h-3 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  progress.isComplete ? "bg-emerald-500" : "bg-sky-500"
                }`}
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>

          {/* Recipient & Shipping Card (ZERO PRICES) */}
          <div className="rounded-3xl bg-white p-5 border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              <MapPin className="h-3.5 w-3.5 text-sky-600" />
              <span>Destinataire</span>
            </div>
            <div>
              <div className="text-lg font-extrabold text-slate-950">{order.customerName}</div>
              {order.shippingAddress.company && (
                <div className="text-sm font-semibold text-slate-700">
                  {order.shippingAddress.company}
                </div>
              )}
              <div className="mt-1 text-sm text-slate-600 leading-relaxed">
                <div>{order.shippingAddress.address1}</div>
                {order.shippingAddress.address2 && <div>{order.shippingAddress.address2}</div>}
                <div className="font-bold text-slate-900">
                  {order.shippingAddress.postalCode} {order.shippingAddress.city} (
                  {order.shippingAddress.countryCode})
                </div>
              </div>
              {order.shippingAddress.phone && (
                <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                  <Phone className="h-3.5 w-3.5" />
                  <span>{order.shippingAddress.phone}</span>
                </div>
              )}
            </div>

            {order.shippingMethod && (
              <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-xs font-bold text-sky-700">
                <Truck className="h-4 w-4 shrink-0" />
                <span>{order.shippingMethod}</span>
              </div>
            )}

            {order.deliveryNotes && (
              <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 p-3.5 text-xs font-semibold text-amber-950 border border-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <div className="text-[11px] font-extrabold uppercase text-amber-700">
                    Note de livraison
                  </div>
                  <p className="mt-0.5 leading-relaxed">{order.deliveryNotes}</p>
                </div>
              </div>
            )}
          </div>

          {/* Barcode / SKU Scanner */}
          <div className="rounded-3xl bg-white p-5 border border-slate-200/80 shadow-xs">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              <Barcode className="h-4 w-4 text-sky-600" />
              <span>Douchette Bluetooth / SKU</span>
            </div>
            <form onSubmit={handleManualScanSubmit} className="flex gap-2">
              <input
                type="text"
                disabled={isReadOnly}
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="Scanner ou saisir un SKU…"
                className="flex-1 h-11 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-xs font-mono outline-none focus:bg-white focus:border-sky-500 disabled:opacity-50 transition"
              />
              <button
                type="submit"
                disabled={isReadOnly || !scanInput.trim()}
                className="h-11 rounded-xl bg-slate-950 px-4 text-xs font-bold text-white disabled:opacity-35 cursor-pointer"
              >
                OK
              </button>
            </form>
          </div>
        </div>

        {/* Right Main Area: Tactile Checklist */}
        <div className="lg:col-span-8 space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-base font-extrabold text-slate-900">
              Checklist articles ({order.items.length} ligne{order.items.length > 1 ? "s" : ""})
            </h2>
            {!progress.isComplete && order.items.length > 0 && (
              <span className="text-xs font-semibold text-slate-500">
                Validez 100 % des articles pour débloquer l'étiquette
              </span>
            )}
          </div>

          {order.items.length === 0 ? (
            <div className="rounded-3xl bg-white p-10 text-center border border-slate-200/80">
              <Package className="h-10 w-10 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-700">
                Aucun article synchronisé pour cette commande.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Allez dans Projets → Synchroniser si la commande vient d'être importée.
              </p>
            </div>
          ) : (
            order.items.map((item) => {
              const done = item.checkedQuantity >= item.quantity
              const multiQty = item.quantity > 1

              return (
                <div
                  key={item.id}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl p-4 sm:p-5 transition-all border-2 ${
                    done
                      ? "bg-emerald-50/60 border-emerald-400/80 shadow-xs"
                      : multiQty
                        ? "bg-white border-amber-300 shadow-xs"
                        : "bg-white border-slate-200/90 shadow-xs hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center gap-4 min-w-0">
                    {item.thumbnail ? (
                      <img
                        src={item.thumbnail}
                        alt={item.title}
                        className="h-20 w-20 rounded-2xl object-cover border border-slate-200/80 shrink-0 bg-slate-50"
                      />
                    ) : (
                      <div
                        className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl ${
                          done ? "bg-emerald-100 text-emerald-600" : "bg-slate-100 text-slate-400"
                        }`}
                      >
                        {done ? <Check className="h-9 w-9" /> : <Package className="h-9 w-9" />}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3
                          className={`text-base sm:text-lg font-extrabold leading-snug ${
                            done ? "text-emerald-950 line-through decoration-2" : "text-slate-950"
                          }`}
                        >
                          {item.title}
                        </h3>
                        {multiQty && !done && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/90 px-2.5 py-0.5 text-[11px] font-black uppercase text-slate-950">
                            ×{item.quantity} à vérifier
                          </span>
                        )}
                      </div>

                      {item.variantTitle && (
                        <p className="mt-1 text-sm font-semibold text-slate-600">
                          {item.variantTitle}
                        </p>
                      )}

                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-slate-500">
                        {item.sku && (
                          <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                            SKU: {item.sku}
                          </span>
                        )}
                        {item.barcode && (
                          <span className="rounded-lg bg-slate-100 px-2 py-0.5">
                            EAN: {item.barcode}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setLabelModalItem(item)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-0.5 font-sans text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer transition"
                        >
                          <Tag className="h-3 w-3" />
                          Étiquette produit
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Tactile Controls */}
                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                    <div
                      className={`flex flex-col items-center justify-center rounded-2xl px-3.5 py-2 min-w-[76px] ${
                        done
                          ? "bg-emerald-600 text-white"
                          : multiQty
                            ? "bg-amber-50 text-amber-950 border-2 border-amber-300"
                            : "bg-slate-100 text-slate-900"
                      }`}
                    >
                      <span className="text-[10px] font-bold uppercase opacity-70">Qté</span>
                      <span className="text-xl font-black leading-none mt-0.5">
                        {item.checkedQuantity}/{item.quantity}
                      </span>
                    </div>

                    {multiQty ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isReadOnly || item.checkedQuantity <= 0}
                          onClick={() => void handleSetItemChecked(item.id, item.checkedQuantity - 1)}
                          className="flex h-13 w-13 items-center justify-center rounded-2xl bg-slate-100 text-slate-900 hover:bg-slate-200 disabled:opacity-35 active:scale-95 transition cursor-pointer"
                          aria-label="Retirer 1"
                        >
                          <Minus className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          disabled={isReadOnly || done}
                          onClick={() => void handleSetItemChecked(item.id, item.checkedQuantity + 1)}
                          className="flex h-13 w-13 items-center justify-center rounded-2xl bg-sky-500 text-white hover:bg-sky-600 disabled:opacity-35 active:scale-95 transition cursor-pointer"
                          aria-label="Ajouter 1"
                        >
                          <Plus className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          disabled={isReadOnly}
                          onClick={() =>
                            void handleSetItemChecked(item.id, done ? 0 : item.quantity)
                          }
                          className={`flex h-13 items-center gap-1.5 rounded-2xl px-4 text-xs sm:text-sm font-extrabold active:scale-95 transition cursor-pointer disabled:opacity-40 ${
                            done
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-950 text-white hover:bg-slate-800"
                          }`}
                        >
                          <Check className="h-4 w-4" />
                          <span>{done ? "Validé" : `Tout`}</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => void handleSetItemChecked(item.id, done ? 0 : 1)}
                        className={`flex h-14 min-w-[136px] items-center justify-center gap-2 rounded-2xl px-5 text-sm sm:text-base font-extrabold active:scale-95 transition cursor-pointer disabled:opacity-40 ${
                          done
                            ? "bg-emerald-600 text-white shadow-sm"
                            : "bg-slate-950 text-white hover:bg-sky-600"
                        }`}
                      >
                        <Check className="h-5 w-5" />
                        <span>{done ? "Validé" : "Cocher"}</span>
                      </button>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Product Label Print Modal (Primera LX610e) */}
      {labelModalItem && (
        <ProductLabelPrintModal
          item={labelModalItem}
          printers={printers}
          onClose={() => setLabelModalItem(null)}
          onPrinted={(msg) => {
            playTone(true)
            showToast("ok", msg)
          }}
        />
      )}

      {/* Sticky Bottom Thumb-Zone Action Bar */}
      {order.status !== "SHIPPED" && order.status !== "CANCELED" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 backdrop-blur-md shadow-[0_-10px_30px_rgba(15,23,42,0.08)]">
          <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 px-4 sm:px-6 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Tactile Weight Stepper */}
              <div className="flex items-center gap-1.5 rounded-2xl bg-slate-100 p-1.5">
                <Scale className="h-4 w-4 text-slate-500 ml-2" />
                <button
                  type="button"
                  onClick={() => setWeightGrams((w) => Math.max(50, w - 100))}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-700 font-bold hover:bg-slate-200 cursor-pointer shadow-2xs"
                  aria-label="Retirer 100g"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <input
                  type="number"
                  min={50}
                  max={30000}
                  step={50}
                  value={weightGrams}
                  onChange={(e) => setWeightGrams(Math.max(50, Number(e.target.value) || 500))}
                  className="w-20 h-9 rounded-xl bg-white px-2 text-center text-sm font-extrabold text-slate-950 border border-slate-200 outline-none focus:border-sky-500"
                />
                <span className="text-xs font-bold text-slate-500 pr-1">g</span>
                <button
                  type="button"
                  onClick={() => setWeightGrams((w) => Math.min(30000, w + 100))}
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-700 font-bold hover:bg-slate-200 cursor-pointer shadow-2xs"
                  aria-label="Ajouter 100g"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* Active Dymo Badge */}
              <div className="flex items-center gap-2 rounded-2xl bg-slate-100 px-3.5 py-2.5 text-xs font-bold text-slate-700">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    activePrinter?.status === "ONLINE" ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                <Printer className="h-4 w-4 text-slate-500" />
                <span>{activePrinter?.name ?? "Aucune imprimante"}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={!progress.isComplete || isReadOnly || shipping || !activePrinterId}
              onClick={() => void handleShipAndPrint()}
              className={`flex h-14 items-center justify-center gap-2.5 rounded-2xl px-7 text-sm sm:text-base font-extrabold transition cursor-pointer ${
                progress.isComplete && !isReadOnly
                  ? "bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg shadow-emerald-600/25 hover:from-emerald-500 hover:to-teal-500 active:scale-[0.98]"
                  : "bg-slate-200 text-slate-400 cursor-not-allowed"
              }`}
            >
              <Printer className="h-5 w-5" />
              <span>
                {shipping
                  ? "Génération & Impression…"
                  : progress.isComplete
                    ? "Valider et imprimer l'étiquette Colissimo"
                    : `Cochez tous les articles (${progress.checkedUnits}/${progress.totalUnits})`}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
