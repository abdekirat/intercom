# Intercom Print Agent (Dymo LabelWriter 4XL)

Pont d'impression léger à installer sur un **Raspberry Pi** ou un **PC/Mini-PC** connecté en USB à la **Dymo LabelWriter 4XL**.

## Comment ça fonctionne ?
- La Dymo 4XL n'a pas de connexion Internet.
- Le Raspberry Pi / PC exécute ce Print Agent qui ouvre une **connexion WebSocket sortante** (`wss://`) vers votre Hub Intercom (aucune ouverture de port sur la box de l'entrepôt).
- Dès qu'un préparateur clique sur **« Valider et imprimer l'étiquette »** sur sa tablette (Wi-Fi, 4G ou PC), le Hub pousse le PDF 10×15 Colissimo au Print Agent, qui déclenche immédiatement l'impression silencieuse via **CUPS** (`lp -d DYMO_LabelWriter_4XL -o media=w288h432 -o fit-to-page`).

## Test local sans imprimante physique (`DRY_RUN=true`)
```bash
PRINT_AGENT_HUB_URL=http://localhost:4000 \
PRINT_AGENT_TOKEN=pa_dev_dymo_4xl_token_intercom_01 \
PRINT_AGENT_DRY_RUN=true \
pnpm --filter @intercom/print-agent dev
```
Les PDF 10×15 générés sont enregistrés dans `./printed-labels/`.

## Déploiement sur Raspberry Pi + Dymo 4XL
Voir `scripts/install-rpi.sh` pour l'installation automatique de `cups`, `printer-driver-dymo` et du service `systemd`.
