import { useEffect, useState, type FormEvent } from "react"
import { Delete, KeyRound, Mail, PackageCheck, UserCheck } from "lucide-react"
import { api, ApiError } from "../lib/api"
import { useApp } from "../context/AppContext"

export function LoginPage() {
  const { loginWithUser } = useApp()
  const [mode, setMode] = useState<"pin" | "password">("pin")
  const [pinUsers, setPinUsers] = useState<Array<{ id: string; name: string }>>([])
  const [selectedUserId, setSelectedUserId] = useState<string>("")
  const [pin, setPin] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    api
      .listPinUsers()
      .then((res) => {
        setPinUsers(res.users)
        if (res.users.length === 0) {
          setMode("password")
        }
      })
      .catch(() => setMode("password"))
  }, [])

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const res = await api.login(email, password)
      loginWithUser(res.token, res.user)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Connexion impossible")
    } finally {
      setSubmitting(false)
    }
  }

  const handlePinSubmit = async (nextPin: string) => {
    if (!selectedUserId) {
      setError("Sélectionnez d'abord votre profil préparateur")
      return
    }
    setError(null)
    setSubmitting(true)
    try {
      const res = await api.pinLogin(selectedUserId, nextPin)
      loginWithUser(res.token, res.user)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Code PIN invalide")
      setPin("")
    } finally {
      setSubmitting(false)
    }
  }

  const appendDigit = (digit: string) => {
    if (pin.length >= 6 || submitting) return
    const next = pin + digit
    setPin(next)
    setError(null)
    if (next.length === 4 && selectedUserId) {
      // Allow 4-digit instant submit or manual validate for 5-6 digits
      void handlePinSubmit(next)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-8">
      <div className="w-full max-w-lg rounded-3xl bg-white p-6 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-sky-400">
            <PackageCheck className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-950">Intercom WMS</h1>
            <p className="text-sm text-slate-500">Préparation Medusa v2 & Impression Dymo 4XL</p>
          </div>
        </div>

        {/* Mode Switch */}
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5 mb-6">
          <button
            type="button"
            onClick={() => {
              setMode("pin")
              setError(null)
            }}
            className={`flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition cursor-pointer ${
              mode === "pin" ? "bg-white text-slate-950 shadow-sm" : "text-slate-600"
            }`}
          >
            <KeyRound className="h-4 w-4" />
            <span>Mode Tablette (PIN)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("password")
              setError(null)
            }}
            className={`flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition cursor-pointer ${
              mode === "password" ? "bg-white text-slate-950 shadow-sm" : "text-slate-600"
            }`}
          >
            <Mail className="h-4 w-4" />
            <span>Email & Mot de passe</span>
          </button>
        </div>

        {error && (
          <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
            {error}
          </div>
        )}

        {mode === "pin" ? (
          <div className="space-y-5">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                1. Sélectionnez votre profil
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {pinUsers.map((u) => {
                  const selected = selectedUserId === u.id
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setSelectedUserId(u.id)
                        setPin("")
                        setError(null)
                      }}
                      className={`flex flex-col items-center gap-1.5 rounded-2xl border-2 p-3 text-center transition cursor-pointer ${
                        selected
                          ? "border-sky-500 bg-sky-50 text-sky-950"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      }`}
                    >
                      <UserCheck
                        className={`h-6 w-6 ${selected ? "text-sky-600" : "text-slate-400"}`}
                      />
                      <span className="text-sm font-semibold leading-tight">{u.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                2. Tapez votre code PIN
              </label>
              <div className="flex items-center justify-center gap-3 py-3 mb-3 rounded-2xl bg-slate-100">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className={`h-4 w-4 rounded-full transition ${
                      pin.length > idx ? "bg-slate-950 scale-110" : "bg-slate-300"
                    }`}
                  />
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    disabled={!selectedUserId || submitting}
                    onClick={() => appendDigit(digit)}
                    className="h-14 rounded-2xl bg-slate-100 text-2xl font-bold text-slate-900 active:scale-95 hover:bg-slate-200 disabled:opacity-40 transition cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPin("")}
                  className="h-14 rounded-2xl bg-slate-100 text-sm font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  Effacer
                </button>
                <button
                  type="button"
                  disabled={!selectedUserId || submitting}
                  onClick={() => appendDigit("0")}
                  className="h-14 rounded-2xl bg-slate-100 text-2xl font-bold text-slate-900 active:scale-95 hover:bg-slate-200 disabled:opacity-40 transition cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => setPin((p) => p.slice(0, -1))}
                  className="h-14 flex items-center justify-center rounded-2xl bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  <Delete className="h-6 w-6" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">Email</label>
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="preparateur@intercom.local"
                className="w-full h-12 rounded-xl border border-slate-300 px-4 text-base outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-200"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-slate-700 mb-1.5">
                Mot de passe
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-12 rounded-xl border border-slate-300 px-4 text-base outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-200"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-14 rounded-2xl bg-slate-950 text-base font-bold text-white hover:bg-slate-800 disabled:opacity-50 transition cursor-pointer"
            >
              {submitting ? "Connexion…" : "Se connecter"}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
