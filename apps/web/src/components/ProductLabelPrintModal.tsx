import { useEffect, useMemo, useState } from "react"
import { CheckCircle2, Loader2, Printer, Search, Tag, X } from "lucide-react"
import type { LabelTemplateDTO, PickerOrderItemDTO, PrinterSummaryDTO } from "@intercom/shared"
import { api, ApiError } from "../lib/api"
import { LabelPreviewCanvas } from "./LabelPreviewCanvas"

interface ProductLabelPrintModalProps {
  item: PickerOrderItemDTO
  printers: PrinterSummaryDTO[]
  onClose: () => void
  onPrinted: (message: string) => void
}

function buildVarsForItem(tpl: LabelTemplateDTO, item: PickerOrderItemDTO): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const f of tpl.fields) {
    vars[f.key] = f.defaultValue ?? ""
  }
  vars.produit = item.title
  if (item.variantTitle) vars.variante = item.variantTitle
  if (item.sku) vars.sku = item.sku
  if (item.barcode) vars.barcode = item.barcode
  if (item.weightGrams) vars.poids = `${item.weightGrams}g`
  return vars
}

export function ProductLabelPrintModal({
  item,
  printers,
  onClose,
  onPrinted,
}: ProductLabelPrintModalProps) {
  const [labels, setLabels] = useState<LabelTemplateDTO[]>([])
  const [selected, setSelected] = useState<LabelTemplateDTO | null>(null)
  const [quickCode, setQuickCode] = useState("")
  const [variables, setVariables] = useState<Record<string, string>>({})
  const [copies, setCopies] = useState(Math.max(1, item.quantity))
  const [loading, setLoading] = useState(true)
  const [printing, setPrinting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const sortedPrinters = useMemo(() => {
    const score = (role?: string) => (role === "PRODUCT_LABEL" ? 0 : role === "BOTH" ? 1 : 2)
    return [...printers].sort((a, b) => score(a.role) - score(b.role))
  }, [printers])

  const [printerId, setPrinterId] = useState(() => sortedPrinters[0]?.id ?? "")

  useEffect(() => {
    let active = true
    setLoading(true)
    api
      .listLabels()
      .then((res) => {
        if (!active) return
        setLabels(res.labels)
        const skuLower = item.sku?.trim().toLowerCase()
        const matched = skuLower
          ? res.labels.find(
              (l) =>
                l.medusaSku?.toLowerCase() === skuLower ||
                l.code.toLowerCase() === skuLower
            )
          : undefined
        const initial = matched ?? res.labels[0] ?? null
        setSelected(initial)
        if (initial) {
          setVariables(buildVarsForItem(initial, item))
        }
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof ApiError ? err.message : "Impossible de charger le Drive étiquettes")
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [item])

  const handleSelectLabel = (tpl: LabelTemplateDTO) => {
    setSelected(tpl)
    setVariables(buildVarsForItem(tpl, item))
    setError(null)
  }

  const handleQuickLookup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!quickCode.trim()) return
    setError(null)
    try {
      const res = await api.getLabelByCode(quickCode.trim())
      handleSelectLabel(res.label)
      setQuickCode("")
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Numéro introuvable")
    }
  }

  const handlePrint = async () => {
    if (!selected || !printerId) return
    setPrinting(true)
    setError(null)
    try {
      await api.printLabel(selected.id, {
        printerId,
        copies: Math.max(1, Math.min(500, copies)),
        variables,
      })
      const target = printers.find((p) => p.id === printerId)
      onPrinted(
        `Étiquette #${selected.code} (×${copies}) envoyée vers ${target?.name ?? "Primera LX610e"}`
      )
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de l'impression")
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl ring-1 ring-slate-200 space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600 text-white">
              <Tag className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-950">
                Étiquette produit — {item.title}
              </h2>
              <p className="text-xs font-medium text-slate-500">
                {item.variantTitle ? `${item.variantTitle} · ` : ""}
                {item.sku ? `SKU: ${item.sku} · ` : ""}
                Qté commande : ×{item.quantity}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-sm font-semibold text-slate-400">
            Chargement des modèles d'étiquettes…
          </div>
        ) : labels.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center space-y-2">
            <p className="text-sm font-bold text-slate-700">
              Aucun modèle dans le Drive Étiquettes.
            </p>
            <p className="text-xs text-slate-500">
              Créez d'abord vos modèles dans l'onglet « Étiquettes » du menu principal.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Template selector + Quick number lookup */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={selected?.id ?? ""}
                onChange={(e) => {
                  const found = labels.find((l) => l.id === e.target.value)
                  if (found) handleSelectLabel(found)
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900"
              >
                {labels.map((l) => (
                  <option key={l.id} value={l.id}>
                    #{l.code} — {l.name} ({l.widthMm}×{l.heightMm}mm)
                  </option>
                ))}
              </select>

              <form onSubmit={(e) => void handleQuickLookup(e)} className="flex gap-1.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={quickCode}
                    onChange={(e) => setQuickCode(e.target.value)}
                    placeholder="N° étiquette (ex: 101)..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-2 py-2 text-xs font-semibold"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  OK
                </button>
              </form>
            </div>

            {selected && (
              <>
                <LabelPreviewCanvas
                  widthMm={selected.widthMm}
                  heightMm={selected.heightMm}
                  cutMode={selected.cutMode}
                  cutShape={selected.cutShape}
                  cutCornerRadiusMm={selected.cutCornerRadiusMm}
                  backgroundDataUrl={selected.backgroundDataUrl}
                  backgroundUrl={selected.backgroundUrl}
                  fields={selected.fields}
                  variables={variables}
                  maxWidthPx={360}
                  maxHeightPx={220}
                />

                {selected.fields.length > 0 && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {selected.fields.map((f) => (
                      <label key={f.id} className="space-y-1">
                        <span className="text-xs font-bold text-slate-700">{f.label}</span>
                        <input
                          type="text"
                          value={variables[f.key] ?? ""}
                          onChange={(e) =>
                            setVariables((v) => ({ ...v, [f.key]: e.target.value }))
                          }
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 focus:bg-white focus:border-indigo-500 focus:outline-none"
                        />
                      </label>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-xs font-bold text-slate-600">Imprimante</span>
                    <select
                      value={printerId}
                      onChange={(e) => setPrinterId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-900"
                    >
                      {sortedPrinters.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.status === "ONLINE" ? "En ligne" : "Hors ligne"})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-bold text-slate-600">Copies</span>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={copies}
                      onChange={(e) =>
                        setCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-sm font-extrabold text-slate-900"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  disabled={printing || !printerId}
                  onClick={() => void handlePrint()}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:opacity-95 disabled:opacity-40 cursor-pointer transition"
                >
                  {printing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Printer className="h-4 w-4" />
                  )}
                  Imprimer {copies} étiquette{copies > 1 ? "s" : ""} produit
                  <CheckCircle2 className="h-4 w-4 opacity-75" />
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
