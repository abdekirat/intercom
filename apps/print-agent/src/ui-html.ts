export const AGENT_UI_HTML = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Intercom Print Agent — Gestionnaire Local</title>
  <style>
    :root {
      --bg: #f1f5f9;
      --card: #ffffff;
      --ink: #0f172a;
      --muted: #64748b;
      --border: #e2e8f0;
      --primary: #4f46e5;
      --primary-hover: #4338ca;
      --danger: #e11d48;
      --danger-hover: #be123c;
      --ok: #059669;
      --warn: #d97706;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background: var(--bg);
      color: var(--ink);
      line-height: 1.45;
    }
    header {
      background: #0b1120;
      color: #fff;
      padding: 16px 24px;
      border-bottom: 1px solid #1e293b;
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .header-inner {
      max-width: 1120px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand-icon {
      width: 40px; height: 40px; border-radius: 12px;
      background: linear-gradient(135deg, #38bdf8, #4f46e5);
      display: flex; align-items: center; justify-content: center;
      font-weight: 900; font-size: 18px; color: #fff;
    }
    .brand h1 { margin: 0; font-size: 17px; font-weight: 800; letter-spacing: -0.01em; }
    .brand small { color: #94a3b8; font-size: 12px; display: block; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button {
      font: inherit;
      cursor: pointer;
      border: 0;
      border-radius: 10px;
      padding: 9px 14px;
      font-size: 13px;
      font-weight: 700;
      transition: opacity 0.15s, background 0.15s;
    }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-primary { background: var(--primary); color: #fff; }
    .btn-primary:hover:not(:disabled) { background: var(--primary-hover); }
    .btn-danger { background: var(--danger); color: #fff; }
    .btn-danger:hover:not(:disabled) { background: var(--danger-hover); }
    .btn-ghost { background: #1e293b; color: #e2e8f0; }
    .btn-ghost:hover:not(:disabled) { background: #334155; }
    .btn-light { background: #f1f5f9; color: #0f172a; border: 1px solid var(--border); }
    .btn-light:hover:not(:disabled) { background: #e2e8f0; }
    .btn-ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    .btn-ok:hover:not(:disabled) { background: #d1fae5; }
    .btn-warn { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; }
    .btn-warn:hover:not(:disabled) { background: #fef3c7; }
    .btn-del { background: #fff1f2; color: #9f1239; border: 1px solid #fecdd3; }
    .btn-del:hover:not(:disabled) { background: #ffe4e6; }
    .btn-sm { padding: 6px 10px; font-size: 12px; border-radius: 8px; }

    main { max-width: 1120px; margin: 20px auto 40px; padding: 0 20px; display: grid; gap: 18px; }
    .banner {
      border-radius: 14px; padding: 12px 16px; font-size: 13px; font-weight: 600;
      display: none;
    }
    .banner.show { display: block; }
    .banner.ok { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
    .banner.err { background: #fff1f2; color: #9f1239; border: 1px solid #fecdd3; }

    .meta-bar {
      background: var(--card); border: 1px solid var(--border); border-radius: 16px;
      padding: 12px 16px; display: flex; flex-wrap: wrap; align-items: center;
      justify-content: space-between; gap: 10px; font-size: 12px; color: var(--muted);
    }
    .meta-bar code {
      background: #f1f5f9; color: var(--ink); padding: 2px 6px; border-radius: 6px;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }

    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(460px, 1fr)); gap: 16px; }
    @media (max-width: 540px) { .grid { grid-template-columns: 1fr; } }

    .card {
      background: var(--card); border: 1px solid var(--border); border-radius: 18px;
      padding: 18px; box-shadow: 0 1px 2px rgba(15,23,42,0.04); display: grid; gap: 14px;
    }
    .card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .card-title { margin: 0; font-size: 16px; font-weight: 800; }
    .card-sub { font-size: 12px; color: var(--muted); margin-top: 2px; word-break: break-all; }

    .pill {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 4px 10px; border-radius: 999px; font-size: 11px; font-weight: 800;
      white-space: nowrap;
    }
    .pill .dot { width: 8px; height: 8px; border-radius: 999px; }
    .pill-CONNECTED { background: #dcfce7; color: #166534; }
    .pill-CONNECTED .dot { background: #16a34a; }
    .pill-CONNECTING { background: #fef3c7; color: #92400e; }
    .pill-CONNECTING .dot { background: #d97706; }
    .pill-STOPPED { background: #e2e8f0; color: #475569; }
    .pill-STOPPED .dot { background: #64748b; }
    .pill-ERROR { background: #ffe4e6; color: #9f1239; }
    .pill-ERROR .dot { background: #e11d48; }

    .kv-grid {
      display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px;
      background: #f8fafc; border: 1px solid var(--border); border-radius: 12px; padding: 10px 12px;
      font-size: 12px;
    }
    .kv-label { color: var(--muted); font-weight: 600; font-size: 11px; text-transform: uppercase; }
    .kv-val { font-weight: 700; color: var(--ink); font-family: ui-monospace, Consolas, monospace; font-size: 12px; }

    .tuning {
      display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px;
      background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 12px; padding: 10px;
    }
    .tuning label { display: grid; gap: 4px; font-size: 11px; font-weight: 700; color: #312e81; }
    .tuning select, .tuning input {
      width: 100%; border: 1px solid #c7d2fe; border-radius: 8px; padding: 5px 8px;
      font-size: 12px; font-weight: 600; background: #fff; color: var(--ink);
    }

    .err-box {
      background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239;
      border-radius: 10px; padding: 8px 10px; font-size: 12px; font-weight: 600;
    }
    .card-actions { display: flex; flex-wrap: wrap; gap: 6px; justify-content: space-between; align-items: center; }
    .card-actions-group { display: flex; flex-wrap: wrap; gap: 6px; }

    .empty {
      background: var(--card); border: 2px dashed #cbd5e1; border-radius: 18px;
      padding: 40px 24px; text-align: center;
    }
    .empty h2 { margin: 0 0 6px; font-size: 18px; }
    .empty p { margin: 0 0 16px; color: var(--muted); font-size: 14px; }

    .logs-card {
      background: #0b1120; color: #e2e8f0; border-radius: 18px; padding: 16px;
      border: 1px solid #1e293b;
    }
    .logs-head {
      display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;
    }
    .logs-head h2 { margin: 0; font-size: 14px; font-weight: 800; color: #fff; }
    .logs-list {
      max-height: 280px; overflow-y: auto; font-family: ui-monospace, Consolas, monospace;
      font-size: 12px; display: grid; gap: 4px;
    }
    .log-row { display: flex; gap: 8px; align-items: baseline; }
    .log-time { color: #64748b; flex-shrink: 0; }
    .log-lvl { font-weight: 800; flex-shrink: 0; width: 42px; }
    .lvl-ok { color: #34d399; }
    .lvl-info { color: #38bdf8; }
    .lvl-warn { color: #fbbf24; }
    .lvl-error { color: #fb7185; }
    .log-tag { color: #a5b4fc; flex-shrink: 0; }

    /* Modal */
    .modal-backdrop {
      position: fixed; inset: 0; background: rgba(15, 23, 42, 0.6);
      display: none; align-items: center; justify-content: center; padding: 16px; z-index: 50;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      background: #fff; border-radius: 20px; width: 100%; max-width: 540px;
      padding: 22px; box-shadow: 0 20px 50px rgba(0,0,0,0.25); display: grid; gap: 14px;
    }
    .modal h2 { margin: 0; font-size: 18px; font-weight: 800; }
    .field { display: grid; gap: 5px; }
    .field label { font-size: 12px; font-weight: 700; color: #334155; }
    .field input, .field select {
      width: 100%; border: 1px solid #cbd5e1; border-radius: 10px; padding: 9px 11px;
      font: inherit; font-size: 13px; background: #fff;
    }
    .field-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .modal-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }

    .stopped-screen {
      display: none; max-width: 480px; margin: 80px auto; background: #fff;
      border-radius: 20px; padding: 32px; text-align: center; border: 1px solid var(--border);
    }
    .stopped-screen.show { display: block; }
  </style>
</head>
<body>
  <header>
    <div class="header-inner">
      <div class="brand">
        <div class="brand-icon">IP</div>
        <div>
          <h1>Intercom Print Agent</h1>
          <small id="hostInfo">Chargement…</small>
        </div>
      </div>
      <div class="actions">
        <button class="btn-primary" id="btnAutoDiscover">✨ Détecter & lier automatiquement</button>
        <button class="btn-ghost" id="btnAdd">+ Ajout manuel</button>
        <button class="btn-ghost" id="btnRefreshPrinters">↻ Actualiser PC</button>
        <button class="btn-danger" id="btnShutdown">Arrêter l'Agent</button>
      </div>
    </div>
  </header>

  <main id="appMain">
    <div id="banner" class="banner"></div>

    <div class="meta-bar">
      <div>Fichier de configuration : <code id="cfgPath">—</code></div>
      <div>Imprimantes détectées sur ce PC : <strong id="sysCount">0</strong></div>
    </div>

    <div id="printersContainer"></div>

    <section class="logs-card">
      <div class="logs-head">
        <h2>Journal en temps réel (diagnostics & commandes SumatraPDF)</h2>
        <button class="btn-ghost btn-sm" id="btnClearLogs">Vider</button>
      </div>
      <div id="logsList" class="logs-list"></div>
    </section>
  </main>

  <div id="stoppedScreen" class="stopped-screen">
    <h2>Agent d'impression arrêté</h2>
    <p style="color:#64748b">Toutes les connexions ont été fermées proprement. Vous pouvez fermer cet onglet et relancer <code>intercom-print-agent-win-x64.exe</code> quand vous le souhaitez.</p>
  </div>

  <!-- Add / Edit Modal -->
  <div id="modalBackdrop" class="modal-backdrop">
    <form id="printerForm" class="modal">
      <h2 id="modalTitle">Ajouter une imprimante</h2>
      <input type="hidden" id="fId" />

      <div class="field">
        <label for="fLabel">Nom affiché dans l'Agent *</label>
        <input id="fLabel" required placeholder="Ex : Dymo 4XL, Primera LX610e, Ticket Caisse 80mm ou Epson ET-2710" />
      </div>

      <div class="field">
        <label for="fHubUrl">URL du serveur Intercom *</label>
        <input id="fHubUrl" type="url" required value="http://141.94.246.150:8088" />
      </div>

      <div class="field">
        <label for="fToken">Token Print Agent (copié depuis Intercom → Imprimantes) *</label>
        <input id="fToken" placeholder="pa_..." />
        <small id="tokenHint" style="color:#64748b;font-size:11px;display:none">Laissez vide pour conserver le token actuel.</small>
      </div>

      <div class="field">
        <label for="fPrinterSelect">Imprimante Windows / CUPS cible *</label>
        <div style="display:flex;gap:6px">
          <select id="fPrinterSelect" style="flex:1"></select>
          <button type="button" class="btn-light btn-sm" id="btnModalRefresh">↻</button>
        </div>
        <input id="fPrinterManual" placeholder="Ou saisir le nom exact manuellement..." style="margin-top:4px" />
      </div>

      <div class="field-row">
        <div class="field">
          <label for="fScale">Échelle d'impression</label>
          <select id="fScale">
            <option value="auto">Auto (réglage Intercom)</option>
            <option value="fit">Ajuster à l'étiquette (fit — évite les coupures)</option>
            <option value="shrink">Réduire si dépasse (shrink)</option>
            <option value="noscale">Taille réelle 1:1 mm (noscale)</option>
          </select>
        </div>
        <div class="field">
          <label for="fOrientation">Orientation</label>
          <select id="fOrientation">
            <option value="auto">Auto</option>
            <option value="portrait">Portrait</option>
            <option value="landscape">Paysage (Landscape)</option>
          </select>
        </div>
      </div>

      <div class="field">
        <label for="fPaper">Nom du format papier Windows (optionnel)</label>
        <input id="fPaper" placeholder="Laisser vide = format par défaut du pilote Windows" />
      </div>

      <div class="modal-foot">
        <button type="button" class="btn-light" id="btnCancelModal">Annuler</button>
        <button type="submit" class="btn-primary">Enregistrer & Connecter</button>
      </div>
    </form>
  </div>

  <!-- Auto-Discover & 1-Click Pair Modal -->
  <div id="discoverModalBackdrop" class="modal-backdrop">
    <form id="discoverForm" class="modal" style="max-width:680px;max-height:90vh;overflow-y:auto">
      <h2>✨ Détection & liaison automatique avec Intercom</h2>
      <p style="margin:0;font-size:13px;color:#64748b">
        L'Agent scanne toutes les imprimantes branchées sur ce PC, détecte leur type (Dymo 4XL, Primera LX610e, Caisse 80mm, Epson A4) et les lie automatiquement à Intercom <strong>sans copier aucun token</strong>.
      </p>

      <div class="field-row">
        <div class="field">
          <label for="dHubUrl">URL du serveur Intercom *</label>
          <input id="dHubUrl" type="url" required value="http://141.94.246.150:8088" />
        </div>
        <div class="field">
          <label for="dLocation">Emplacement du poste</label>
          <input id="dLocation" value="Poste entrepôt" />
        </div>
      </div>

      <div class="field-row">
        <div class="field">
          <label for="dEmail">Email Admin Intercom *</label>
          <input id="dEmail" type="email" required value="admin@intercom.local" />
        </div>
        <div class="field">
          <label for="dPassword">Mot de passe Admin Intercom *</label>
          <input id="dPassword" type="password" required placeholder="Mot de passe (non enregistré)" />
        </div>
      </div>

      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong style="font-size:13px">Imprimantes détectées sur ce PC :</strong>
        <button type="button" class="btn-light btn-sm" id="btnRescanDiscover">↻ Re-scanner</button>
      </div>

      <div id="discoverList" style="display:grid;gap:8px;max-height:260px;overflow-y:auto"></div>

      <div class="modal-foot">
        <button type="button" class="btn-light" id="btnCancelDiscover">Annuler</button>
        <button type="submit" class="btn-primary" id="btnSubmitDiscover">Lier les imprimantes cochées</button>
      </div>
    </form>
  </div>

  <!-- Local Alignment Test Modal -->
  <div id="testModalBackdrop" class="modal-backdrop">
    <form id="testForm" class="modal" style="max-width:420px">
      <h2>Test de cadrage local</h2>
      <p style="margin:0;font-size:13px;color:#64748b">
        Imprime un cadre avec diagonales aux dimensions exactes choisies pour vérifier le centrage et l'échelle sur <strong id="testPrinterTitle"></strong>.
      </p>
      <input type="hidden" id="testProfileId" />
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        <button type="button" class="btn-light btn-sm" onclick="setTestSize(70,45)">Primera 70×45</button>
        <button type="button" class="btn-light btn-sm" onclick="setTestSize(80,120)">Ticket 80mm</button>
        <button type="button" class="btn-light btn-sm" onclick="setTestSize(210,297)">A4 Epson</button>
        <button type="button" class="btn-light btn-sm" onclick="setTestSize(104,159)">Dymo 4XL</button>
      </div>
      <div class="field-row">
        <div class="field">
          <label for="testW">Largeur (mm)</label>
          <input id="testW" type="number" min="15" max="210" value="70" required />
        </div>
        <div class="field">
          <label for="testH">Hauteur (mm)</label>
          <input id="testH" type="number" min="15" max="300" value="45" required />
        </div>
      </div>
      <div class="modal-foot">
        <button type="button" class="btn-light" id="btnCancelTest">Annuler</button>
        <button type="submit" class="btn-primary">Lancer l'impression test</button>
      </div>
    </form>
  </div>

  <script>
    let state = null;
    let systemPrinters = [];
    let pollTimer = null;

    function esc(s) {
      return String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
    }

    function notify(kind, text) {
      const el = document.getElementById("banner");
      el.className = "banner show " + kind;
      el.textContent = text;
      setTimeout(() => { if (el.textContent === text) el.className = "banner"; }, 5000);
    }

    async function api(path, opts) {
      const res = await fetch(path, {
        headers: { "Content-Type": "application/json" },
        ...opts,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ("Erreur HTTP " + res.status));
      return data;
    }

    async function refreshSystemPrinters() {
      try {
        const res = await api("/api/system-printers");
        systemPrinters = res.printers || [];
        document.getElementById("sysCount").textContent = String(systemPrinters.length);
        populatePrinterSelect(document.getElementById("fPrinterManual").value);
      } catch (e) {
        notify("err", "Détection imprimantes échouée : " + e.message);
      }
    }

    function populatePrinterSelect(currentValue) {
      const sel = document.getElementById("fPrinterSelect");
      sel.innerHTML = '<option value="">— Choisir une imprimante détectée —</option>';
      systemPrinters.forEach(name => {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        if (name === currentValue) opt.selected = true;
        sel.appendChild(opt);
      });
    }

    async function refreshState() {
      try {
        state = await api("/api/state");
        render();
      } catch {
        // Server stopped
      }
    }

    const STATUS_LABELS = {
      CONNECTED: "Connecté",
      CONNECTING: "Connexion…",
      STOPPED: "Arrêté",
      ERROR: "Erreur",
    };

    function render() {
      if (!state) return;
      document.getElementById("hostInfo").textContent =
        state.hostname + " (" + state.platform + ") · http://127.0.0.1:" + state.uiPort;
      document.getElementById("cfgPath").textContent = state.configPath;

      const container = document.getElementById("printersContainer");
      if (!state.printers.length) {
        container.innerHTML =
          '<div class="empty"><h2>Aucune imprimante configurée</h2>' +
          '<p>Détectez automatiquement toutes vos imprimantes USB/Wi-Fi (Dymo 4XL, Primera LX610e, Caisse 80mm, Epson A4) et liez-les en 1 clic à Intercom.</p>' +
          '<div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">' +
          '<button class="btn-primary" onclick="openDiscoverModal()">✨ Détecter & lier automatiquement</button>' +
          '<button class="btn-light" onclick="openAddModal()">+ Ajout manuel par token</button>' +
          '</div></div>';
      } else {
        container.innerHTML = '<div class="grid">' + state.printers.map(item => {
          const p = item.profile;
          const isRunning = item.status === "CONNECTED" || item.status === "CONNECTING";
          return (
            '<div class="card">' +
              '<div class="card-top">' +
                '<div>' +
                  '<h3 class="card-title">' + esc(p.label) + '</h3>' +
                  '<div class="card-sub">' + esc(p.hubUrl) + '</div>' +
                '</div>' +
                '<span class="pill pill-' + item.status + '"><span class="dot"></span>' + (STATUS_LABELS[item.status] || item.status) + '</span>' +
              '</div>' +

              '<div class="kv-grid">' +
                '<div><div class="kv-label">Imprimante PC</div><div class="kv-val">' + esc(p.printerName) + '</div></div>' +
                '<div><div class="kv-label">Token</div><div class="kv-val">' + esc(item.maskedToken) + '</div></div>' +
                '<div><div class="kv-label">Impressions OK</div><div class="kv-val">' + item.jobsPrinted + '</div></div>' +
                '<div><div class="kv-label">Échecs</div><div class="kv-val">' + item.jobsFailed + '</div></div>' +
              '</div>' +

              '<div class="tuning">' +
                '<label>Échelle' +
                  '<select onchange="quickTune(\\'' + p.id + '\\', { scaleOverride: this.value })">' +
                    '<option value="auto"' + (p.scaleOverride === "auto" ? " selected" : "") + '>Auto (Hub)</option>' +
                    '<option value="fit"' + (p.scaleOverride === "fit" ? " selected" : "") + '>Ajuster (fit)</option>' +
                    '<option value="shrink"' + (p.scaleOverride === "shrink" ? " selected" : "") + '>Réduire (shrink)</option>' +
                    '<option value="noscale"' + (p.scaleOverride === "noscale" ? " selected" : "") + '>1:1 mm (noscale)</option>' +
                  '</select>' +
                '</label>' +
                '<label>Orientation' +
                  '<select onchange="quickTune(\\'' + p.id + '\\', { orientation: this.value })">' +
                    '<option value="auto"' + (p.orientation === "auto" ? " selected" : "") + '>Auto</option>' +
                    '<option value="portrait"' + (p.orientation === "portrait" ? " selected" : "") + '>Portrait</option>' +
                    '<option value="landscape"' + (p.orientation === "landscape" ? " selected" : "") + '>Paysage</option>' +
                  '</select>' +
                '</label>' +
                '<label>Papier Windows' +
                  '<input value="' + esc(p.paperName || "") + '" placeholder="Défaut pilote" onchange="quickTune(\\'' + p.id + '\\', { paperName: this.value })" />' +
                '</label>' +
              '</div>' +

              (item.lastError ? '<div class="err-box">Dernière erreur : ' + esc(item.lastError) + '</div>' : '') +

              '<div class="card-actions">' +
                '<div class="card-actions-group">' +
                  (isRunning
                    ? '<button class="btn-warn btn-sm" onclick="togglePrinter(\\'' + p.id + '\\', false)">⏸ Arrêter</button>'
                    : '<button class="btn-ok btn-sm" onclick="togglePrinter(\\'' + p.id + '\\', true)">▶ Démarrer</button>') +
                  '<button class="btn-light btn-sm" onclick="openTestModal(\\'' + p.id + '\\')">Test cadrage</button>' +
                '</div>' +
                '<div class="card-actions-group">' +
                  '<button class="btn-light btn-sm" onclick="openEditModal(\\'' + p.id + '\\')">Modifier</button>' +
                  '<button class="btn-del btn-sm" onclick="deletePrinter(\\'' + p.id + '\\')">Supprimer</button>' +
                '</div>' +
              '</div>' +
            '</div>'
          );
        }).join("") + '</div>';
      }

      const logsEl = document.getElementById("logsList");
      if (!state.logs.length) {
        logsEl.innerHTML = '<div style="color:#64748b">Aucun événement pour le moment.</div>';
      } else {
        logsEl.innerHTML = state.logs.map(l => {
          const t = new Date(l.timestamp).toLocaleTimeString("fr-FR");
          return (
            '<div class="log-row">' +
              '<span class="log-time">' + t + '</span>' +
              '<span class="log-lvl lvl-' + l.level + '">' + l.level.toUpperCase() + '</span>' +
              (l.printerLabel ? '<span class="log-tag">[' + esc(l.printerLabel) + ']</span>' : '') +
              '<span>' + esc(l.message) + '</span>' +
            '</div>'
          );
        }).join("");
      }
    }

    async function quickTune(id, patch) {
      try {
        await api("/api/printers/" + id, { method: "PATCH", body: JSON.stringify(patch) });
        notify("ok", "Réglage enregistré immédiatement.");
        await refreshState();
      } catch (e) { notify("err", e.message); }
    }

    async function togglePrinter(id, start) {
      try {
        await api("/api/printers/" + id + (start ? "/start" : "/stop"), { method: "POST" });
        await refreshState();
      } catch (e) { notify("err", e.message); }
    }

    async function deletePrinter(id) {
      if (!confirm("Supprimer cette configuration d'imprimante ?")) return;
      try {
        await api("/api/printers/" + id, { method: "DELETE" });
        notify("ok", "Imprimante supprimée.");
        await refreshState();
      } catch (e) { notify("err", e.message); }
    }

    function openAddModal() {
      document.getElementById("modalTitle").textContent = "Ajouter une imprimante";
      document.getElementById("fId").value = "";
      document.getElementById("fLabel").value = "";
      document.getElementById("fHubUrl").value = "http://141.94.246.150:8088";
      document.getElementById("fToken").value = "";
      document.getElementById("fToken").required = true;
      document.getElementById("tokenHint").style.display = "none";
      document.getElementById("fPrinterManual").value = "";
      document.getElementById("fScale").value = "auto";
      document.getElementById("fOrientation").value = "auto";
      document.getElementById("fPaper").value = "";
      populatePrinterSelect("");
      document.getElementById("modalBackdrop").classList.add("open");
    }

    function openEditModal(id) {
      const item = state.printers.find(x => x.profile.id === id);
      if (!item) return;
      const p = item.profile;
      document.getElementById("modalTitle").textContent = "Modifier : " + p.label;
      document.getElementById("fId").value = p.id;
      document.getElementById("fLabel").value = p.label;
      document.getElementById("fHubUrl").value = p.hubUrl;
      document.getElementById("fToken").value = "";
      document.getElementById("fToken").required = false;
      document.getElementById("tokenHint").style.display = "block";
      document.getElementById("fPrinterManual").value = p.printerName;
      document.getElementById("fScale").value = p.scaleOverride || "auto";
      document.getElementById("fOrientation").value = p.orientation || "auto";
      document.getElementById("fPaper").value = p.paperName || "";
      populatePrinterSelect(p.printerName);
      document.getElementById("modalBackdrop").classList.add("open");
    }

    function setTestSize(w, h) {
      document.getElementById("testW").value = String(w);
      document.getElementById("testH").value = String(h);
    }

    function openTestModal(id) {
      const item = state.printers.find(x => x.profile.id === id);
      if (!item) return;
      document.getElementById("testProfileId").value = id;
      document.getElementById("testPrinterTitle").textContent = item.profile.label;
      document.getElementById("testModalBackdrop").classList.add("open");
    }

    document.getElementById("fPrinterSelect").addEventListener("change", (e) => {
      if (e.target.value) {
        document.getElementById("fPrinterManual").value = e.target.value;
        if (!document.getElementById("fLabel").value.trim()) {
          document.getElementById("fLabel").value = e.target.value;
        }
      }
    });

    document.getElementById("printerForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("fId").value;
      const printerName = document.getElementById("fPrinterManual").value.trim() || document.getElementById("fPrinterSelect").value.trim();
      if (!printerName) { notify("err", "Sélectionnez ou saisissez un nom d'imprimante."); return; }

      const payload = {
        label: document.getElementById("fLabel").value.trim(),
        hubUrl: document.getElementById("fHubUrl").value.trim(),
        token: document.getElementById("fToken").value.trim(),
        printerName,
        scaleOverride: document.getElementById("fScale").value,
        orientation: document.getElementById("fOrientation").value,
        paperName: document.getElementById("fPaper").value.trim(),
      };
      if (id && !payload.token) delete payload.token;

      try {
        if (id) {
          await api("/api/printers/" + id, { method: "PATCH", body: JSON.stringify(payload) });
          notify("ok", "Imprimante mise à jour !");
        } else {
          await api("/api/printers", { method: "POST", body: JSON.stringify(payload) });
          notify("ok", "Imprimante ajoutée et connexion lancée !");
        }
        document.getElementById("modalBackdrop").classList.remove("open");
        await refreshState();
      } catch (err) {
        notify("err", err.message);
      }
    });

    document.getElementById("testForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const id = document.getElementById("testProfileId").value;
      const widthMm = Number(document.getElementById("testW").value) || 70;
      const heightMm = Number(document.getElementById("testH").value) || 45;
      try {
        const res = await api("/api/printers/" + id + "/test", {
          method: "POST",
          body: JSON.stringify({ widthMm, heightMm }),
        });
        document.getElementById("testModalBackdrop").classList.remove("open");
        notify("ok", "Test lancé : " + (res.summary || "OK"));
        await refreshState();
      } catch (err) {
        notify("err", err.message);
      }
    });

    let discoveredCache = [];

    async function loadDiscoveredPrinters() {
      const listEl = document.getElementById("discoverList");
      listEl.innerHTML = '<div style="font-size:12px;color:#64748b;padding:12px">Scan des imprimantes installées sur ce PC…</div>';
      try {
        const res = await api("/api/discover");
        discoveredCache = res.printers || [];
        if (!discoveredCache.length) {
          listEl.innerHTML = '<div class="err-box">Aucune imprimante détectée sur ce PC. Vérifiez que vos pilotes Windows sont installés.</div>';
          return;
        }
        listEl.innerHTML = discoveredCache.map((p, idx) => {
          const checked = !p.isVirtual && !p.alreadyLinked ? " checked" : "";
          const badge = p.alreadyLinked
            ? '<span class="pill pill-CONNECTED" style="font-size:10px;padding:2px 7px">Déjà liée</span>'
            : p.isVirtual
            ? '<span class="pill pill-STOPPED" style="font-size:10px;padding:2px 7px">Virtuelle</span>'
            : '<span class="pill pill-CONNECTING" style="font-size:10px;padding:2px 7px">Nouvelle</span>';
          return (
            '<div style="display:grid;grid-template-columns:auto 1fr 190px;gap:8px;align-items:center;border:1px solid #e2e8f0;border-radius:12px;padding:8px 10px;background:' + (p.isVirtual ? '#f8fafc' : '#fff') + '">' +
              '<input type="checkbox" class="disc-chk" data-idx="' + idx + '"' + checked + ' style="width:17px;height:17px;cursor:pointer" />' +
              '<div>' +
                '<div style="font-weight:800;font-size:13px;display:flex;align-items:center;gap:6px;flex-wrap:wrap">' + esc(p.name) + ' ' + badge + '</div>' +
              '</div>' +
              '<select class="disc-role" data-idx="' + idx + '" style="border:1px solid #cbd5e1;border-radius:8px;padding:5px 7px;font-size:12px;font-weight:700">' +
                '<option value="SHIPPING"' + (p.suggestedRole === "SHIPPING" ? " selected" : "") + '>Colissimo 10×15</option>' +
                '<option value="PRODUCT_LABEL"' + (p.suggestedRole === "PRODUCT_LABEL" ? " selected" : "") + '>Étiquettes Produits</option>' +
                '<option value="RECEIPT"' + (p.suggestedRole === "RECEIPT" ? " selected" : "") + '>Ticket Caisse 80mm</option>' +
                '<option value="DOCUMENT_A4"' + (p.suggestedRole === "DOCUMENT_A4" ? " selected" : "") + '>Documents / Factures A4</option>' +
                '<option value="BOTH"' + (p.suggestedRole === "BOTH" ? " selected" : "") + '>Polyvalente</option>' +
              '</select>' +
            '</div>'
          );
        }).join("");
      } catch (e) {
        listEl.innerHTML = '<div class="err-box">Erreur de scan : ' + esc(e.message) + '</div>';
      }
    }

    function openDiscoverModal() {
      document.getElementById("discoverModalBackdrop").classList.add("open");
      loadDiscoveredPrinters();
    }

    document.getElementById("btnAutoDiscover").addEventListener("click", openDiscoverModal);
    document.getElementById("btnRescanDiscover").addEventListener("click", loadDiscoveredPrinters);
    document.getElementById("btnCancelDiscover").addEventListener("click", () => {
      document.getElementById("discoverModalBackdrop").classList.remove("open");
    });

    document.getElementById("discoverForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const checkboxes = Array.from(document.querySelectorAll(".disc-chk"));
      const items = [];
      checkboxes.forEach(chk => {
        if (!chk.checked) return;
        const idx = Number(chk.getAttribute("data-idx"));
        const p = discoveredCache[idx];
        const roleEl = document.querySelector('.disc-role[data-idx="' + idx + '"]');
        if (p) {
          items.push({
            printerName: p.name,
            label: p.suggestedLabel,
            role: roleEl ? roleEl.value : p.suggestedRole,
            scaleMode: p.suggestedScaleMode,
          });
        }
      });
      if (!items.length) {
        notify("err", "Cochez au moins une imprimante à lier.");
        return;
      }
      const btn = document.getElementById("btnSubmitDiscover");
      btn.disabled = true;
      btn.textContent = "Liaison en cours…";
      try {
        const res = await api("/api/auto-pair", {
          method: "POST",
          body: JSON.stringify({
            hubUrl: document.getElementById("dHubUrl").value.trim(),
            location: document.getElementById("dLocation").value.trim(),
            email: document.getElementById("dEmail").value.trim(),
            password: document.getElementById("dPassword").value,
            items,
          }),
        });
        document.getElementById("discoverModalBackdrop").classList.remove("open");
        document.getElementById("dPassword").value = "";
        notify("ok", (res.linked || []).length + " imprimante(s) liée(s) et connectée(s) automatiquement !");
        await refreshState();
      } catch (err) {
        notify("err", err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Lier les imprimantes cochées";
      }
    });

    document.getElementById("btnAdd").addEventListener("click", openAddModal);
    document.getElementById("btnCancelModal").addEventListener("click", () => {
      document.getElementById("modalBackdrop").classList.remove("open");
    });
    document.getElementById("btnCancelTest").addEventListener("click", () => {
      document.getElementById("testModalBackdrop").classList.remove("open");
    });
    document.getElementById("btnRefreshPrinters").addEventListener("click", refreshSystemPrinters);
    document.getElementById("btnModalRefresh").addEventListener("click", refreshSystemPrinters);
    document.getElementById("btnClearLogs").addEventListener("click", async () => {
      await api("/api/logs/clear", { method: "POST" });
      await refreshState();
    });
    document.getElementById("btnShutdown").addEventListener("click", async () => {
      if (!confirm("Arrêter complètement Intercom Print Agent sur ce PC ?")) return;
      clearInterval(pollTimer);
      try { await api("/api/shutdown", { method: "POST" }); } catch {}
      document.getElementById("appMain").style.display = "none";
      document.getElementById("stoppedScreen").classList.add("show");
    });

    refreshSystemPrinters();
    refreshState();
    pollTimer = setInterval(refreshState, 2000);
  </script>
</body>
</html>`
