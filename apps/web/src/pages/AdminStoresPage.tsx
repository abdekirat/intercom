import { useEffect, useState, type FormEvent } from "react"
import {
  CheckCircle2,
  Copy,
  Plus,
  RefreshCw,
  Shield,
  Store,
  Trash2,
  UserPlus,
  Wifi,
} from "lucide-react"
import type { StoreRole, StoreSummaryDTO, UserSummaryDTO } from "@intercom/shared"
import { useApp } from "../context/AppContext"
import { api, ApiError } from "../lib/api"

const ROLE_LABELS: Record<StoreRole, string> = {
  STORE_ADMIN: "Admin Boutique",
  MANAGER: "Responsable Logistique",
  PREPARER: "Préparateur",
}

export function AdminStoresPage() {
  const { user, stores, refreshStores } = useApp()
  const [users, setUsers] = useState<UserSummaryDTO[]>([])
  const [selectedStore, setSelectedStore] = useState<StoreSummaryDTO | null>(null)
  const [members, setMembers] = useState<
    Array<{ id: string; userId: string; name: string; email: string; role: StoreRole }>
  >([])
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Add Store form
  const [showCreate, setShowCreate] = useState(false)
  const [createdWebhook, setCreatedWebhook] = useState<{ url: string; secret: string } | null>(null)
  const [form, setForm] = useState({
    name: "",
    slug: "",
    color: "#2563eb",
    medusaUrl: "https://",
    medusaApiKey: "",
    shippingProvider: "MOCK" as "MOCK" | "COLISSIMO_DIRECT",
    colissimoContractNumber: "",
    colissimoPassword: "",
    colissimoProductCode: "DOM",
    companyName: "",
    line2: "",
    postalCode: "",
    city: "",
    countryCode: "FR",
    email: "",
  })

  // Add Member form
  const [newMemberUserId, setNewMemberUserId] = useState("")
  const [newMemberRole, setNewMemberRole] = useState<StoreRole>("PREPARER")

  useEffect(() => {
    api
      .listUsers()
      .then((res) => setUsers(res.users))
      .catch(() => {})
  }, [])

  const openMembers = async (store: StoreSummaryDTO) => {
    setSelectedStore(store)
    const res = await api.listStoreMembers(store.id)
    setMembers(res.members)
  }

  const handleTest = async (storeId: string) => {
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      const res = await api.testStoreConnection(storeId)
      setStatusMessage(`Connexion Medusa v2 réussie (${res.orderCountSample} commandes détectées).`)
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Test de connexion échoué")
    }
  }

  const handleSync = async (storeId: string) => {
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      const res = await api.syncStore(storeId)
      await refreshStores()
      setStatusMessage(
        `Synchronisation terminée : ${res.synced} commandes vérifiées (${res.created} nouvelles).`
      )
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Synchronisation échouée")
    }
  }

  const handleCreateStore = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    try {
      const res = await api.createStore({
        name: form.name,
        slug: form.slug,
        color: form.color,
        medusaUrl: form.medusaUrl,
        medusaApiKey: form.medusaApiKey,
        shippingProvider: form.shippingProvider,
        colissimoContractNumber: form.colissimoContractNumber || undefined,
        colissimoPassword: form.colissimoPassword || undefined,
        colissimoProductCode: form.colissimoProductCode,
        senderAddress: {
          companyName: form.companyName,
          firstName: "",
          lastName: "",
          line2: form.line2,
          line3: "",
          postalCode: form.postalCode,
          city: form.city,
          countryCode: form.countryCode,
          phoneNumber: "",
          email: form.email || undefined,
        },
        syncIntervalSec: 90,
      })
      setCreatedWebhook({ url: res.webhookUrl, secret: res.webhookSecret })
      setShowCreate(false)
      await refreshStores()
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Création impossible")
    }
  }

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedStore || !newMemberUserId) return
    await api.upsertStoreMember(selectedStore.id, newMemberUserId, newMemberRole)
    await openMembers(selectedStore)
    setNewMemberUserId("")
  }

  const handleRemoveMember = async (userId: string) => {
    if (!selectedStore) return
    await api.removeStoreMember(selectedStore.id, userId)
    await openMembers(selectedStore)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">Projets & Boutiques Medusa v2</h1>
          <p className="text-sm text-slate-500">
            Configurez vos backends Medusa v2, comptes Colissimo par boutique et rôles utilisateurs.
          </p>
        </div>

        {user?.globalRole === "SUPER_ADMIN" && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-2 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="h-5 w-5" />
            Nouveau projet Medusa v2
          </button>
        )}
      </div>

      {statusMessage && (
        <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 p-4 text-sm font-bold text-emerald-800 ring-1 ring-emerald-200">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-2xl bg-rose-50 p-4 text-sm font-bold text-rose-800 ring-1 ring-rose-200">
          {errorMessage}
        </div>
      )}

      {createdWebhook && (
        <div className="rounded-3xl bg-sky-50 p-5 ring-2 ring-sky-300 space-y-2">
          <h3 className="text-base font-extrabold text-sky-950">
            Boutique créée — Configuration Webhook Medusa v2 (à copier maintenant)
          </h3>
          <p className="text-xs text-sky-900">
            Renseignez ces deux variables dans votre backend Medusa v2 avec le subscriber fourni dans{" "}
            <code>packages/medusa-webhook-subscriber</code> :
          </p>
          <div className="space-y-1.5 font-mono text-xs bg-white rounded-xl p-3 ring-1 ring-sky-200">
            <div className="flex items-center justify-between gap-2">
              <span>INTERCOM_WEBHOOK_URL={createdWebhook.url}</span>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(createdWebhook.url)}
                className="text-sky-600 hover:text-sky-800 cursor-pointer"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>INTERCOM_WEBHOOK_SECRET={createdWebhook.secret}</span>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(createdWebhook.secret)}
                className="text-sky-600 hover:text-sky-800 cursor-pointer"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreateStore}
          className="rounded-3xl bg-white p-6 ring-1 ring-slate-200 space-y-4 shadow-sm"
        >
          <h2 className="text-lg font-extrabold text-slate-950">Connecter un backend Medusa v2</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-sm font-semibold">
              <span>Nom du projet</span>
              <input
                required
                value={form.name}
                onChange={(e) =>
                  setForm({
                    ...form,
                    name: e.target.value,
                    slug: e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, "-")
                      .replace(/(^-|-$)/g, ""),
                  })
                }
                placeholder="Ma Boutique FR"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Slug</span>
              <input
                required
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                placeholder="ma-boutique-fr"
                className="w-full h-11 rounded-xl border border-slate-300 px-3 font-mono"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Couleur badge</span>
              <input
                type="color"
                value={form.color}
                onChange={(e) => setForm({ ...form, color: e.target.value })}
                className="w-full h-11 rounded-xl border border-slate-300 px-2"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold md:col-span-2">
              <span>URL Backend Medusa v2</span>
              <input
                required
                type="url"
                value={form.medusaUrl}
                onChange={(e) => setForm({ ...form, medusaUrl: e.target.value })}
                placeholder="https://api.maboutique.fr"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Clé API Secrète Medusa (sk_...)</span>
              <input
                required
                type="password"
                value={form.medusaApiKey}
                onChange={(e) => setForm({ ...form, medusaApiKey: e.target.value })}
                placeholder="sk_..."
                className="w-full h-11 rounded-xl border border-slate-300 px-3 font-mono"
              />
            </label>
          </div>

          <hr className="border-slate-200" />
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
            Expéditeur & Colissimo (10×15)
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-sm font-semibold">
              <span>Mode d'affranchissement</span>
              <select
                value={form.shippingProvider}
                onChange={(e) =>
                  setForm({
                    ...form,
                    shippingProvider: e.target.value as "MOCK" | "COLISSIMO_DIRECT",
                  })
                }
                className="w-full h-11 rounded-xl border border-slate-300 px-3 bg-white"
              >
                <option value="MOCK">Mode Test (PDF 10×15 simulé)</option>
                <option value="COLISSIMO_DIRECT">Colissimo Pro (API directe La Poste)</option>
              </select>
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Code produit Colissimo</span>
              <input
                value={form.colissimoProductCode}
                onChange={(e) => setForm({ ...form, colissimoProductCode: e.target.value })}
                placeholder="DOM / DOS"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            {form.shippingProvider === "COLISSIMO_DIRECT" && (
              <>
                <label className="space-y-1 text-sm font-semibold">
                  <span>N° Contrat Colissimo</span>
                  <input
                    required
                    value={form.colissimoContractNumber}
                    onChange={(e) => setForm({ ...form, colissimoContractNumber: e.target.value })}
                    className="w-full h-11 rounded-xl border border-slate-300 px-3"
                  />
                </label>
                <label className="space-y-1 text-sm font-semibold">
                  <span>Mot de passe Colissimo</span>
                  <input
                    required
                    type="password"
                    value={form.colissimoPassword}
                    onChange={(e) => setForm({ ...form, colissimoPassword: e.target.value })}
                    className="w-full h-11 rounded-xl border border-slate-300 px-3"
                  />
                </label>
              </>
            )}
            <label className="space-y-1 text-sm font-semibold">
              <span>Raison sociale expéditeur</span>
              <input
                required
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                placeholder="Ma Société SAS"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Adresse expéditeur</span>
              <input
                required
                value={form.line2}
                onChange={(e) => setForm({ ...form, line2: e.target.value })}
                placeholder="10 Rue de l'Entrepôt"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Code postal</span>
              <input
                required
                value={form.postalCode}
                onChange={(e) => setForm({ ...form, postalCode: e.target.value })}
                placeholder="75011"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Ville</span>
              <input
                required
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                placeholder="Paris"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="rounded-xl bg-slate-950 px-6 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              Enregistrer le projet
            </button>
          </div>
        </form>
      )}

      {/* Stores List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {stores.map((store) => (
          <div
            key={store.id}
            className="rounded-3xl bg-white p-5 ring-1 ring-slate-200 space-y-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-2xl text-white"
                  style={{ backgroundColor: store.color }}
                >
                  <Store className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-950">{store.name}</h3>
                  <p className="text-xs font-mono text-slate-500">{store.medusaUrl}</p>
                </div>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
                {store.shippingProvider === "COLISSIMO_DIRECT"
                  ? `Colissimo (${store.colissimoProductCode})`
                  : "Étiquettes Test 10×15"}
              </span>
            </div>

            <div className="text-xs text-slate-600 bg-slate-50 rounded-2xl p-3 space-y-1">
              <div>
                <strong>Expéditeur :</strong> {store.senderAddress.companyName} —{" "}
                {store.senderAddress.line2}, {store.senderAddress.postalCode}{" "}
                {store.senderAddress.city}
              </div>
              <div>
                <strong>Dernière synchro :</strong>{" "}
                {store.lastSyncedAt
                  ? new Date(store.lastSyncedAt).toLocaleString("fr-FR")
                  : "Jamais"}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleTest(store.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200 cursor-pointer"
              >
                <Wifi className="h-4 w-4" />
                Tester Medusa
              </button>
              <button
                type="button"
                onClick={() => void handleSync(store.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                Synchroniser
              </button>
              <button
                type="button"
                onClick={() => void openMembers(store)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-900 hover:bg-sky-100 cursor-pointer"
              >
                <Shield className="h-4 w-4" />
                Rôles équipe
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Per-Store RBAC Drawer */}
      {selectedStore && (
        <div className="rounded-3xl bg-white p-6 ring-2 ring-sky-400 space-y-4 shadow-md">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-slate-950">
              Rôles par boutique — {selectedStore.name}
            </h2>
            <button
              type="button"
              onClick={() => setSelectedStore(null)}
              className="text-sm font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Fermer
            </button>
          </div>

          <form onSubmit={handleAddMember} className="flex flex-wrap gap-2">
            <select
              required
              value={newMemberUserId}
              onChange={(e) => setNewMemberUserId(e.target.value)}
              className="h-11 flex-1 min-w-[200px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
            >
              <option value="">Choisir un utilisateur…</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
            <select
              value={newMemberRole}
              onChange={(e) => setNewMemberRole(e.target.value as StoreRole)}
              className="h-11 rounded-xl border border-slate-300 px-3 text-sm bg-white"
            >
              <option value="PREPARER">Préparateur</option>
              <option value="MANAGER">Responsable Logistique</option>
              <option value="STORE_ADMIN">Admin Boutique</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-2 h-11 rounded-xl bg-slate-950 px-4 text-sm font-bold text-white cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              Assigner
            </button>
          </form>

          <div className="divide-y divide-slate-100">
            {members.map((m) => (
              <div key={m.id} className="flex items-center justify-between py-3">
                <div>
                  <div className="text-sm font-bold text-slate-900">{m.name}</div>
                  <div className="text-xs text-slate-500">{m.email}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
                    {ROLE_LABELS[m.role]}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleRemoveMember(m.userId)}
                    className="text-rose-500 hover:text-rose-700 cursor-pointer"
                    title="Retirer de cette boutique"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
