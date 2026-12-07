import { useCallback, useEffect, useMemo, useState } from "react"
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  FileImage,
  FolderOpen,
  Layers,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Scissors,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from "lucide-react"
import {
  canManagePrinters,
  type LabelCutMode,
  type LabelCutShape,
  type LabelField,
  type LabelTemplateDTO,
  type MedusaProductVariantSummaryDTO,
  type StoreSummaryDTO,
} from "@intercom/shared"
import { LabelPreviewCanvas, toBrowserPreviewImageUrl } from "../components/LabelPreviewCanvas"
import { useApp } from "../context/AppContext"
import { api, ApiError } from "../lib/api"

interface LabelDraft {
  id: string | null
  code: string
  name: string
  storeId: string | null
  medusaSku: string
  widthMm: number
  heightMm: number
  cutMode: LabelCutMode
  cutShape: LabelCutShape
  cutCornerRadiusMm: number
  backgroundDataUrl: string | null
  backgroundUrl: string
  fields: LabelField[]
  defaultCopies: number
}

const FIELD_PRESETS: Array<{
  label: string
  key: string
  template: string
  defaultValue: string
  fontSizePt: number
  bold: boolean
}> = [
  { label: "Produit", key: "produit", template: "{{produit}}", defaultValue: "Nom du produit", fontSizePt: 11, bold: true },
  { label: "Variante", key: "variante", template: "{{variante}}", defaultValue: "5g / Format standard", fontSizePt: 9, bold: false },
  { label: "N° de lot", key: "lot", template: "Lot : {{lot}}", defaultValue: "LOT-2026-01", fontSizePt: 8, bold: false },
  { label: "DLUO", key: "dluo", template: "DLUO : {{dluo}}", defaultValue: "12/2027", fontSizePt: 8, bold: false },
  { label: "Poids / Grammage", key: "poids", template: "Poids net : {{poids}}", defaultValue: "5g", fontSizePt: 9, bold: true },
  { label: "Taux", key: "taux", template: "{{taux}}", defaultValue: "CBD 12% · THC < 0,3%", fontSizePt: 8, bold: false },
  { label: "Origine", key: "origine", template: "Origine : {{origine}}", defaultValue: "France", fontSizePt: 8, bold: false },
  { label: "SKU", key: "sku", template: "SKU : {{sku}}", defaultValue: "SKU-001", fontSizePt: 7, bold: false },
  { label: "Champ libre", key: "champ_libre", template: "{{champ_libre}}", defaultValue: "Texte personnalisé", fontSizePt: 9, bold: false },
]

const FORMAT_PRESETS: Array<{
  label: string
  w: number
  h: number
  cutShape: LabelCutShape
}> = [
  { label: "50 × 30 mm", w: 50, h: 30, cutShape: "ROUNDED" },
  { label: "70 × 45 mm", w: 70, h: 45, cutShape: "ROUNDED" },
  { label: "80 × 50 mm", w: 80, h: 50, cutShape: "ROUNDED" },
  { label: "60 × 60 mm Ronde", w: 60, h: 60, cutShape: "CIRCLE" },
  { label: "100 × 60 mm", w: 100, h: 60, cutShape: "RECTANGLE" },
]

function makeEmptyDraft(suggestedCode = "101"): LabelDraft {
  return {
    id: null,
    code: suggestedCode,
    name: "Nouvelle étiquette produit",
    storeId: null,
    medusaSku: "",
    widthMm: 70,
    heightMm: 45,
    cutMode: "PRE_DIECUT",
    cutShape: "ROUNDED",
    cutCornerRadiusMm: 3,
    backgroundDataUrl: null,
    backgroundUrl: "",
    defaultCopies: 1,
    fields: [
      {
        id: "f-produit",
        key: "produit",
        label: "Produit",
        template: "{{produit}}",
        defaultValue: "Nom du produit",
        xMm: 4,
        yMm: 5,
        widthMm: 62,
        fontSizePt: 11,
        bold: true,
        color: "#0f172a",
        align: "center",
      },
      {
        id: "f-lot",
        key: "lot",
        label: "N° de lot",
        template: "Lot : {{lot}}",
        defaultValue: "LOT-2026-01",
        xMm: 4,
        yMm: 28,
        widthMm: 32,
        fontSizePt: 8,
        bold: false,
        color: "#334155",
        align: "left",
      },
      {
        id: "f-dluo",
        key: "dluo",
        label: "DLUO",
        template: "DLUO : {{dluo}}",
        defaultValue: "12/2027",
        xMm: 36,
        yMm: 28,
        widthMm: 30,
        fontSizePt: 8,
        bold: false,
        color: "#334155",
        align: "right",
      },
      {
        id: "f-poids",
        key: "poids",
        label: "Poids / Grammage",
        template: "{{poids}}",
        defaultValue: "5g",
        xMm: 4,
        yMm: 35,
        widthMm: 62,
        fontSizePt: 9,
        bold: true,
        color: "#0f172a",
        align: "center",
      },
    ],
  }
}

