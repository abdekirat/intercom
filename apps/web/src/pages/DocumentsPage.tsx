import { useCallback, useEffect, useMemo, useState } from "react"
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  FileUp,
  Loader2,
  Printer,
  Receipt,
  RefreshCw,
  Search,
} from "lucide-react"
import { canForceUnlock, type PickerOrderDTO } from "@intercom/shared"
import { useApp } from "../context/AppContext"
import {
  api,
  ApiError,
  getOrderA4PdfUrl,
  getOrderReceiptPdfUrl,
} from "../lib/api"

export function DocumentsPage() {
  const { user, printers } = useApp()

  // Free A4 Upload state (Epson ET-2710)
  const [selectedFile, setSelectedFile] = useState<{
    name: string
    mimeType: string
    base64: string
    sizeKb: number
  } | null>(null)
  const [a4PrinterId, setA4PrinterId] = useState("")
  const [receiptPrinterId, setReceiptPrinterId] = useState("")
  const [copies, setCopies] = useState(1)
  const [uploadingPrint, setUploadingPrint] = useState(false)

  // Orders list for quick Invoice / Delivery Note / Thermal Receipt printing
  const [orders, setOrders] = useState<PickerOrderDTO[]>([])
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [orderSearch, setOrderSearch] = useState("")
  const [busyOrderKey, setBusyOrderKey] = useState<string | null>(null)

  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const a4Printers = useMemo(() => {
    const score = (role?: string) => (role === "DOCUMENT_A4" ? 0 : role === "BOTH" ? 1 : 2)
    return [...printers].sort((a, b) => score(a.role) - score(b.role))
  }, [printers])

  const receiptPrinters = useMemo(() => {
    const score = (role?: string) => (role === "RECEIPT" ? 0 : role === "BOTH" ? 1 : 2)
    return [...printers].sort((a, b) => score(a.role) - score(b.role))
  }, [printers])

  useEffect(() => {
    if (!a4PrinterId && a4Printers.length > 0) setA4PrinterId(a4Printers[0]!.id)
  }, [a4Printers, a4PrinterId])

  useEffect(() => {
    if (!receiptPrinterId && receiptPrinters.length > 0) {
      setReceiptPrinterId(receiptPrinters[0]!.id)
    }
  }, [receiptPrinters, receiptPrinterId])

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true)
    try {
      const res = await api.listOrders({
        status: "PENDING,PICKING,PACKED,SHIPPED",
        search: orderSearch.trim() || undefined,
      })
      setOrders(res.orders)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Impossible de charger les commandes")
    } finally {
      setOrdersLoading(false)
    }
  }, [orderSearch])

  useEffect(() => {
    const t = setTimeout(() => void loadOrders(), 200)
    return () => clearTimeout(t)
  }, [loadOrders])

  const handleFileChange = (file: File | null) => {
    if (!file) return
    const valid =
      file.type === "application/pdf" ||
      file.type === "image/png" ||
      file.type === "image/jpeg" ||
      file.name.toLowerCase().endsWith(".pdf")
    if (!valid) {
      setError("Format accepté : PDF, PNG ou JPG.")
      return
    }
    if (file.size > 12 * 1024 * 1024) {
      setError("Fichier trop volumineux (max 12 Mo).")
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setSelectedFile({
          name: file.name,
          mimeType: file.type || "application/pdf",
          base64: reader.result,
          sizeKb: Math.round(file.size / 1024),
        })
        setError(null)
      }
    }
    reader.readAsDataURL(file)
  }

  const handlePrintFreeDocument = async () => {
    if (!selectedFile || !a4PrinterId) return
    setUploadingPrint(true)
    setError(null)
    setNotice(null)
    try {
      await api.printUploadedDocument(a4PrinterId, {
        fileName: selectedFile.name,
        mimeType: selectedFile.mimeType,
        fileBase64: selectedFile.base64,
        copies: Math.max(1, Math.min(50, copies)),
      })
      const target = printers.find((p) => p.id === a4PrinterId)
      setNotice(
        `Document "${selectedFile.name}" (×${copies}) envoyé vers ${target?.name ?? "imprimante A4"} !`
      )
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de l'envoi du document")
    } finally {
      setUploadingPrint(false)
    }
  }

  const handlePrintOrderDoc = async (
    order: PickerOrderDTO,
    kind: "RECEIPT" | "DELIVERY_NOTE" | "INVOICE"
  ) => {
    const key = `${order.id}:${kind}`
    setBusyOrderKey(key)
    setError(null)
    setNotice(null)
    try {
      if (kind === "RECEIPT") {
        await api.printOrderReceipt(order.id, {
          printerId: receiptPrinterId || undefined,
          widthMm: 80,
          copies: 1,
        })
        setNotice(`Ticket prépa 80mm de la commande #${order.displayId} envoyé à l'imprimante caisse !`)
      } else {
        await api.printOrderA4(order.id, {
          printerId: a4PrinterId || undefined,
          type: kind,
          copies: 1,
        })
        setNotice(
          `${kind === "INVOICE" ? "Facture A4" : "Bon de livraison A4"} #${order.displayId} envoyé vers l'Epson A4 !`
        )
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de l'impression")
    } finally {
      setBusyOrderKey(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 text-white shadow-sm">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
              Documents A4 (Epson ET-2710) & Tickets Caisse 80 mm
            </h1>
            <p className="text-xs font-medium text-slate-500">
              Imprimez n'importe quel PDF/image en A4 à distance, ou lancez les factures, bons de livraison A4 et tickets de préparation 80 mm de vos commandes.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Section 1: Print ANY uploaded PDF/Image on A4 (Epson ET-2710) */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Imprimer n'importe quel document en A4 (PDF, PNG, JPG)
            </h2>
            <p className="text-xs text-slate-500">
              Idéal pour factures fournisseurs, bons de retour, documents administratifs ou scans depuis un téléphone / tablette.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-center">
          <label className="lg:col-span-6 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center hover:border-sky-500 hover:bg-sky-50/40 cursor-pointer transition">
            <FileUp className="h-8 w-8 text-sky-600" />
            {selectedFile ? (
              <div>
                <div className="text-sm font-extrabold text-slate-900">{selectedFile.name}</div>
                <div className="text-xs font-semibold text-emerald-700">
                  Prêt à imprimer ({selectedFile.sizeKb} Ko) — cliquer pour changer
                </div>
              </div>
            ) : (
              <div>
                <div className="text-sm font-bold text-slate-800">
                  Cliquez pour choisir un fichier PDF, PNG ou JPG
                </div>
                <div className="text-xs text-slate-400">Max 12 Mo · Impression silencieuse A4</div>
              </div>
            )}
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              className="hidden"
              onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
            />
          </label>

          <div className="lg:col-span-6 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-xs font-bold text-slate-600">Imprimante A4 cible</span>
                <select
                  value={a4PrinterId}
                  onChange={(e) => setA4PrinterId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-900"
                >
                  {a4Printers.length === 0 && <option value="">Aucune imprimante</option>}
                  {a4Printers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {p.status === "ONLINE" ? "En ligne" : "Hors ligne"}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs font-bold text-slate-600">Copies</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={copies}
                  onChange={(e) => setCopies(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-center text-sm font-extrabold"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={!selectedFile || !a4PrinterId || uploadingPrint}
              onClick={() => void handlePrintFreeDocument()}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-sky-600 to-blue-700 px-5 py-3.5 text-sm font-extrabold text-white shadow-md hover:opacity-95 disabled:opacity-40 cursor-pointer transition"
            >
              {uploadingPrint ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Printer className="h-4 w-4" />
              )}
              Imprimer en A4 ({copies} ex.)
            </button>
          </div>
        </div>
      </section>

      {/* Section 2: Order Invoices, Delivery Notes & Thermal Picking Receipts */}
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              Factures A4, Bons de livraison & Tickets de préparation 80 mm
            </h2>
            <p className="text-xs text-slate-500">
              Les tickets 80 mm et bons de livraison sont sans prix. Les factures A4 (avec tarifs Medusa v2) sont réservées aux Admins / Responsables.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {receiptPrinters.length > 0 && (
              <select
                value={receiptPrinterId}
                onChange={(e) => setReceiptPrinterId(e.target.value)}
                title="Imprimante de caisse 80 mm"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800"
              >
                {receiptPrinters.map((p) => (
                  <option key={p.id} value={p.id}>
                    Ticket : {p.name} ({p.status === "ONLINE" ? "En ligne" : "Hors ligne"})
                  </option>
                ))}
              </select>
            )}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Rechercher #commande, client..."
                className="rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs font-semibold text-slate-900 focus:bg-white focus:border-sky-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadOrders()}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
              title="Actualiser"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>

        {ordersLoading ? (
          <div className="py-10 text-center text-xs font-semibold text-slate-400">
            Chargement des commandes…
          </div>
        ) : orders.length === 0 ? (
          <div className="py-10 text-center text-sm font-semibold text-slate-400">
            Aucune commande trouvée.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {orders.map((order) => {
              const storeRole = user?.memberships.find((m) => m.storeId === order.storeId)?.role
              const canInvoice = Boolean(user && canForceUnlock(user.globalRole, storeRole))
              return (
                <div
                  key={order.id}
                  className="flex flex-col gap-3 py-3.5 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-black text-slate-950">
                        #{order.displayId}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: order.storeColor }}
                        />
                        {order.storeName}
                      </span>
                      <span className="text-sm font-bold text-slate-800">{order.customerName}</span>
                      <span className="text-xs text-slate-400">
                        ({order.shippingAddress.postalCode} {order.shippingAddress.city})
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Ticket 80mm */}
                    <button
                      type="button"
                      disabled={busyOrderKey === `${order.id}:RECEIPT`}
                      onClick={() => void handlePrintOrderDoc(order, "RECEIPT")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100 cursor-pointer"
                    >
                      {busyOrderKey === `${order.id}:RECEIPT` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Receipt className="h-3.5 w-3.5" />
                      )}
                      Ticket 80mm
                    </button>
                    <a
                      href={getOrderReceiptPdfUrl(order.id)}
                      target="_blank"
                      rel="noreferrer"
                      title="Aperçu Ticket 80mm"
                      className="rounded-xl border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>

                    {/* Bon de livraison A4 */}
                    <button
                      type="button"
                      disabled={busyOrderKey === `${order.id}:DELIVERY_NOTE`}
                      onClick={() => void handlePrintOrderDoc(order, "DELIVERY_NOTE")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200 cursor-pointer"
                    >
                      {busyOrderKey === `${order.id}:DELIVERY_NOTE` ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Printer className="h-3.5 w-3.5" />
                      )}
                      Bon A4
                    </button>

                    {/* Facture A4 (Admin / Manager only) */}
                    {canInvoice && (
                      <>
                        <button
                          type="button"
                          disabled={busyOrderKey === `${order.id}:INVOICE`}
                          onClick={() => void handlePrintOrderDoc(order, "INVOICE")}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-sky-700 cursor-pointer"
                        >
                          {busyOrderKey === `${order.id}:INVOICE` ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileText className="h-3.5 w-3.5" />
                          )}
                          Facture A4
                        </button>
                        <a
                          href={getOrderA4PdfUrl(order.id, "INVOICE")}
                          target="_blank"
                          rel="noreferrer"
                          title="Aperçu Facture A4 PDF"
                          className="rounded-xl border border-sky-200 bg-sky-50 p-2 text-sky-700 hover:bg-sky-100"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
