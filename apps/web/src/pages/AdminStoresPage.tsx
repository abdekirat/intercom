import { useCallback, useEffect, useState, type FormEvent } from "react"
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Store,
  Trash2,
  UserPlus,
  Users,
  Webhook,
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

const EMPTY_FORM = {
  name: "",
  slug: "",
  color: "#2563eb",
  medusaUrl: "http://localhost:9000",
  allowInsecureTls: false,
  medusaAuthType: "EMAIL_PASSWORD" as "API_KEY" | "EMAIL_PASSWORD",
  medusaApiKey: "",
  medusaAdminEmail: "",
  medusaAdminPassword: "",
  shippingProvider: "MOCK" as "MOCK" | "COLISSIMO_DIRECT",
  colissimoContractNumber: "",
  colissimoPassword: "",
  colissimoProductCode: "DOM",
  companyName: "",
  line2: "",
  line3: "",
  postalCode: "",
  city: "",
  countryCode: "FR",
  phoneNumber: "",
  email: "",
  alertEmail: "",
  syncIntervalSec: 15,
  autoSync: true,
}

export function AdminStoresPage() {
  const { user, stores, refreshStores } = useApp()
  const [users, setUsers] = useState<UserSummaryDTO[]>([])
  const [selectedStore, setSelectedStore] = useState<StoreSummaryDTO | null>(null)
  const [members, setMembers] = useState<
    Array<{ id: string; userId: string; name: string; email: string; role: StoreRole }>
  >([])
  const [webhookDrawer, setWebhookDrawer] = useState<{
    storeName: string
    storeId: string
    webhookUrl: string
    webhookSecret: string
  } | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Create / Edit Store form
  const [showForm, setShowForm] = useState(false)
  const [editingStoreId, setEditingStoreId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [testingDraft, setTestingDraft] = useState(false)
  const [savingStore, setSavingStore] = useState(false)
  const [busyStoreId, setBusyStoreId] = useState<string | null>(null)

  // Add Member & Create User forms
  const [newMemberUserId, setNewMemberUserId] = useState("")
  const [newMemberRole, setNewMemberRole] = useState<StoreRole>("PREPARER")
  const [showCreateUser, setShowCreateUser] = useState(false)
  const [newUserForm, setNewUserForm] = useState({
    name: "",
    email: "",
    password: "",
    pin: "",
    globalRole: "USER" as "USER" | "SUPER_ADMIN",
  })

  const loadUsers = useCallback(async () => {
    try {
      const res = await api.listUsers()
      setUsers(res.users)
    } catch {
      // Non-admin user
    }
  }, [])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  const openCreateForm = () => {
    setEditingStoreId(null)
    setForm(EMPTY_FORM)
    setShowForm(true)
    setErrorMessage(null)
    setStatusMessage(null)
  }

  const openEditForm = (store: StoreSummaryDTO) => {
    setEditingStoreId(store.id)
    setForm({
      name: store.name,
      slug: store.slug,
      color: store.color,
      medusaUrl: store.medusaUrl,
      allowInsecureTls: Boolean(store.allowInsecureTls),
      medusaAuthType: store.medusaAuthType ?? "API_KEY",
      medusaApiKey: "", // Leave blank to keep existing encrypted key
      medusaAdminEmail: store.medusaAdminEmail ?? "",
      medusaAdminPassword: "",
      shippingProvider: store.shippingProvider,
      colissimoContractNumber: "",
      colissimoPassword: "",
      colissimoProductCode: store.colissimoProductCode,
      companyName: store.senderAddress.companyName,
      line2: store.senderAddress.line2,
      line3: store.senderAddress.line3 ?? "",
      postalCode: store.senderAddress.postalCode,
      city: store.senderAddress.city,
      countryCode: store.senderAddress.countryCode,
      phoneNumber: store.senderAddress.phoneNumber ?? "",
      email: store.senderAddress.email ?? "",
      alertEmail: store.alertEmail ?? "",
      syncIntervalSec: store.syncIntervalSec,
      autoSync: true,
    })
    setShowForm(true)
    setErrorMessage(null)
    setStatusMessage(null)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const openMembers = async (store: StoreSummaryDTO) => {
    setSelectedStore(store)
    const res = await api.listStoreMembers(store.id)
    setMembers(res.members)
  }

  const openWebhookDrawer = async (store: StoreSummaryDTO) => {
    setErrorMessage(null)
    try {
      const info = await api.getStoreWebhookInfo(store.id)
      setWebhookDrawer({
        storeId: store.id,
        storeName: store.name,
        ...info,
      })
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Impossible de lire le webhook")
    }
  }

  const handleRotateWebhookSecret = async () => {
    if (!webhookDrawer) return
    const info = await api.rotateStoreWebhookSecret(webhookDrawer.storeId)
    setWebhookDrawer({ ...webhookDrawer, ...info })
    setStatusMessage("Nouveau secret HMAC généré. Pensez à le mettre à jour dans Medusa v2.")
  }

  const handleTestDraft = async () => {
    if (!form.medusaUrl) {
      setErrorMessage("Renseignez l'URL Medusa v2 pour tester.")
      return
    }
    if (form.medusaAuthType === "API_KEY" && !form.medusaApiKey.trim()) {
      setErrorMessage("Renseignez votre Secret API Key Medusa (sk_...) pour tester.")
      return
    }
    if (
      form.medusaAuthType === "EMAIL_PASSWORD" &&
      (!form.medusaAdminEmail.trim() || !form.medusaAdminPassword)
    ) {
      setErrorMessage("Renseignez l'email et le mot de passe du compte Admin Medusa pour tester.")
      return
    }
    setTestingDraft(true)
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      const res = await api.testDraftStoreConnection({
        medusaUrl: form.medusaUrl,
        medusaAuthType: form.medusaAuthType,
        medusaApiKey: form.medusaAuthType === "API_KEY" ? form.medusaApiKey.trim() : undefined,
        medusaAdminEmail:
          form.medusaAuthType === "EMAIL_PASSWORD" ? form.medusaAdminEmail.trim() : undefined,
        medusaAdminPassword:
          form.medusaAuthType === "EMAIL_PASSWORD" ? form.medusaAdminPassword : undefined,
        allowInsecureTls: form.allowInsecureTls,
      })
      setStatusMessage(
        `Connexion Medusa v2 validée ! (${res.orderCountSample} commande(s) détectée(s) sur ce backend).`
      )
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Test de connexion échoué")
    } finally {
      setTestingDraft(false)
    }
  }

  const handleTest = async (storeId: string) => {
    setBusyStoreId(storeId)
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      const res = await api.testStoreConnection(storeId)
      setStatusMessage(
        `Connexion Medusa v2 réussie (${res.orderCountSample} commande(s) détectée(s)).`
      )
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Test de connexion échoué")
    } finally {
      setBusyStoreId(null)
    }
  }

  const handleSync = async (storeId: string) => {
    setBusyStoreId(storeId)
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      const res = await api.syncStore(storeId)
      await refreshStores()
      setStatusMessage(
        `Synchronisation terminée : ${res.synced} commande(s) lue(s) depuis Medusa (${res.created} nouvelle(s)).`
      )
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Synchronisation échouée")
    } finally {
      setBusyStoreId(null)
    }
  }

  const handleDeleteStore = async (store: StoreSummaryDTO) => {
    const confirmed = window.confirm(
      `Supprimer le projet "${store.name}" ainsi que ses commandes synchronisées dans Intercom ? (Aucune donnée n'est supprimée dans Medusa.)`
    )
    if (!confirmed) return
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      await api.deleteStore(store.id)
      if (selectedStore?.id === store.id) setSelectedStore(null)
      if (webhookDrawer?.storeId === store.id) setWebhookDrawer(null)
      await refreshStores()
      setStatusMessage(`Projet "${store.name}" supprimé d'Intercom.`)
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Suppression impossible")
    }
  }

  const handleSaveStore = async (e: FormEvent) => {
    e.preventDefault()
    setSavingStore(true)
    setErrorMessage(null)
    setStatusMessage(null)

    const senderAddress = {
      companyName: form.companyName,
      firstName: "",
      lastName: "",
      line2: form.line2,
      line3: form.line3,
      postalCode: form.postalCode,
      city: form.city,
      countryCode: form.countryCode,
      phoneNumber: form.phoneNumber,
      email: form.email || undefined,
    }

    try {
      if (editingStoreId) {
        await api.updateStore(editingStoreId, {
          name: form.name,
          slug: form.slug,
          color: form.color,
          medusaUrl: form.medusaUrl,
          allowInsecureTls: form.allowInsecureTls,
          medusaAuthType: form.medusaAuthType,
          ...(form.medusaAuthType === "API_KEY" && form.medusaApiKey.trim()
            ? { medusaApiKey: form.medusaApiKey.trim() }
            : {}),
          ...(form.medusaAuthType === "EMAIL_PASSWORD" &&
          form.medusaAdminEmail.trim() &&
          form.medusaAdminPassword
            ? {
                medusaAdminEmail: form.medusaAdminEmail.trim(),
                medusaAdminPassword: form.medusaAdminPassword,
              }
            : {}),
          shippingProvider: form.shippingProvider,
          ...(form.colissimoContractNumber.trim()
            ? { colissimoContractNumber: form.colissimoContractNumber.trim() }
            : {}),
          ...(form.colissimoPassword ? { colissimoPassword: form.colissimoPassword } : {}),
          colissimoProductCode: form.colissimoProductCode,
          senderAddress,
          alertEmail: form.alertEmail.trim(),
          syncIntervalSec: form.syncIntervalSec,
        })
        await refreshStores()
        setShowForm(false)
        setEditingStoreId(null)
        setStatusMessage(
          `Boutique "${form.name}" mise à jour. Cliquez sur "Synchroniser" pour importer ses commandes Medusa.`
        )
      } else {
        const res = await api.createStore({
          name: form.name,
          slug: form.slug,
          color: form.color,
          medusaUrl: form.medusaUrl,
          allowInsecureTls: form.allowInsecureTls,
          medusaAuthType: form.medusaAuthType,
          medusaApiKey: form.medusaAuthType === "API_KEY" ? form.medusaApiKey.trim() : undefined,
          medusaAdminEmail:
            form.medusaAuthType === "EMAIL_PASSWORD" ? form.medusaAdminEmail.trim() : undefined,
          medusaAdminPassword:
            form.medusaAuthType === "EMAIL_PASSWORD" ? form.medusaAdminPassword : undefined,
          shippingProvider: form.shippingProvider,
          colissimoContractNumber: form.colissimoContractNumber.trim() || undefined,
          colissimoPassword: form.colissimoPassword || undefined,
          colissimoProductCode: form.colissimoProductCode,
          senderAddress,
          alertEmail: form.alertEmail.trim() || undefined,
          syncIntervalSec: form.syncIntervalSec,
          autoSync: form.autoSync,
        })
        setWebhookDrawer({
          storeId: res.store.id,
          storeName: res.store.name,
          webhookUrl: res.webhookUrl,
          webhookSecret: res.webhookSecret,
        })
        setShowForm(false)
        await refreshStores()
        if (res.initialSync) {
          setStatusMessage(
            `Projet "${res.store.name}" connecté ! ${res.initialSync.synced} commande(s) synchronisée(s) (${res.initialSync.created} nouvelle(s)).`
          )
        } else if (res.initialSyncError) {
          setErrorMessage(
            `Projet enregistré, mais la synchronisation initiale a échoué : ${res.initialSyncError}`
          )
        } else {
          setStatusMessage(`Projet "${res.store.name}" enregistré.`)
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Enregistrement impossible")
    } finally {
      setSavingStore(false)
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

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    try {
      await api.createUser({
        name: newUserForm.name,
        email: newUserForm.email,
        password: newUserForm.password,
        pin: newUserForm.pin || undefined,
        globalRole: newUserForm.globalRole,
      })
      setNewUserForm({ name: "", email: "", password: "", pin: "", globalRole: "USER" })
      setShowCreateUser(false)
      await loadUsers()
      setStatusMessage("Utilisateur créé ! Vous pouvez maintenant l'assigner à une ou plusieurs boutiques.")
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "Impossible de créer l'utilisateur")
    }
  }

  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text)
    setStatusMessage("Copié dans le presse-papiers.")
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">Projets & Boutiques Medusa v2</h1>
          <p className="text-sm text-slate-500">
            Connectez vos vrais backends Medusa v2, synchronisez vos commandes et gérez les rôles par boutique.
          </p>
        </div>

        {user?.globalRole === "SUPER_ADMIN" && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowCreateUser((v) => !v)}
              className="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm font-bold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50 cursor-pointer"
            >
              <Users className="h-4 w-4" />
              Nouvel utilisateur
            </button>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-2 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-bold text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-5 w-5" />
              Connecter un Medusa v2
            </button>
          </div>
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

      {/* Create Real User Form */}
      {showCreateUser && user?.globalRole === "SUPER_ADMIN" && (
        <form
          onSubmit={handleCreateUser}
          className="rounded-3xl bg-white p-6 ring-2 ring-slate-300 space-y-4 shadow-sm"
        >
          <h2 className="text-lg font-extrabold text-slate-950">
            Créer un compte utilisateur (Préparateur / Responsable / Admin)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <label className="space-y-1 text-sm font-semibold">
              <span>Nom complet</span>
              <input
                required
                value={newUserForm.name}
                onChange={(e) => setNewUserForm({ ...newUserForm, name: e.target.value })}
                placeholder="Marie Entrepôt"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Email</span>
              <input
                required
                type="email"
                value={newUserForm.email}
                onChange={(e) => setNewUserForm({ ...newUserForm, email: e.target.value })}
                placeholder="marie@entreprise.fr"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Mot de passe</span>
              <input
                required
                type="password"
                minLength={6}
                value={newUserForm.password}
                onChange={(e) => setNewUserForm({ ...newUserForm, password: e.target.value })}
                placeholder="6+ caractères"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>PIN Tablette (optionnel)</span>
              <input
                pattern="\d{4,6}"
                value={newUserForm.pin}
                onChange={(e) => setNewUserForm({ ...newUserForm, pin: e.target.value })}
                placeholder="4 à 6 chiffres"
                className="w-full h-11 rounded-xl border border-slate-300 px-3 font-mono"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Accès global</span>
              <select
                value={newUserForm.globalRole}
                onChange={(e) =>
                  setNewUserForm({
                    ...newUserForm,
                    globalRole: e.target.value as "USER" | "SUPER_ADMIN",
                  })
                }
                className="w-full h-11 rounded-xl border border-slate-300 px-3 bg-white"
              >
                <option value="USER">Par boutique (RBAC)</option>
                <option value="SUPER_ADMIN">Super Admin (toutes)</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateUser(false)}
              className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="rounded-xl bg-slate-950 px-5 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              Créer le compte
            </button>
          </div>
        </form>
      )}

      {/* Webhook Configuration Drawer */}
      {webhookDrawer && (
        <div className="rounded-3xl bg-sky-50 p-6 ring-2 ring-sky-400 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-lg font-extrabold text-sky-950">
                Webhook temps réel Medusa v2 — {webhookDrawer.storeName}
              </h3>
              <p className="text-xs text-sky-900">
                Copiez <code>packages/medusa-webhook-subscriber/intercom-webhook.ts</code> dans{" "}
                <code>src/subscribers/</code> de votre backend Medusa v2 puis ajoutez ces variables dans son <code>.env</code> :
              </p>
            </div>
            <button
              type="button"
              onClick={() => setWebhookDrawer(null)}
              className="text-sm font-bold text-sky-800 hover:underline cursor-pointer"
            >
              Fermer
            </button>
          </div>

          <div className="space-y-2 font-mono text-xs bg-white rounded-2xl p-4 ring-1 ring-sky-200">
            <div className="flex items-center justify-between gap-3">
              <span className="break-all">INTERCOM_WEBHOOK_URL={webhookDrawer.webhookUrl}</span>
              <button
                type="button"
                onClick={() => copyText(webhookDrawer.webhookUrl)}
                className="shrink-0 rounded-lg bg-sky-100 p-1.5 text-sky-800 hover:bg-sky-200 cursor-pointer"
                title="Copier l'URL"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="break-all">
                INTERCOM_WEBHOOK_SECRET={webhookDrawer.webhookSecret}
              </span>
              <button
                type="button"
                onClick={() => copyText(webhookDrawer.webhookSecret)}
                className="shrink-0 rounded-lg bg-sky-100 p-1.5 text-sky-800 hover:bg-sky-200 cursor-pointer"
                title="Copier le secret"
              >
                <Copy className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-sky-900">
              Même sans installer le webhook tout de suite, Intercom synchronise déjà automatiquement les commandes via l'API Admin Medusa v2 toutes les 90 s (et via le bouton « Synchroniser »).
            </span>
            <button
              type="button"
              onClick={() => void handleRotateWebhookSecret()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-sky-900 ring-1 ring-sky-300 hover:bg-sky-100 cursor-pointer"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Régénérer le secret
            </button>
          </div>
        </div>
      )}

      {/* Create / Edit Real Medusa v2 Store Form */}
      {showForm && (
        <form
          onSubmit={handleSaveStore}
          className="rounded-3xl bg-white p-6 ring-2 ring-sky-400 space-y-5 shadow-md"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-extrabold text-slate-950">
                {editingStoreId
                  ? `Modifier le projet — ${form.name}`
                  : "Connecter un vrai backend Medusa v2"}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dans Medusa Admin : <strong>Settings → Secret API Keys → Create</strong> pour obtenir votre clé <code>sk_...</code>
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                setEditingStoreId(null)
              }}
              className="text-sm font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Fermer
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-sm font-semibold">
              <span>Nom du projet / boutique</span>
              <input
                required
                value={form.name}
                onChange={(e) =>
                  setForm({
                    ...form,
                    name: e.target.value,
                    ...(editingStoreId
                      ? {}
                      : {
                          slug: e.target.value
                            .toLowerCase()
                            .normalize("NFD")
                            .replace(/[\u0300-\u036f]/g, "")
                            .replace(/[^a-z0-9]+/g, "-")
                            .replace(/(^-|-$)/g, ""),
                        }),
                  })
                }
                placeholder="Ma Boutique Principale"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Identifiant (slug)</span>
              <input
                required
                value={form.slug}
                onChange={(e) => setForm({ ...form, slug: e.target.value })}
                placeholder="ma-boutique"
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
              <span>URL du Backend Medusa v2</span>
              <input
                required
                type="url"
                value={form.medusaUrl}
                onChange={(e) => setForm({ ...form, medusaUrl: e.target.value })}
                placeholder="https://preprod-1.greenbeu.fr ou http://localhost:9000"
                className="w-full h-11 rounded-xl border border-slate-300 px-3 font-mono text-sm"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Méthode d'authentification Medusa</span>
              <select
                value={form.medusaAuthType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    medusaAuthType: e.target.value as "API_KEY" | "EMAIL_PASSWORD",
                  })
                }
                className="w-full h-11 rounded-xl border border-slate-300 px-3 bg-white"
              >
                <option value="EMAIL_PASSWORD">Compte Admin Medusa (Email + Mot de passe)</option>
                <option value="API_KEY">Secret API Key (sk_...)</option>
              </select>
            </label>

            {form.medusaAuthType === "EMAIL_PASSWORD" ? (
              <>
                <label className="space-y-1 text-sm font-semibold md:col-span-2">
                  <span>Email Admin Medusa (Super Admin ou Admin boutique)</span>
                  <input
                    required={!editingStoreId}
                    type="email"
                    value={form.medusaAdminEmail}
                    onChange={(e) => setForm({ ...form, medusaAdminEmail: e.target.value })}
                    placeholder="admin@maboutique.fr"
                    className="w-full h-11 rounded-xl border border-slate-300 px-3"
                  />
                </label>
                <label className="space-y-1 text-sm font-semibold">
                  <span>
                    Mot de passe Admin Medusa{" "}
                    {editingStoreId && (
                      <span className="text-xs font-normal text-slate-400">(vide = inchangé)</span>
                    )}
                  </span>
                  <input
                    required={!editingStoreId}
                    type="password"
                    value={form.medusaAdminPassword}
                    onChange={(e) => setForm({ ...form, medusaAdminPassword: e.target.value })}
                    placeholder={editingStoreId ? "Laisser vide pour conserver" : "••••••••"}
                    className="w-full h-11 rounded-xl border border-slate-300 px-3"
                  />
                </label>
              </>
            ) : (
              <label className="space-y-1 text-sm font-semibold md:col-span-3">
                <span>
                  Secret API Key Medusa (sk_...){" "}
                  {editingStoreId && (
                    <span className="text-xs font-normal text-slate-400">(vide = inchangée)</span>
                  )}
                </span>
                <input
                  required={!editingStoreId}
                  type="password"
                  value={form.medusaApiKey}
                  onChange={(e) => setForm({ ...form, medusaApiKey: e.target.value })}
                  placeholder={editingStoreId ? "Laisser vide pour conserver" : "sk_..."}
                  className="w-full h-11 rounded-xl border border-slate-300 px-3 font-mono text-sm"
                />
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200">
            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowInsecureTls}
                onChange={(e) => setForm({ ...form, allowInsecureTls: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300"
              />
              <span>
                Accepter un certificat SSL auto-signé (serveur préprod / staging uniquement)
              </span>
            </label>
            <button
              type="button"
              disabled={testingDraft || !form.medusaUrl}
              onClick={() => void handleTestDraft()}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
            >
              <Wifi className="h-4 w-4" />
              {testingDraft ? "Test en cours…" : "Tester cette connexion Medusa"}
            </button>
          </div>

          <hr className="border-slate-200" />
          <h3 className="text-sm font-extrabold uppercase tracking-wider text-slate-500">
            Expéditeur & Affranchissement Colissimo (10×15)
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
                <option value="MOCK">Mode Test (PDF 10×15 simulé gratuit)</option>
                <option value="COLISSIMO_DIRECT">Colissimo Pro (API directe La Poste)</option>
              </select>
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Code produit Colissimo</span>
              <input
                value={form.colissimoProductCode}
                onChange={(e) => setForm({ ...form, colissimoProductCode: e.target.value })}
                placeholder="DOM (sans signature) / DOS (avec)"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Intervalle synchro secours (sec)</span>
              <input
                type="number"
                min={10}
                max={3600}
                value={form.syncIntervalSec}
                onChange={(e) =>
                  setForm({ ...form, syncIntervalSec: Math.max(10, Number(e.target.value) || 15) })
                }
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>

            {form.shippingProvider === "COLISSIMO_DIRECT" && (
              <>
                <label className="space-y-1 text-sm font-semibold">
                  <span>
                    N° Contrat Colissimo{" "}
                    {editingStoreId && (
                      <span className="text-xs font-normal text-slate-400">(vide = inchangé)</span>
                    )}
                  </span>
                  <input
                    required={!editingStoreId}
                    value={form.colissimoContractNumber}
                    onChange={(e) => setForm({ ...form, colissimoContractNumber: e.target.value })}
                    className="w-full h-11 rounded-xl border border-slate-300 px-3"
                  />
                </label>
                <label className="space-y-1 text-sm font-semibold">
                  <span>
                    Mot de passe Colissimo{" "}
                    {editingStoreId && (
                      <span className="text-xs font-normal text-slate-400">(vide = inchangé)</span>
                    )}
                  </span>
                  <input
                    required={!editingStoreId}
                    type="password"
                    value={form.colissimoPassword}
                    onChange={(e) => setForm({ ...form, colissimoPassword: e.target.value })}
                    className="w-full h-11 rounded-xl border border-slate-300 px-3"
                  />
                </label>
                <div className="hidden md:block" />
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
            <label className="space-y-1 text-sm font-semibold">
              <span>Téléphone expéditeur</span>
              <input
                value={form.phoneNumber}
                onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                placeholder="0142000000"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Email expéditeur (étiquette)</span>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="logistique@maboutique.fr"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold md:col-span-3">
              <span>Email d'alerte urgence (&gt; 4h sans expédition)</span>
              <input
                type="email"
                value={form.alertEmail}
                onChange={(e) => setForm({ ...form, alertEmail: e.target.value })}
                placeholder="responsable@maboutique.fr (laisser vide = variable URGENT_ALERT_EMAIL / Admins)"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
          </div>

          {!editingStoreId && (
            <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={form.autoSync}
                onChange={(e) => setForm({ ...form, autoSync: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300"
              />
              <span>Importer immédiatement les commandes existantes de ce backend Medusa v2</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                setEditingStoreId(null)
              }}
              className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={savingStore}
              className="rounded-xl bg-slate-950 px-6 py-2.5 text-sm font-bold text-white disabled:opacity-40 cursor-pointer"
            >
              {savingStore
                ? "Enregistrement…"
                : editingStoreId
                  ? "Mettre à jour la boutique"
                  : "Enregistrer & Connecter"}
            </button>
          </div>
        </form>
      )}

      {/* Stores Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {stores.map((store) => {
          const isDemo = store.medusaUrl.includes("demo.medusa.local")
          const isBusy = busyStoreId === store.id
          return (
            <div
              key={store.id}
              className={`rounded-3xl bg-white p-5 space-y-4 shadow-sm ring-1 ${
                isDemo ? "ring-amber-300" : "ring-slate-200"
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-white"
                    style={{ backgroundColor: store.color }}
                  >
                    <Store className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-black text-slate-950 truncate">{store.name}</h3>
                      {isDemo && (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-900">
                          DÉMO
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-slate-500 truncate">{store.medusaUrl}</p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
                  {store.shippingProvider === "COLISSIMO_DIRECT"
                    ? `Colissimo (${store.colissimoProductCode})`
                    : "PDF Test 10×15"}
                </span>
              </div>

              {isDemo && (
                <div className="rounded-2xl bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950 ring-1 ring-amber-200">
                  Boutique d'exemple : cliquez sur <strong>Modifier</strong> pour renseigner votre vraie URL Medusa v2 + clé <code>sk_...</code>, ou sur <strong>Supprimer</strong>.
                </div>
              )}

              <div className="text-xs text-slate-600 bg-slate-50 rounded-2xl p-3 space-y-1">
                <div>
                  <strong>Expéditeur :</strong> {store.senderAddress.companyName} —{" "}
                  {store.senderAddress.line2}, {store.senderAddress.postalCode}{" "}
                  {store.senderAddress.city}
                </div>
                <div>
                  <strong>Commandes en file :</strong> {store.pendingCount ?? 0} ·{" "}
                  <strong>Dernière synchro :</strong>{" "}
                  {store.lastSyncedAt
                    ? new Date(store.lastSyncedAt).toLocaleString("fr-FR")
                    : "Jamais"}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleTest(store.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <Wifi className="h-4 w-4" />
                  Tester
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleSync(store.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw className={`h-4 w-4 ${isBusy ? "animate-spin" : ""}`} />
                  Synchroniser
                </button>
                <button
                  type="button"
                  onClick={() => openEditForm(store)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200 cursor-pointer"
                >
                  <Pencil className="h-4 w-4" />
                  Modifier
                </button>
                <button
                  type="button"
                  onClick={() => void openWebhookDrawer(store)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-2 text-xs font-bold text-sky-900 hover:bg-sky-100 cursor-pointer"
                >
                  <Webhook className="h-4 w-4" />
                  Webhook
                </button>
                <button
                  type="button"
                  onClick={() => void openMembers(store)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 px-3 py-2 text-xs font-bold text-sky-900 hover:bg-sky-100 cursor-pointer"
                >
                  <Shield className="h-4 w-4" />
                  Rôles
                </button>
                {user?.globalRole === "SUPER_ADMIN" && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteStore(store)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 cursor-pointer ml-auto"
                  >
                    <Trash2 className="h-4 w-4" />
                    Supprimer
                  </button>
                )}
              </div>
            </div>
          )
        })}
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
