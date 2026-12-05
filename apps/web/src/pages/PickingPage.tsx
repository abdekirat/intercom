import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Check,
  CheckCircle2,
  ExternalLink,
  Lock,
  Minus,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Scale,
  Unlock,
} from "lucide-react"
import {
  canForceUnlock,
  getOrderPickingProgress,
  type PickerOrderDTO,
  type PrintJobSummaryDTO,
} from "@intercom/shared"
import { useApp } from "../context/AppContext"
import { api, ApiError, getLabelPdfUrl } from "../lib/api"

function playTone(ok: boolean): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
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
  const [lockConflict, setLockConflict] = useState<string | null>(null)
  const [weightGrams, setWeightGrams] = useState<number>(500)
  const [scanInput, setScanInput] = useState("")
  const [toast, setToast] = useState<{ kind: "ok" | "err" | "warn"; text: string } | null>(null)
  const [shipping, setShipping] = useState(false)
  const [lastPrintJob, setLastPrintJob] = useState<PrintJobSummaryDTO | null>(null)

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
        if (active) {
          showToast("err", err instanceof ApiError ? err.message : "Commande introuvable")
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [orderId, showToast])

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
      showToast("err", err instanceof ApiError ? err.message : "Erreur de réimpression")
    }
  }

  if (loading) {
    return <div className="h-96 animate-pulse rounded-3xl bg-white ring-1 ring-slate-200" />
  }

  if (!order) {
    return (
      <div className="rounded-3xl bg-white p-10 text-center ring-1 ring-slate-200">
        <p className="text-lg font-bold text-slate-900">Commande introuvable</p>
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
    <div className="pb-36 space-y-5">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-20 right-4 z-50 max-w-md rounded-2xl px-5 py-3.5 text-sm font-bold shadow-xl ${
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

      {/* Top Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => void handleReleaseAndBack()}
          className="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm font-bold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
        >
          <ArrowLeft className="h-5 w-5" />
          <span>{order.lockedBy?.userId === user?.id ? "Libérer & Retour" : "Retour à la file"}</span>
        </button>

        <div className="flex items-center gap-2">
          <span
            className="rounded-full px-3.5 py-1.5 text-xs font-bold text-white"
            style={{ backgroundColor: order.storeColor }}
          >
            {order.storeName}
          </span>
          <span className="rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white">
            Commande #{order.displayId}
          </span>
        </div>
      </div>

      {/* Anti-Duplicate Lock Conflict Banner */}
      {lockConflict && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-amber-100 p-5 text-amber-950 ring-2 ring-amber-400">
          <div className="flex items-center gap-3">
            <Lock className="h-7 w-7 text-amber-700 shrink-0" />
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
              Forcer la reprise (Responsable)
            </button>
          )}
        </div>
      )}

      {/* Shipped Confirmation Banner */}
      {order.status === "SHIPPED" && (
        <div className="rounded-3xl bg-emerald-600 p-6 text-white shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <CheckCircle2 className="h-12 w-12 shrink-0 text-emerald-100" />
              <div>
                <h2 className="text-2xl font-black">Commande expédiée & étiquette prête</h2>
                <p className="mt-1 text-emerald-100 font-mono text-base">
                  Suivi Colissimo : <strong>{order.trackingNumber ?? "—"}</strong>
                </p>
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
                    className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3.5 text-sm font-extrabold text-emerald-900 shadow cursor-pointer hover:bg-emerald-50"
                  >
                    <RotateCcw className="h-5 w-5" />
                    Réimprimer sur Dymo
                  </button>
                  <a
                    href={getLabelPdfUrl(order.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 rounded-2xl bg-emerald-800 px-4 py-3.5 text-sm font-bold text-white hover:bg-emerald-900"
                  >
                    <ExternalLink className="h-4 w-4" />
                    Voir PDF 10×15
                  </a>
                </>
              )}
              <button
                type="button"
                onClick={() => navigate("/")}
                className="rounded-2xl bg-slate-950 px-5 py-3.5 text-sm font-bold text-white cursor-pointer"
              >
                Commande suivante →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logistics Card (ZERO PRICES!) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-3xl bg-white p-5 ring-1 ring-slate-200">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1">
            Destinataire & Livraison
          </div>
          <div className="text-xl font-black text-slate-950">{order.customerName}</div>
          <div className="mt-1 text-base text-slate-700">
            {order.shippingAddress.company && (
              <div className="font-semibold">{order.shippingAddress.company}</div>
            )}
            <div>{order.shippingAddress.address1}</div>
            {order.shippingAddress.address2 && <div>{order.shippingAddress.address2}</div>}
            <div className="font-bold">
              {order.shippingAddress.postalCode} {order.shippingAddress.city} (
              {order.shippingAddress.countryCode})
            </div>
            {order.shippingAddress.phone && (
              <div className="mt-1 text-sm text-slate-500">Tél : {order.shippingAddress.phone}</div>
            )}
          </div>

          {order.deliveryNotes && (
            <div className="mt-4 flex items-start gap-3 rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-950 ring-2 ring-amber-300">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
              <div>
                <div className="text-xs font-extrabold uppercase text-amber-700">
                  Note de préparation / livraison
                </div>
                <p className="mt-0.5">{order.deliveryNotes}</p>
              </div>
            </div>
          )}
        </div>

        {/* Barcode Scanner Card */}
        <div className="rounded-3xl bg-white p-5 ring-1 ring-slate-200 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              <Barcode className="h-4 w-4 text-sky-600" />
              <span>Douchette Bluetooth / SKU</span>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              Scannez directement un article avec votre douchette Bluetooth ou saisissez son SKU :
            </p>
            <form onSubmit={handleManualScanSubmit} className="flex gap-2">
              <input
                type="text"
                disabled={isReadOnly}
                value={scanInput}
                onChange={(e) => setScanInput(e.target.value)}
                placeholder="SKU ou code-barres…"
                className="flex-1 h-12 rounded-xl border border-slate-300 px-3.5 text-sm font-mono outline-none focus:border-sky-500 disabled:bg-slate-100"
              />
              <button
                type="submit"
                disabled={isReadOnly || !scanInput.trim()}
                className="h-12 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white disabled:opacity-40 cursor-pointer"
              >
                OK
              </button>
            </form>
          </div>

          {/* Progress summary */}
          <div className="mt-5 pt-4 border-t border-slate-100">
            <div className="flex items-center justify-between text-sm font-bold mb-1.5">
              <span className="text-slate-600">Progression</span>
              <span className={progress.isComplete ? "text-emerald-600" : "text-slate-950"}>
                {progress.checkedUnits} / {progress.totalUnits} ({progress.percent}%)
              </span>
            </div>
            <div className="h-3.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className={`h-full transition-all duration-300 ${
                  progress.isComplete ? "bg-emerald-500" : "bg-sky-500"
                }`}
                style={{ width: `${progress.percent}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Tactile Checklist */}
      <div className="space-y-3">
        <h2 className="text-lg font-extrabold text-slate-900">
          Articles à préparer ({order.items.length} ligne{order.items.length > 1 ? "s" : ""})
        </h2>

        {order.items.map((item) => {
          const done = item.checkedQuantity >= item.quantity
          const multiQty = item.quantity > 1

          return (
            <div
              key={item.id}
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl p-4 sm:p-5 transition ring-2 ${
                done
                  ? "bg-emerald-50/70 ring-emerald-400"
                  : multiQty
                    ? "bg-white ring-amber-300 shadow-sm"
                    : "bg-white ring-slate-200 shadow-sm"
              }`}
            >
              <div className="flex items-center gap-4 min-w-0">
                {item.thumbnail ? (
                  <img
                    src={item.thumbnail}
                    alt={item.title}
                    className="h-20 w-20 rounded-2xl object-cover ring-1 ring-slate-200 shrink-0"
                  />
                ) : (
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                    <Package className="h-9 w-9" />
                  </div>
                )}

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={`text-lg font-extrabold leading-tight ${
                        done ? "text-emerald-950 line-through decoration-2" : "text-slate-950"
                      }`}
                    >
                      {item.title}
                    </h3>
                    {multiQty && !done && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-3 py-1 text-xs font-black uppercase text-slate-950 animate-pulse">
                        Attention : ×{item.quantity}
                      </span>
                    )}
                  </div>

                  {item.variantTitle && (
                    <p className="mt-1 text-base font-semibold text-slate-700">
                      Variante : {item.variantTitle}
                    </p>
                  )}

                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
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
                  </div>
                </div>
              </div>

              {/* Tactile Controls */}
              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                {/* Quantity Counter Pill */}
                <div
                  className={`flex flex-col items-center justify-center rounded-2xl px-4 py-2 min-w-[82px] ${
                    done
                      ? "bg-emerald-600 text-white"
                      : multiQty
                        ? "bg-amber-100 text-amber-950 ring-2 ring-amber-400"
                        : "bg-slate-100 text-slate-900"
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase opacity-75">Qté</span>
                  <span className="text-2xl font-black leading-none">
                    {item.checkedQuantity}/{item.quantity}
                  </span>
                </div>

                {multiQty ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isReadOnly || item.checkedQuantity <= 0}
                      onClick={() => void handleSetItemChecked(item.id, item.checkedQuantity - 1)}
                      className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-200 text-slate-900 hover:bg-slate-300 disabled:opacity-35 active:scale-95 transition cursor-pointer"
                      aria-label="Retirer 1"
                    >
                      <Minus className="h-6 w-6" />
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly || done}
                      onClick={() => void handleSetItemChecked(item.id, item.checkedQuantity + 1)}
                      className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-35 active:scale-95 transition cursor-pointer"
                      aria-label="Ajouter 1"
                    >
                      <Plus className="h-6 w-6" />
                    </button>
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={() =>
                        void handleSetItemChecked(item.id, done ? 0 : item.quantity)
                      }
                      className={`flex h-14 items-center gap-2 rounded-2xl px-4 text-sm font-extrabold active:scale-95 transition cursor-pointer disabled:opacity-40 ${
                        done
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-950 text-white hover:bg-slate-800"
                      }`}
                    >
                      <Check className="h-5 w-5" />
                      <span>{done ? "Validé" : `Tout (×${item.quantity})`}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => void handleSetItemChecked(item.id, done ? 0 : 1)}
                    className={`flex h-16 min-w-[148px] items-center justify-center gap-2 rounded-2xl px-6 text-base font-extrabold active:scale-95 transition cursor-pointer disabled:opacity-40 ${
                      done
                        ? "bg-emerald-600 text-white shadow-md"
                        : "bg-slate-950 text-white hover:bg-sky-600"
                    }`}
                  >
                    <Check className="h-6 w-6" />
                    <span>{done ? "Validé" : "Cocher"}</span>
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Sticky Bottom Thumb-Zone Action Bar */}
      {order.status !== "SHIPPED" && order.status !== "CANCELED" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur shadow-[0_-8px_30px_rgba(15,23,42,0.12)]">
          <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-3">
              {/* Weight editor */}
              <label className="flex items-center gap-2 rounded-2xl bg-slate-100 px-3.5 py-2.5">
                <Scale className="h-5 w-5 text-slate-500" />
                <span className="text-xs font-bold uppercase text-slate-500">Poids</span>
                <input
                  type="number"
                  min={50}
                  max={30000}
                  step={50}
                  value={weightGrams}
                  onChange={(e) => setWeightGrams(Math.max(50, Number(e.target.value) || 500))}
                  className="w-20 rounded-lg bg-white px-2 py-1 text-right text-base font-extrabold text-slate-950 ring-1 ring-slate-300 outline-none focus:ring-sky-500"
                />
                <span className="text-xs font-bold text-slate-600">g</span>
              </label>

              {/* Active Dymo summary */}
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
              className={`flex h-16 items-center justify-center gap-3 rounded-2xl px-8 text-base sm:text-lg font-black transition cursor-pointer ${
                progress.isComplete && !isReadOnly
                  ? "bg-emerald-600 text-white shadow-lg shadow-emerald-600/30 hover:bg-emerald-500 active:scale-[0.98]"
                  : "bg-slate-200 text-slate-400 cursor-not-allowed"
              }`}
            >
              <Printer className="h-6 w-6" />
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