function dtoToDraft(tpl: LabelTemplateDTO): LabelDraft {
  return {
    id: tpl.id,
    code: tpl.code,
    name: tpl.name,
    storeId: tpl.storeId,
    medusaSku: tpl.medusaSku ?? "",
    widthMm: tpl.widthMm,
    heightMm: tpl.heightMm,
    cutMode: tpl.cutMode,
    cutShape: tpl.cutShape,
    cutCornerRadiusMm: tpl.cutCornerRadiusMm,
    backgroundDataUrl: tpl.backgroundDataUrl,
    backgroundUrl: tpl.backgroundUrl ?? "",
    fields: tpl.fields.map((f) => ({ ...f })),
    defaultCopies: tpl.defaultCopies,
  }
}

function buildInitialVariables(fields: LabelField[]): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const f of fields) {
    if (!(f.key in vars)) {
      vars[f.key] = f.defaultValue ?? ""
    }
  }
  return vars
}

export function LabelsPage() {
  const { user, printers } = useApp()
  const canEdit = user ? canManagePrinters(user.globalRole, user.memberships) : false

  const [labels, setLabels] = useState<LabelTemplateDTO[]>([])
  const [stores, setStores] = useState<StoreSummaryDTO[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")

  // Quick recall by number / SKU
  const [quickCode, setQuickCode] = useState("")
  const [quickBusy, setQuickBusy] = useState(false)

  // Selected template & active mode
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<"print" | "edit">("print")
  const [draft, setDraft] = useState<LabelDraft>(() => makeEmptyDraft("101"))
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null)

  // Print variables & options
  const [variables, setVariables] = useState<Record<string, string>>({})
  const [copies, setCopies] = useState(1)
  const [printerId, setPrinterId] = useState("")

  // Medusa v2 product picker
  const [medusaStoreId, setMedusaStoreId] = useState("")
  const [medusaQuery, setMedusaQuery] = useState("")
  const [medusaProducts, setMedusaProducts] = useState<MedusaProductVariantSummaryDTO[]>([])
  const [medusaLoading, setMedusaLoading] = useState(false)
  const [showMedusaPicker, setShowMedusaPicker] = useState(false)

  // Status feedback
  const [saving, setSaving] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  // Prefer product-label printers (Primera LX610e) first in the list
  const sortedPrinters = useMemo(() => {
    const score = (role?: string) => (role === "PRODUCT_LABEL" ? 0 : role === "BOTH" ? 1 : 2)
    return [...printers].sort((a, b) => score(a.role) - score(b.role))
  }, [printers])

  useEffect(() => {
    if (!printerId && sortedPrinters.length > 0) {
      setPrinterId(sortedPrinters[0]!.id)
    }
  }, [sortedPrinters, printerId])

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [labelsRes, storesRes] = await Promise.all([api.listLabels(), api.listStores()])
      setLabels(labelsRes.labels)
      setStores(storesRes.stores)
      if (storesRes.stores.length > 0 && !medusaStoreId) {
        setMedusaStoreId(storesRes.stores[0]!.id)
      }
      if (labelsRes.labels.length > 0 && !selectedId) {
        const first = labelsRes.labels[0]!
        setSelectedId(first.id)
        setDraft(dtoToDraft(first))
        setVariables(buildInitialVariables(first.fields))
        setCopies(first.defaultCopies || 1)
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Impossible de charger les étiquettes")
    } finally {
      setLoading(false)
    }
  }, [medusaStoreId, selectedId])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const filteredLabels = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return labels
    return labels.filter(
      (l) =>
        l.code.toLowerCase().includes(q) ||
        l.name.toLowerCase().includes(q) ||
        (l.medusaSku ?? "").toLowerCase().includes(q)
    )
  }, [labels, search])

  const selectTemplate = (tpl: LabelTemplateDTO, targetMode?: "print" | "edit") => {
    setSelectedId(tpl.id)
    setDraft(dtoToDraft(tpl))
    setVariables(buildInitialVariables(tpl.fields))
    setCopies(tpl.defaultCopies || 1)
    setSelectedFieldId(tpl.fields[0]?.id ?? null)
    if (targetMode) setMode(targetMode)
    setError(null)
    setSuccess(null)
  }

  const startNewTemplate = () => {
    const nextNum = String(101 + labels.length)
    const fresh = makeEmptyDraft(nextNum)
    setSelectedId(null)
    setDraft(fresh)
    setVariables(buildInitialVariables(fresh.fields))
    setCopies(1)
    setSelectedFieldId(fresh.fields[0]?.id ?? null)
    setMode("edit")
    setError(null)
    setSuccess(null)
  }

  const handleQuickRecall = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!quickCode.trim()) return
    setQuickBusy(true)
    setError(null)
    setSuccess(null)
    try {
      const res = await api.getLabelByCode(quickCode.trim())
      selectTemplate(res.label, "print")
      setSuccess(`Étiquette #${res.label.code} (${res.label.name}) chargée !`)
      setQuickCode("")
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : `Aucune étiquette trouvée pour "${quickCode.trim()}"`
      )
    } finally {
      setQuickBusy(false)
    }
  }

  const handleSearchMedusa = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!medusaStoreId) return
    setMedusaLoading(true)
    setError(null)
    try {
      const res = await api.listMedusaProducts(medusaStoreId, medusaQuery)
      setMedusaProducts(res.products)
      setShowMedusaPicker(true)
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Erreur lors de la lecture du catalogue Medusa v2"
      )
    } finally {
      setMedusaLoading(false)
    }
  }

  const applyMedusaProduct = (p: MedusaProductVariantSummaryDTO) => {
    setVariables((prev) => ({
      ...prev,
      ...p.metadata,
      produit: p.productTitle,
      variante: p.variantTitle ?? "",
      sku: p.sku ?? "",
      barcode: p.barcode ?? "",
      poids: p.weightGrams ? `${p.weightGrams}g` : prev.poids ?? "",
    }))
    setSuccess(`Données Medusa v2 importées : ${p.productTitle}${p.variantTitle ? ` (${p.variantTitle})` : ""}`)
    setShowMedusaPicker(false)
  }

  const handleUploadBackground = (file: File | null) => {
    if (!file) return
    if (!["image/png", "image/jpeg", "image/jpg"].includes(file.type)) {
      setError("Format accepté : PNG ou JPEG (haute résolution 300 DPI recommandée).")
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("Image trop lourde (max 8 Mo).")
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setDraft((d) => ({ ...d, backgroundDataUrl: reader.result as string, backgroundUrl: "" }))
        setError(null)
      }
    }
    reader.readAsDataURL(file)
  }

  const addFieldPreset = (preset: (typeof FIELD_PRESETS)[number]) => {
    const uniqueSuffix = Math.random().toString(36).slice(2, 6)
    const alreadyExists = draft.fields.some((f) => f.key === preset.key)
    const key = alreadyExists ? `${preset.key}_${uniqueSuffix}` : preset.key
    const newField: LabelField = {
      id: `f-${Date.now()}-${uniqueSuffix}`,
      key,
      label: preset.label,
      template: alreadyExists ? `{{${key}}}` : preset.template,
      defaultValue: preset.defaultValue,
      xMm: 4,
      yMm: Math.min(draft.heightMm - 8, 6 + draft.fields.length * 6),
      widthMm: Math.max(15, draft.widthMm - 8),
      fontSizePt: preset.fontSizePt,
      bold: preset.bold,
      color: "#0f172a",
      align: "left",
    }
    setDraft((d) => ({ ...d, fields: [...d.fields, newField] }))
    setVariables((v) => ({ ...v, [key]: preset.defaultValue }))
    setSelectedFieldId(newField.id)
  }

  const updateField = (fieldId: string, patch: Partial<LabelField>) => {
    setDraft((d) => ({
      ...d,
      fields: d.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)),
    }))
  }

  const removeField = (fieldId: string) => {
    setDraft((d) => ({
      ...d,
      fields: d.fields.filter((f) => f.id !== fieldId),
    }))
    if (selectedFieldId === fieldId) setSelectedFieldId(null)
  }

  const buildDraftPayload = () => ({
    code: draft.code.trim(),
    name: draft.name.trim(),
    storeId: draft.storeId || null,
    medusaSku: draft.medusaSku.trim() || null,
    widthMm: Number(draft.widthMm),
    heightMm: Number(draft.heightMm),
    cutMode: draft.cutMode,
    cutShape: draft.cutShape,
    cutCornerRadiusMm: Number(draft.cutCornerRadiusMm),
    backgroundDataUrl: draft.backgroundDataUrl || null,
    backgroundUrl: draft.backgroundUrl.trim() || null,
    fields: draft.fields,
    defaultCopies: Number(draft.defaultCopies) || 1,
  })

  const ensureTemplateSaved = async (): Promise<string> => {
    if (draft.id) return draft.id
    const res = await api.createLabel(buildDraftPayload())
    setLabels((prev) => {
      const next = [...prev.filter((l) => l.id !== res.label.id), res.label]
      return next.sort((a, b) => a.code.localeCompare(b.code))
    })
    setSelectedId(res.label.id)
    setDraft(dtoToDraft(res.label))
    return res.label.id
  }

  const handleSaveTemplate = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setSaving(true)
    setError(null)
    setSuccess(null)
    try {
      const payload = buildDraftPayload()

      const res = draft.id
        ? await api.updateLabel(draft.id, payload)
        : await api.createLabel(payload)

      setLabels((prev) => {
        const exists = prev.some((l) => l.id === res.label.id)
        const next = exists
          ? prev.map((l) => (l.id === res.label.id ? res.label : l))
          : [...prev, res.label]
        return next.sort((a, b) => a.code.localeCompare(b.code))
      })
      setSelectedId(res.label.id)
      setDraft(dtoToDraft(res.label))
      setVariables((prev) => ({ ...buildInitialVariables(res.label.fields), ...prev }))
      setSuccess(`Modèle #${res.label.code} enregistré dans le Drive !`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Erreur lors de l'enregistrement")
    } finally {
      setSaving(false)
    }
  }

  const handleDuplicate = () => {
    const copyCode = `${draft.code}-COPY`
    setSelectedId(null)
    setDraft((d) => ({ ...d, id: null, code: copyCode, name: `${d.name} (copie)` }))
    setMode("edit")
    setSuccess("Modèle dupliqué en brouillon — modifiez le numéro puis enregistrez.")
  }

  const handleDelete = async () => {
    if (!draft.id) return
    if (!confirm(`Supprimer l'étiquette #${draft.code} (${draft.name}) du Drive ?`)) return
    setError(null)
    try {
      await api.deleteLabel(draft.id)
      const remaining = labels.filter((l) => l.id !== draft.id)
      setLabels(remaining)
      if (remaining[0]) {
        selectTemplate(remaining[0], "print")
      } else {
        startNewTemplate()
      }
      setSuccess("Modèle supprimé du Drive.")
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Suppression impossible")
    }
  }

  const handlePreviewPdf = async () => {
    if (!draft.id && !canEdit) {
      setError("Sélectionnez un modèle enregistré dans le Drive pour générer son aperçu PDF.")
      return
    }
    setPreviewing(true)
    setError(null)
    try {
      const labelId = await ensureTemplateSaved()
      const blob = await api.previewLabelPdfBlob(labelId, variables)
      const url = URL.createObjectURL(blob)
      window.open(url, "_blank", "noopener,noreferrer")
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Impossible de générer le PDF")
    } finally {
      setPreviewing(false)
    }
  }

  const handlePrint = async () => {
    if (!draft.id && !canEdit) {
      setError("Sélectionnez un modèle enregistré dans le Drive avant d'imprimer.")
      return
    }
    if (!printerId) {
      setError("Sélectionnez une imprimante (Primera LX610e) dans la liste.")
      return
    }
    setPrinting(true)
    setError(null)
    setSuccess(null)
    try {
      const labelId = await ensureTemplateSaved()
      await api.printLabel(labelId, {
        printerId,
        copies: Math.max(1, Math.min(500, copies)),
        variables,
      })
      const target = printers.find((p) => p.id === printerId)
      setSuccess(
        `Impression envoyée : ${copies} × #${draft.code} (${draft.name}) → ${target?.name ?? "imprimante"}`
      )
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de l'envoi vers l'imprimante")
    } finally {
      setPrinting(false)
    }
  }

  const selectedField = draft.fields.find((f) => f.id === selectedFieldId) ?? null
  const activePrinterObj = printers.find((p) => p.id === printerId)

  return (
    <div className="space-y-5">
      {/* Header + Quick Recall Bar */}
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-fuchsia-500 to-indigo-600 text-white shadow-sm">
                <Tag className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
                  Drive Étiquettes Produits — Primera LX610e
                </h1>
                <p className="text-xs font-medium text-slate-500">
                  Stockez vos fonds par numéro, variabilisez Lot / DLUO / Poids ou importez depuis Medusa v2, et imprimez 1:1 ou avec découpe CutContour.
                </p>
              </div>
            </div>
          </div>

          {/* Instant Recall by Number / SKU */}
          <form onSubmit={(e) => void handleQuickRecall(e)} className="flex w-full max-w-md gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={quickCode}
                onChange={(e) => setQuickCode(e.target.value)}
                placeholder="Rappel rapide par n° ou SKU (ex: 101)..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 py-2.5 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={quickBusy || !quickCode.trim()}
              className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition"
            >
              {quickBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Ouvrir"}
            </button>
          </form>
        </div>
      </div>

      {/* Feedback alerts */}
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
          {error}
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Main 2-column workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Drive Library */}
        <aside className="lg:col-span-4 space-y-3">
          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderOpen className="h-4 w-4 text-indigo-600" />
                <h2 className="text-sm font-extrabold text-slate-900">
                  Bibliothèque ({labels.length})
                </h2>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={startNewTemplate}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nouveau
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrer par n°, nom ou SKU..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2 text-xs font-medium text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>

            {loading ? (
              <div className="py-10 text-center text-xs font-semibold text-slate-400">
                Chargement du Drive…
              </div>
            ) : filteredLabels.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center space-y-2">
                <FileImage className="mx-auto h-7 w-7 text-slate-300" />
                <p className="text-xs font-semibold text-slate-500">
                  {labels.length === 0
                    ? "Aucune étiquette dans votre Drive."
                    : "Aucun résultat pour ce filtre."}
                </p>
                {canEdit && labels.length === 0 && (
                  <button
                    type="button"
                    onClick={startNewTemplate}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Créer ma 1ère étiquette
                  </button>
                )}
              </div>
            ) : (
              <div className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
                {filteredLabels.map((tpl) => {
                  const active = selectedId === tpl.id
                  const thumb = tpl.backgroundDataUrl || toBrowserPreviewImageUrl(tpl.backgroundUrl)
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => selectTemplate(tpl, "print")}
                      className={`w-full flex items-center gap-3 rounded-2xl border p-2.5 text-left transition cursor-pointer ${
                        active
                          ? "border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500/30"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                      }`}
                    >
                      <div className="h-12 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 flex items-center justify-center">
                        {thumb ? (
                          <img src={thumb} alt={tpl.name} className="h-full w-full object-cover" />
                        ) : (
                          <Tag className="h-4 w-4 text-slate-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-md bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-white">
                            #{tpl.code}
                          </span>
                          <span className="truncate text-sm font-bold text-slate-900">
                            {tpl.name}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500">
                          <span>
                            {tpl.widthMm}×{tpl.heightMm} mm
                          </span>
                          <span>·</span>
                          {tpl.cutMode === "CONTINUOUS_CUT" ? (
                            <span className="text-fuchsia-700 font-semibold">CutContour</span>
                          ) : (
                            <span className="text-emerald-700 font-semibold">Prédécoupé</span>
                          )}
                          {tpl.medusaSku && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.2 font-mono text-[10px] text-slate-600">
                              SKU: {tpl.medusaSku}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Right: Print / Edit Workspace */}
        <section className="lg:col-span-8 space-y-4">
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm space-y-5">
            {/* Workspace Mode Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMode("print")}
                  className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer ${
                    mode === "print"
                      ? "bg-slate-900 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  <Printer className="h-4 w-4" />
                  Imprimer (Série / Batch)
                </button>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setMode("edit")}
                    className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition cursor-pointer ${
                      mode === "edit"
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    <Layers className="h-4 w-4" />
                    Éditeur du modèle
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePreviewPdf()}
                  disabled={previewing || (!draft.id && !canEdit)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer transition"
                >
                  {previewing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="h-3.5 w-3.5" />
                  )}
                  Aperçu PDF 1:1
                </button>
                {canEdit && draft.id && (
                  <>
                    <button
                      type="button"
                      onClick={handleDuplicate}
                      title="Dupliquer ce modèle"
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete()}
                      title="Supprimer ce modèle"
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Live Visual Preview */}
            <LabelPreviewCanvas
              widthMm={draft.widthMm}
              heightMm={draft.heightMm}
              cutMode={draft.cutMode}
              cutShape={draft.cutShape}
              cutCornerRadiusMm={draft.cutCornerRadiusMm}
              backgroundDataUrl={draft.backgroundDataUrl}
              backgroundUrl={draft.backgroundUrl}
              fields={draft.fields}
              variables={variables}
              selectedFieldId={mode === "edit" ? selectedFieldId : null}
              onSelectField={mode === "edit" ? setSelectedFieldId : undefined}
              onMoveField={
                mode === "edit"
                  ? (fid, xMm, yMm) => updateField(fid, { xMm, yMm })
                  : undefined
              }
            />

            {/* ==================== TAB 1: PRINT & VARIABLES ==================== */}
            {mode === "print" && (
              <div className="space-y-5">
                {/* Medusa v2 Auto-Fill Bar */}
                {stores.length > 0 && (
                  <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-indigo-800">
                        <Sparkles className="h-4 w-4" />
                        Remplissage automatique depuis Medusa v2
                      </div>
                      <form
                        onSubmit={(e) => void handleSearchMedusa(e)}
                        className="flex flex-wrap items-center gap-2"
                      >
                        <select
                          value={medusaStoreId}
                          onChange={(e) => setMedusaStoreId(e.target.value)}
                          className="rounded-xl border border-indigo-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-800"
                        >
                          {stores.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={medusaQuery}
                          onChange={(e) => setMedusaQuery(e.target.value)}
                          placeholder="Nom produit ou SKU..."
                          className="rounded-xl border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 w-44"
                        />
                        <button
                          type="submit"
                          disabled={medusaLoading}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 cursor-pointer"
                        >
                          {medusaLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          Chercher
                        </button>
                      </form>
                    </div>

                    {showMedusaPicker && (
                      <div className="max-h-48 overflow-y-auto rounded-xl border border-indigo-200 bg-white divide-y divide-slate-100">
                        {medusaProducts.length === 0 ? (
                          <div className="p-3 text-xs font-semibold text-slate-400">
                            Aucun produit Medusa trouvé pour cette recherche.
                          </div>
                        ) : (
                          medusaProducts.map((p) => (
                            <button
                              key={p.variantId}
                              type="button"
                              onClick={() => applyMedusaProduct(p)}
                              className="w-full flex items-center justify-between gap-3 px-3 py-2 text-left hover:bg-indigo-50 cursor-pointer transition"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-bold text-slate-900">
                                  {p.productTitle}
                                  {p.variantTitle ? ` — ${p.variantTitle}` : ""}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {p.sku ? `SKU: ${p.sku}` : "Sans SKU"}
                                  {p.weightGrams ? ` · ${p.weightGrams}g` : ""}
                                </div>
                              </div>
                              <span className="shrink-0 rounded-lg bg-indigo-100 px-2 py-1 text-[11px] font-bold text-indigo-700">
                                Remplir
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Dynamic Variable Inputs */}
                <div className="space-y-3">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Champs dynamiques de l'étiquette #{draft.code}
                  </h3>
                  {draft.fields.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Ce modèle n'a pas encore de champs texte variables (il imprimera uniquement le visuel de fond).
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {draft.fields.map((field) => (
                        <label key={field.id} className="block space-y-1">
                          <span className="flex items-center justify-between text-xs font-bold text-slate-700">
                            <span>{field.label}</span>
                            <span className="font-mono text-[10px] font-medium text-slate-400">
                              {`{{${field.key}}}`}
                            </span>
                          </span>
                          <input
                            type="text"
                            value={variables[field.key] ?? ""}
                            onChange={(e) =>
                              setVariables((v) => ({ ...v, [field.key]: e.target.value }))
                            }
                            placeholder={field.defaultValue || field.label}
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                          />
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                {/* Print Controls (Printer + Copies + Launch CTA) */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                        Imprimante cible
                      </label>
                      <select
                        value={printerId}
                        onChange={(e) => setPrinterId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-900"
                      >
                        {sortedPrinters.length === 0 && (
                          <option value="">Aucune imprimante configurée</option>
                        )}
                        {sortedPrinters.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {p.status === "ONLINE" ? "En ligne" : "Hors ligne"}
                            {p.driver === "AGENT_HOTFOLDER" ? " (Hot Folder CutContour)" : ""}
                          </option>
                        ))}
                      </select>
                      {draft.cutMode === "CONTINUOUS_CUT" &&
                        activePrinterObj &&
                        activePrinterObj.driver !== "AGENT_HOTFOLDER" && (
                          <p className="text-[11px] font-semibold text-amber-700">
                            Astuce : ce modèle utilise la découpe CutContour. Pour découper sur rouleau continu, sélectionnez une imprimante configurée en mode « Hot Folder PTCreate Pro ».
                          </p>
                        )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                        Quantité d'étiquettes (Série)
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={copies}
                          onChange={(e) => setCopies(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                          className="w-24 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-center text-sm font-extrabold text-slate-900"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {[1, 10, 25, 50].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => setCopies(n)}
                              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                                copies === n
                                  ? "bg-slate-900 text-white"
                                  : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100"
                              }`}
                            >
                              ×{n}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {!draft.id && canEdit && (
                    <p className="text-xs font-semibold text-indigo-700">
                      Modèle brouillon #{draft.code} : il sera automatiquement enregistré dans votre Drive au clic sur Imprimer (ou personnalisez son format dans « Éditeur du modèle »).
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={printing || !printerId || (!draft.id && !canEdit)}
                    onClick={() => void handlePrint()}
                    className="w-full flex items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-fuchsia-600 px-6 py-3.5 text-base font-extrabold text-white shadow-md shadow-indigo-500/20 hover:opacity-95 disabled:opacity-45 cursor-pointer transition"
                  >
                    {printing ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Printer className="h-5 w-5" />
                    )}
                    Imprimer {copies} étiquette{copies > 1 ? "s" : ""} sur{" "}
                    {activePrinterObj?.name ?? "Primera LX610e"}
                  </button>
                </div>
              </div>
            )}

            {/* ==================== TAB 2: TEMPLATE EDITOR ==================== */}
            {mode === "edit" && canEdit && (
              <form onSubmit={(e) => void handleSaveTemplate(e)} className="space-y-5">
                {/* Identity & Format */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <label className="space-y-1">
                    <span className="text-xs font-bold text-slate-700">Numéro Drive *</span>
                    <input
                      type="text"
                      required
                      value={draft.code}
                      onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
                      placeholder="101"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm font-bold text-slate-900"
                    />
                  </label>
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-xs font-bold text-slate-700">Nom de l'étiquette *</span>
                    <input
                      type="text"
                      required
                      value={draft.name}
                      onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                      placeholder="Ex: Amnesia 5g Pot Verre"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-bold text-slate-700">SKU Medusa lié</span>
                    <input
                      type="text"
                      value={draft.medusaSku}
                      onChange={(e) => setDraft((d) => ({ ...d, medusaSku: e.target.value }))}
                      placeholder="Ex: AMN-5G"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold text-slate-900"
                    />
                  </label>
                </div>

                {/* Millimeter Dimensions + Cut Mode */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
                      <Scissors className="h-3.5 w-3.5" />
                      Dimensions (mm exacts) & Découpe LX610e
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {FORMAT_PRESETS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              widthMm: p.w,
                              heightMm: p.h,
                              cutShape: p.cutShape,
                            }))
                          }
                          className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200 hover:bg-indigo-50 hover:text-indigo-700 cursor-pointer"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <label className="space-y-1">
                      <span className="text-xs font-bold text-slate-700">Largeur (mm)</span>
                      <input
                        type="number"
                        min={15}
                        max={210}
                        step={0.5}
                        value={draft.widthMm}
                        onChange={(e) => setDraft((d) => ({ ...d, widthMm: Number(e.target.value) || 70 }))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-bold text-slate-700">Hauteur (mm)</span>
                      <input
                        type="number"
                        min={15}
                        max={300}
                        step={0.5}
                        value={draft.heightMm}
                        onChange={(e) => setDraft((d) => ({ ...d, heightMm: Number(e.target.value) || 45 }))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                      />
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-xs font-bold text-slate-700">Mode de rouleau</span>
                      <select
                        value={draft.cutMode}
                        onChange={(e) => setDraft((d) => ({ ...d, cutMode: e.target.value as LabelCutMode }))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                      >
                        <option value="PRE_DIECUT">Rouleau prédécoupé (impression directe 1:1)</option>
                        <option value="CONTINUOUS_CUT">Rouleau continu + découpe lame (CutContour)</option>
                      </select>
                    </label>
                  </div>

                  {draft.cutMode === "CONTINUOUS_CUT" && (
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <label className="space-y-1">
                        <span className="text-xs font-bold text-fuchsia-800">Forme de découpe CutContour</span>
                        <select
                          value={draft.cutShape}
                          onChange={(e) => setDraft((d) => ({ ...d, cutShape: e.target.value as LabelCutShape }))}
                          className="w-full rounded-xl border border-fuchsia-200 bg-white px-3 py-2 text-sm font-bold"
                        >
                          <option value="ROUNDED">Rectangle coins arrondis</option>
                          <option value="RECTANGLE">Rectangle droit</option>
                          <option value="CIRCLE">Ronde / Ovale</option>
                        </select>
                      </label>
                      {draft.cutShape === "ROUNDED" && (
                        <label className="space-y-1">
                          <span className="text-xs font-bold text-fuchsia-800">Rayon des coins (mm)</span>
                          <input
                            type="number"
                            min={0}
                            max={30}
                            step={0.5}
                            value={draft.cutCornerRadiusMm}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, cutCornerRadiusMm: Number(e.target.value) || 0 }))
                            }
                            className="w-full rounded-xl border border-fuchsia-200 bg-white px-3 py-2 text-sm font-bold"
                          />
                        </label>
                      )}
                    </div>
                  )}
                </div>

                {/* Background Visual (Upload OR Google Drive URL) */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <div className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                    Visuel de fond (PNG / JPG 300 DPI ou lien Google Drive)
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-white px-4 py-3 text-xs font-bold text-slate-700 hover:border-indigo-400 hover:text-indigo-700 cursor-pointer transition">
                        <Upload className="h-4 w-4" />
                        <span>
                          {draft.backgroundDataUrl ? "Remplacer l'image importée" : "Importer un PNG / JPG"}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg"
                          className="hidden"
                          onChange={(e) => handleUploadBackground(e.target.files?.[0] ?? null)}
                        />
                      </label>
                      {draft.backgroundDataUrl && (
                        <button
                          type="button"
                          onClick={() => setDraft((d) => ({ ...d, backgroundDataUrl: null }))}
                          className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Retirer l'image intégrée
                        </button>
                      )}
                    </div>

                    <label className="space-y-1">
                      <span className="text-xs font-bold text-slate-700">
                        Ou lien Google Drive / HTTPS
                      </span>
                      <input
                        type="url"
                        value={draft.backgroundUrl}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            backgroundUrl: e.target.value,
                            backgroundDataUrl: e.target.value ? null : d.backgroundDataUrl,
                          }))
                        }
                        placeholder="https://drive.google.com/file/d/..."
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                      />
                    </label>
                  </div>
                </div>

                {/* Variable Text Fields Builder */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold uppercase tracking-wide text-slate-600">
                      Zones de texte variables ({draft.fields.length})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {FIELD_PRESETS.map((preset) => (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() => addFieldPreset(preset)}
                          className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                        >
                          + {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Field pills */}
                  {draft.fields.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {draft.fields.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setSelectedFieldId(f.id)}
                          className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                            selectedFieldId === f.id
                              ? "bg-slate-900 text-white"
                              : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                          }`}
                        >
                          {f.label} <span className="opacity-60 font-mono">({f.key})</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Selected field properties */}
                  {selectedField && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-slate-800">
                          Réglages de la zone : {selectedField.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeField(selectedField.id)}
                          className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Supprimer
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Libellé</span>
                          <input
                            type="text"
                            value={selectedField.label}
                            onChange={(e) => updateField(selectedField.id, { label: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Clé variable</span>
                          <input
                            type="text"
                            value={selectedField.key}
                            onChange={(e) => updateField(selectedField.id, { key: e.target.value.replace(/\s+/g, "_") })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                          />
                        </label>
                        <label className="space-y-1 sm:col-span-2">
                          <span className="text-[11px] font-bold text-slate-600">
                            Format / Préfixe (ex: Lot : {`{{lot}}`})
                          </span>
                          <input
                            type="text"
                            value={selectedField.template}
                            onChange={(e) => updateField(selectedField.id, { template: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">X (mm)</span>
                          <input
                            type="number"
                            step={0.5}
                            min={0}
                            value={selectedField.xMm}
                            onChange={(e) => updateField(selectedField.id, { xMm: Number(e.target.value) || 0 })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Y (mm)</span>
                          <input
                            type="number"
                            step={0.5}
                            min={0}
                            value={selectedField.yMm}
                            onChange={(e) => updateField(selectedField.id, { yMm: Number(e.target.value) || 0 })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Largeur (mm)</span>
                          <input
                            type="number"
                            step={0.5}
                            min={5}
                            value={selectedField.widthMm}
                            onChange={(e) => updateField(selectedField.id, { widthMm: Number(e.target.value) || 20 })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Taille (pt)</span>
                          <input
                            type="number"
                            min={4}
                            max={72}
                            value={selectedField.fontSizePt}
                            onChange={(e) => updateField(selectedField.id, { fontSizePt: Number(e.target.value) || 9 })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Couleur</span>
                          <input
                            type="color"
                            value={selectedField.color}
                            onChange={(e) => updateField(selectedField.id, { color: e.target.value })}
                            className="h-8 w-full rounded-lg border border-slate-200 bg-white p-0.5 cursor-pointer"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Alignement</span>
                          <select
                            value={selectedField.align}
                            onChange={(e) =>
                              updateField(selectedField.id, {
                                align: e.target.value as "left" | "center" | "right",
                              })
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold"
                          >
                            <option value="left">Gauche</option>
                            <option value="center">Centré</option>
                            <option value="right">Droite</option>
                          </select>
                        </label>
                        <label className="flex items-center gap-2 pt-4 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedField.bold}
                            onChange={(e) => updateField(selectedField.id, { bold: e.target.checked })}
                            className="h-4 w-4 rounded accent-indigo-600"
                          />
                          <span className="text-xs font-bold text-slate-700">Gras</span>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-600">Valeur par défaut</span>
                          <input
                            type="text"
                            value={selectedField.defaultValue}
                            onChange={(e) => {
                              const val = e.target.value
                              updateField(selectedField.id, { defaultValue: val })
                              setVariables((v) => ({ ...v, [selectedField.key]: val }))
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {/* Save CTA */}
                <div className="flex justify-end gap-2">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-6 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer transition"
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {draft.id ? "Enregistrer les modifications" : "Créer dans le Drive"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}
