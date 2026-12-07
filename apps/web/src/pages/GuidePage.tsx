import { useState } from "react"
import {
  BookOpen,
  Check,
  Copy,
  Cpu,
  Download,
  Monitor,
  PackageCheck,
  Store,
  Tablet,
  Tag,
} from "lucide-react"

const WINDOWS_EXE_URL =
  "https://github.com/abdekirat/intercom/releases/download/print-agent-latest/intercom-print-agent-win-x64.exe"

type TabId = "medusa" | "windows" | "primera" | "rpi" | "preparer"

function CodeBlock({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    void navigator.clipboard.writeText(code)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="rounded-2xl bg-slate-950 text-slate-100 overflow-hidden ring-1 ring-slate-800">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2 text-xs text-slate-400">
        <span className="font-semibold">{label ?? "Commande"}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200 hover:bg-slate-700 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-400">Copié</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>Copier</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 text-xs sm:text-sm font-mono leading-relaxed text-sky-100">
        <code>{code}</code>
      </pre>
    </div>
  )
}

export function GuidePage() {
  const [tab, setTab] = useState<TabId>("windows")
  const hubUrl = typeof window !== "undefined" ? window.location.origin : "http://localhost:8088"

  const tabs: Array<{ id: TabId; label: string; icon: typeof Store }> = [
    { id: "windows", label: "Dymo 4XL (Windows)", icon: Monitor },
    { id: "primera", label: "Primera LX610e (Couleur)", icon: Tag },
    { id: "rpi", label: "Dymo 4XL (Raspberry Pi / PrintNode)", icon: Cpu },
    { id: "medusa", label: "Connecter Medusa v2", icon: Store },
    { id: "preparer", label: "Guide Préparateur (Tablette)", icon: Tablet },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-7 w-7 text-sky-600" />
            <h1 className="text-2xl font-black text-slate-950">
              Documentation & Configuration Intercom
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Toutes les procédures pas-à-pas pré-remplies avec l'adresse actuelle de votre Hub :{" "}
            <code className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-xs text-slate-900">
              {hubUrl}
            </code>
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon
          const active = tab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition cursor-pointer ${
                active
                  ? "bg-slate-950 text-white shadow-md"
                  : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{t.label}</span>
            </button>
          )
        })}
      </div>

      {/* TAB: PRIMERA LX610E */}
      {tab === "primera" && (
        <div className="space-y-5 rounded-3xl bg-white p-6 ring-1 ring-slate-200 shadow-sm">
          <div>
            <h2 className="text-xl font-black text-slate-950">
              Lier & automatiser la Primera LX610e (Étiquettes Produits Couleur + Découpe)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Intercom remplace le logiciel manuel Primera pour la variabilisation (Lot, DLUO, Poids, Produit Medusa v2) et l'impression à distance depuis n'importe quelle tablette, en supportant vos <strong>deux types de rouleaux</strong>.
            </p>
          </div>

          <div className="rounded-2xl bg-indigo-50 p-5 ring-2 ring-indigo-200 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <div className="text-sm font-black text-indigo-950">
                Télécharger l'Agent d'impression Windows (compatible Dymo 4XL + Primera LX610e)
              </div>
              <p className="text-xs text-indigo-900">
                Supporte l'impression directe <strong>1:1 mm (NOSCALE)</strong> pour rouleaux prédécoupés et le <strong>Hot Folder</strong> pour la découpe lame <code>CutContour</code> via PTCreate Pro.
              </p>
            </div>
            <a
              href={WINDOWS_EXE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-extrabold text-white shadow-md hover:bg-indigo-700 transition"
            >
              <Download className="h-4 w-4" />
              Télécharger Agent Windows (.exe)
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-emerald-50/70 p-4 ring-1 ring-emerald-200 space-y-2">
              <div className="text-sm font-extrabold text-emerald-950">
                Mode A — Rouleau prédécoupé (Direct 1:1 mm)
              </div>
              <p className="text-xs text-emerald-900 leading-relaxed">
                Aucun logiciel Primera nécessaire ! Dans <strong>Imprimantes → + Ajouter une imprimante</strong>, cliquez sur le bouton{" "}
                <strong>« Primera LX610e (Prédécoupé 1:1) »</strong> (échelle <code>NOSCALE</code>). Le Print Agent envoie le PDF exact au millimètre près au pilote Windows de la LX610e.
              </p>
            </div>

            <div className="rounded-2xl bg-fuchsia-50/70 p-4 ring-1 ring-fuchsia-200 space-y-2">
              <div className="text-sm font-extrabold text-fuchsia-950">
                Mode B — Rouleau continu + Découpe lame (CutContour)
              </div>
              <p className="text-xs text-fuchsia-900 leading-relaxed">
                Dans <strong>Imprimantes → + Ajouter une imprimante</strong>, cliquez sur{" "}
                <strong>« Primera LX610e (Hot Folder CutContour) »</strong> et indiquez le dossier surveillé (ex :{" "}
                <code>C:\Intercom\PrimeraHotFolder</code>). Dans <strong>PTCreate Pro</strong>, activez le <em>Hot Folder</em> sur ce même dossier avec découpe sur le ton direct <code>CutContour</code>.
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 space-y-2.5">
            <h3 className="text-sm font-extrabold text-slate-900">
              Procédure pas-à-pas pour lier la Primera LX610e en labo
            </h3>
            <ol className="list-decimal list-inside space-y-1.5 text-sm text-slate-600">
              <li>
                <strong>Créer l'imprimante dans Intercom :</strong> allez dans{" "}
                <strong>Imprimantes → + Ajouter une imprimante</strong>, choisissez le pré-remplissage Primera (Mode A ou Mode B), enregistrez puis <strong>copiez le token <code>pa_...</code></strong>.
              </li>
              <li>
                <strong>Lancer l'Agent sur le PC Windows relié en USB :</strong> placez{" "}
                <code>intercom-print-agent-win-x64.exe</code> dans un dossier dédié (ex :{" "}
                <code>C:\Intercom-Primera\</code> si vous avez déjà la Dymo sur le même PC), double-cliquez dessus et indiquez l'URL{" "}
                <code>{hubUrl}</code>, le token <code>pa_...</code> et le numéro de votre <strong>Primera LX610e</strong>.
              </li>
              <li>
                <strong>Vérifier le voyant vert :</strong> dès que la fenêtre affiche{" "}
                <code>Connected to Intercom Hub</code>, la Primera passe <strong>En ligne (vert)</strong> dans Intercom.
              </li>
              <li>
                <strong>Créer & imprimer par numéro Drive :</strong> ouvrez l'onglet{" "}
                <strong>Étiquettes → + Nouveau</strong>, saisissez un <strong>Numéro Drive</strong> (ex : <code>101</code>) et les dimensions exactes en mm, importez votre PNG/JPG (ou lien <strong>Google Drive</strong>), glissez vos zones variables (<code>{"{{lot}}"}</code>, <code>{"{{dluo}}"}</code>, <code>{"{{poids}}"}</code>, <code>{"{{produit}}"}</code>) puis cliquez <strong>Imprimer</strong> (ou utilisez le bouton <strong>« Étiquette produit »</strong> dans une commande).
              </li>
            </ol>
          </div>

          <div className="rounded-2xl bg-sky-50 p-4 ring-1 ring-sky-200 text-sm text-sky-950 space-y-1.5">
            <div>
              <strong>Interface graphique intégrée (IHM) sur <code>http://127.0.0.1:4123</code> :</strong>{" "}
              un seul <code>intercom-print-agent-win-x64.exe</code> suffit désormais pour gérer{" "}
              <strong>toutes vos imprimantes (Dymo 4XL + Primera LX610e)</strong> depuis une interface web locale : ajout/modification, démarrage/arrêt par imprimante, test de cadrage en mm, réglages Échelle/Orientation et bouton <strong>« Arrêter l'Agent »</strong>.
            </div>
            <div className="text-xs text-sky-900">
              <strong>Si l'étiquette Primera est partiellement coupée :</strong> vérifiez que la taille d'étiquette dans les <em>Préférences d'impression Windows</em> de la Primera correspond à votre rouleau, ou basculez l'échelle sur <strong>Ajuster (fit)</strong> et/ou changez l'<strong>Orientation (Portrait / Paysage)</strong> directement depuis l'IHM de l'Agent.
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: WINDOWS DYMO 4XL */}
      {tab === "windows" && (
        <div className="space-y-5 rounded-3xl bg-white p-6 ring-1 ring-slate-200 shadow-sm">
          <div>
            <h2 className="text-xl font-black text-slate-950">
              Brancher la Dymo LabelWriter 4XL sur un PC Windows (0 €/mois)
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Le PC Windows relié en USB à la Dymo sert de pont d'impression : tant que le Print Agent tourne dessus,{" "}
              <strong>toutes vos tablettes et smartphones (Wi-Fi ou 4G)</strong> impriment automatiquement sans fenêtre de dialogue.
            </p>
          </div>

          <div className="rounded-2xl bg-emerald-50 p-5 ring-2 ring-emerald-300 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-base font-black text-emerald-950">
                Méthode rapide recommandée — Exécutable autonome (.exe, sans Node.js ni Git)
              </div>
              <p className="text-xs sm:text-sm text-emerald-900">
                Téléchargez un seul fichier <code>.exe</code>, double-cliquez dessus : un assistant vous demande l'URL{" "}
                <code>{hubUrl}</code>, votre token <code>pa_...</code> et détecte automatiquement votre Dymo 4XL !
              </p>
            </div>
            <a
              href={WINDOWS_EXE_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-3.5 text-sm font-black text-white shadow-md hover:bg-emerald-500 transition shrink-0"
            >
              <Download className="h-5 w-5" />
              Télécharger intercom-print-agent.exe
            </a>
          </div>

          <section className="space-y-2">
            <h3 className="text-base font-extrabold text-slate-900">
              1. Préparer la Dymo sur Windows
            </h3>
            <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
              <li>Branchez la <strong>Dymo LabelWriter 4XL</strong> en USB et installez le pilote officiel DYMO.</li>
              <li>
                Ouvrez <em>Paramètres Windows → Imprimantes et scanners → DYMO LabelWriter 4XL → Préférences d'impression</em> et vérifiez que le format papier est{" "}
                <strong>1744907 (4 in × 6 in / 104 × 159 mm)</strong>.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h3 className="text-base font-extrabold text-slate-900">
              2. Récupérer votre token d'imprimante dans Intercom
            </h3>
            <p className="text-sm text-slate-600">
              Allez dans l'onglet <strong>Imprimantes</strong> → cliquez sur <strong>« Nouveau token Agent »</strong> (ou créez un nouveau poste <em>Agent Maison</em>) et copiez le token <code>pa_...</code>.
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-base font-extrabold text-slate-900">
              3. Lancer l'exécutable (.exe)
            </h3>
            <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1.5">
              <li>Double-cliquez sur <code>intercom-print-agent-win-x64.exe</code> (si Windows SmartScreen affiche un avertissement : <em>Informations complémentaires → Exécuter quand même</em>).</li>
              <li>Collez l'URL du Hub : <code>{hubUrl}</code></li>
              <li>Collez votre token <code>pa_...</code></li>
              <li>Choisissez le numéro de votre <strong>DYMO LabelWriter 4XL</strong> (détectée automatiquement).</li>
              <li>La configuration est enregistrée dans <code>intercom-agent.json</code> : aux prochains démarrages, il se connecte tout seul !</li>
            </ol>
          </section>

          <details className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
            <summary className="cursor-pointer text-sm font-extrabold text-slate-800">
              Méthode avancée (pour développeurs — depuis les sources Node.js / PowerShell)
            </summary>
            <div className="mt-4 space-y-3">
              <CodeBlock
                label="PowerShell — Installation depuis Git"
                code={`npm install -g pnpm@11.5.2
git clone https://github.com/abdekirat/intercom.git
cd intercom
pnpm install
pnpm --filter @intercom/shared build
pnpm --filter @intercom/print-agent build`}
              />
              <CodeBlock
                label="PowerShell — Lancement manuel"
                code={`$env:PRINT_AGENT_HUB_URL="${hubUrl}"
$env:PRINT_AGENT_TOKEN="pa_COLLE_TON_TOKEN_ICI"
$env:PRINT_AGENT_CUPS_PRINTER="DYMO LabelWriter 4XL"
$env:PRINT_AGENT_DRY_RUN="false"
node apps\\print-agent\\dist\\index.js`}
              />
            </div>
          </details>

          <section className="rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200 text-sm text-emerald-950">
            <strong>Validation :</strong> dès que PowerShell affiche{" "}
            <code>[PrintAgent] Connected to Intercom Hub</code>, l'imprimante passe en{" "}
            <strong>En ligne (vert)</strong> dans l'onglet <strong>Imprimantes</strong>. Cliquez sur{" "}
            <strong>« Étiquette de test 10×15 »</strong> pour lancer votre première impression silencieuse !
          </section>
        </div>
      )}

      {/* TAB 2: RASPBERRY PI & PRINTNODE */}
      {tab === "rpi" && (
        <div className="space-y-6 rounded-3xl bg-white p-6 ring-1 ring-slate-200 shadow-sm">
          <div className="space-y-3">
            <h2 className="text-xl font-black text-slate-950">
              Option 1 — Raspberry Pi dédié + CUPS (0 €/mois, allumé 24h/24)
            </h2>
            <p className="text-sm text-slate-600">
              Un Raspberry Pi (~70 €) relié en USB à la Dymo 4XL et à votre box Internet (Wi-Fi ou Ethernet). Aucun port à ouvrir sur la box : l'agent maintient une connexion WebSocket sortante vers <code>{hubUrl}</code>.
            </p>
            <CodeBlock
              label="Raspberry Pi OS / Debian — Installation automatique CUPS + Dymo + systemd"
              code={`git clone https://github.com/abdekirat/intercom.git /opt/intercom
cd /opt/intercom
npm install -g pnpm@11.5.2
pnpm install
pnpm --filter @intercom/shared build
pnpm --filter @intercom/print-agent build

sudo PRINT_AGENT_HUB_URL="${hubUrl}" \\
     PRINT_AGENT_TOKEN="pa_COLLE_TON_TOKEN_ICI" \\
     PRINT_AGENT_CUPS_PRINTER="DYMO_LabelWriter_4XL" \\
     bash apps/print-agent/scripts/install-rpi.sh`}
            />
            <p className="text-xs text-slate-500">
              Le script installe automatiquement <code>cups</code> et <code>printer-driver-dymo</code>, configure le format thermique <code>w288h432</code> (4×6") et crée le service <code>intercom-print-agent.service</code>.
            </p>
          </div>

          <hr className="border-slate-200" />

          <div className="space-y-3">
            <h2 className="text-xl font-black text-slate-950">
              Option 2 — PrintNode Cloud (~10 €/mois, zéro terminal)
            </h2>
            <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1.5">
              <li>Installez le client officiel <strong>PrintNode</strong> sur le PC Windows/Mac relié en USB à la Dymo 4XL.</li>
              <li>Dans votre espace PrintNode, récupérez le <strong>Printer ID</strong> de votre Dymo et générez une <strong>clé API</strong>.</li>
              <li>
                Dans Intercom → onglet <strong>Imprimantes → Ajouter une imprimante</strong> → choisissez{" "}
                <strong>PrintNode Cloud API</strong>, collez l'ID et la clé API, puis cliquez sur{" "}
                <strong>« Étiquette de test 10×15 »</strong>.
              </li>
            </ol>
          </div>
        </div>
      )}

      {/* TAB 3: MEDUSA V2 */}
      {tab === "medusa" && (
        <div className="space-y-5 rounded-3xl bg-white p-6 ring-1 ring-slate-200 shadow-sm">
          <div>
            <h2 className="text-xl font-black text-slate-950">
              Connecter une ou plusieurs boutiques Medusa v2
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Intercom agit comme un Hub central : les tablettes ne parlent jamais directement à Medusa et aucun tarif ne quitte jamais le serveur.
            </p>
          </div>

          <section className="space-y-2">
            <h3 className="text-base font-extrabold text-slate-900">
              1. Ajouter une boutique dans l'onglet « Projets »
            </h3>
            <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1.5">
              <li>
                <strong>URL du Backend Medusa v2</strong> : mettez l'URL racine de votre API Medusa (ex. <code>https://preprod-1.greenbeu.fr</code>, <strong>sans</strong> <code>/dashboard</code> à la fin).
              </li>
              <li>
                <strong>Méthode d'authentification</strong> :
                <ul className="list-disc pl-5 mt-1 space-y-1 text-slate-600">
                  <li>
                    <strong>Compte Admin Medusa (Email + Mot de passe)</strong> : recommandé pour les backends multi-franchises / multi-boutiques (comme Greenbeu), car Medusa filtre les commandes selon les droits exacts du compte Admin.
                  </li>
                  <li>
                    <strong>Secret API Key (<code>sk_...</code>)</strong> : pour les boutiques Medusa v2 standard (à créer dans <em>Medusa Admin → Settings → Secret API Keys</em>, ne pas confondre avec les Publishable Keys <code>pk_...</code>).
                  </li>
                </ul>
              </li>
              <li>
                <strong>Préprod / Staging</strong> : si votre serveur de préprod a un certificat SSL auto-signé, cochez <em>« Accepter un certificat SSL auto-signé »</em>. Laissez décoché en production.
              </li>
              <li>
                <strong>Colissimo 10×15</strong> : démarrez en <em>Mode Test (PDF 10×15 gratuit)</em> pour valider toute la chaîne et votre Dymo, puis passez en <em>Colissimo Pro (API directe La Poste)</em> avec votre n° de contrat, mot de passe, code produit (<code>DOM</code> sans signature / <code>DOS</code> avec signature) et adresse expéditeur propre à chaque boutique.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h3 className="text-base font-extrabold text-slate-900">
              2. Activer le temps réel instantané (Webhook Medusa v2)
            </h3>
            <p className="text-sm text-slate-600">
              Même sans webhook, Intercom synchronise automatiquement les commandes toutes les <strong>90 secondes</strong>. Pour une apparition à la seconde près dès qu'une commande est passée :
            </p>
            <ol className="list-decimal pl-5 text-sm text-slate-700 space-y-1">
              <li>
                Copiez le fichier <code>packages/medusa-webhook-subscriber/intercom-webhook.ts</code> du dépôt Intercom dans <code>src/subscribers/intercom-webhook.ts</code> de votre backend Medusa v2.
              </li>
              <li>
                Dans Intercom → <strong>Projets</strong>, cliquez sur le bouton <strong>Webhook</strong> de la boutique et copiez les 2 variables dans le <code>.env</code> de votre backend Medusa v2 :
              </li>
            </ol>
            <CodeBlock
              label=".env du backend Medusa v2"
              code={`INTERCOM_WEBHOOK_URL=${hubUrl}/api/webhooks/medusa/<STORE_ID>
INTERCOM_WEBHOOK_SECRET=whsec_<SECRET_DE_LA_BOUTIQUE>`}
            />
          </section>

          <section className="space-y-2">
            <h3 className="text-base font-extrabold text-slate-900">
              3. Gérer l'équipe et les rôles par boutique
            </h3>
            <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
              <li><strong>Super Admin</strong> : accès global à tous les projets, utilisateurs et imprimantes.</li>
              <li><strong>Admin Boutique</strong> : configure son projet Medusa/Colissimo et les membres de sa boutique.</li>
              <li><strong>Responsable Logistique</strong> : prépare les commandes, lance des synchros manuelles et peut <strong>forcer le déverrouillage</strong> d'une commande en cours par un autre préparateur.</li>
              <li><strong>Préparateur</strong> : voit uniquement les commandes de ses boutiques autorisées (zéro tarif), coche la checklist et imprime les étiquettes.</li>
            </ul>
          </section>
        </div>
      )}

      {/* TAB 4: PREPARER GUIDE */}
      {tab === "preparer" && (
        <div className="space-y-5 rounded-3xl bg-white p-6 ring-1 ring-slate-200 shadow-sm">
          <div>
            <h2 className="text-xl font-black text-slate-950">
              Utilisation quotidienne sur tablette & douchette
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Flux optimisé pour les écrans tactiles (iPad, tablette Android ou PC) en entrepôt.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-slate-900">
                <PackageCheck className="h-5 w-5 text-sky-600" />
                <span>1. Connexion rapide PIN</span>
              </div>
              <p className="text-sm text-slate-600">
                Sur une tablette partagée, choisissez votre prénom et tapez votre code PIN à 4 chiffres pour ouvrir instantanément votre file d'attente.
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-slate-900">
                <PackageCheck className="h-5 w-5 text-sky-600" />
                <span>2. Choix du poste d'imprimante</span>
              </div>
              <p className="text-sm text-slate-600">
                Sélectionnez votre Dymo 4XL dans la barre du haut une seule fois : votre choix est mémorisé sur votre profil. La pastille verte confirme qu'elle est prête.
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-slate-900">
                <PackageCheck className="h-5 w-5 text-amber-600" />
                <span>3. Verrou anti-doublon & Checklist 100 %</span>
              </div>
              <p className="text-sm text-slate-600">
                Ouvrir une commande la verrouille à votre nom. Validez chaque produit au doigt ou avec une <strong>douchette Bluetooth (mode clavier HID)</strong>. Les quantités <code>&gt; 1</code> clignotent en ambre pour éviter tout oubli.
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-slate-900">
                <PackageCheck className="h-5 w-5 text-emerald-600" />
                <span>4. Impression & Réimpression</span>
              </div>
              <p className="text-sm text-slate-600">
                Une fois à 100 %, ajustez le poids si besoin puis cliquez sur <strong>« Valider et imprimer l'étiquette Colissimo »</strong>. En cas de rouleau vide, cliquez sur <strong>« Réimprimer sur Dymo »</strong> (aucun second affranchissement n'est facturé).
              </p>
            </div>
          </div>

          <section className="rounded-2xl bg-sky-50 p-4 ring-1 ring-sky-200 text-sm text-sky-950">
            <strong>Installer en plein écran sur tablette (PWA) :</strong> une fois Intercom déployé en HTTPS sur votre domaine, ouvrez-le dans Safari (iPad → <em>Partager → Sur l'écran d'accueil</em>) ou Chrome (Android → <em>Ajouter à l'écran d'accueil</em>).
          </section>
        </div>
      )}
    </div>
  )
}
