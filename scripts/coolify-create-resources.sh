#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Création automatique des ressources Intercom dans Coolify (via Coolify API v1)
#
# Prérequis :
#   1. Dans Coolify : Keys & Tokens → API tokens → Create (permissions: read + write + deploy)
#   2. Lancer :
#        COOLIFY_URL="http://141.94.246.150:8000" \
#        COOLIFY_TOKEN="votre_token_api_coolify" \
#        APP_DOMAIN="141.94.246.150" \
#        WEB_PORT="8088" \
#        bash scripts/coolify-create-resources.sh
# ==============================================================================

COOLIFY_URL="${COOLIFY_URL:-}"
COOLIFY_TOKEN="${COOLIFY_TOKEN:-}"
APP_DOMAIN="${APP_DOMAIN:-141.94.246.150}"
WEB_PORT="${WEB_PORT:-8088}"
COMPOSE_FILE="${COMPOSE_FILE:-/docker-compose.coolify.dev.yml}"
GIT_REPO="${GIT_REPO:-https://github.com/abdekirat/intercom}"
GIT_BRANCH="${GIT_BRANCH:-main}"
PROJECT_NAME="${PROJECT_NAME:-Intercom WMS}"
ADMIN_DEFAULT_EMAIL="${ADMIN_DEFAULT_EMAIL:-admin@intercom.local}"
ADMIN_DEFAULT_PASSWORD="${ADMIN_DEFAULT_PASSWORD:-admin1234}"
SEED_DEMO="${SEED_DEMO:-false}"

if [[ -z "$COOLIFY_URL" || -z "$COOLIFY_TOKEN" ]]; then
  echo "Erreur : définissez COOLIFY_URL (ex: http://141.94.246.150:8000) et COOLIFY_TOKEN."
  exit 1
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "Erreur : 'jq' est requis pour parser les réponses de l'API Coolify."
  exit 1
fi

API="${COOLIFY_URL%/}/api/v1"
AUTH_HEADER="Authorization: Bearer ${COOLIFY_TOKEN}"

api_get() {
  curl -fsSL -H "$AUTH_HEADER" -H "Accept: application/json" "${API}$1"
}

api_post() {
  curl -fsSL -X POST -H "$AUTH_HEADER" -H "Content-Type: application/json" -H "Accept: application/json" -d "$2" "${API}$1"
}

echo "==> 1/5 Détection du serveur Coolify..."
SERVER_UUID="${SERVER_UUID:-$(api_get "/servers" | jq -r '.[0].uuid // empty')}"
if [[ -z "$SERVER_UUID" ]]; then
  echo "Erreur : aucun serveur trouvé dans Coolify."
  exit 1
fi
echo "    Serveur : $SERVER_UUID"

echo "==> 2/5 Création (ou récupération) du projet '${PROJECT_NAME}'..."
PROJECT_UUID=$(api_get "/projects" | jq -r --arg name "$PROJECT_NAME" '.[] | select(.name == $name) | .uuid' | head -n1)
if [[ -z "$PROJECT_UUID" ]]; then
  PROJECT_UUID=$(api_post "/projects" "$(jq -n --arg name "$PROJECT_NAME" '{name: $name, description: "WMS Multi-Medusa v2 & Dymo 4XL"}')" | jq -r '.uuid')
  echo "    Projet créé : $PROJECT_UUID"
else
  echo "    Projet existant : $PROJECT_UUID"
fi

echo "==> 3/5 Création de la ressource Docker Compose (${COMPOSE_FILE})..."
PAYLOAD=$(jq -n \
  --arg project_uuid "$PROJECT_UUID" \
  --arg server_uuid "$SERVER_UUID" \
  --arg git_repository "$GIT_REPO" \
  --arg git_branch "$GIT_BRANCH" \
  --arg docker_compose_location "$COMPOSE_FILE" \
  '{
    project_uuid: $project_uuid,
    server_uuid: $server_uuid,
    environment_name: "production",
    git_repository: $git_repository,
    git_branch: $git_branch,
    build_pack: "dockercompose",
    docker_compose_location: $docker_compose_location,
    docker_compose_raw_compose_deployment: true,
    name: "intercom-wms",
    instant_deploy: false
  }')

APP_UUID=$(api_post "/applications/public" "$PAYLOAD" | jq -r '.uuid')
if [[ -z "$APP_UUID" || "$APP_UUID" == "null" ]]; then
  echo "Erreur lors de la création de l'application Coolify."
  exit 1
fi
echo "    Ressource créée : $APP_UUID"

echo "==> 4/5 Génération & injection des variables d'environnement..."
JWT_SECRET="${JWT_SECRET:-$(openssl rand -hex 32)}"
ENCRYPTION_KEY="${ENCRYPTION_KEY:-$(openssl rand -hex 32)}"
POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-$(openssl rand -hex 16)}"

ENV_PAYLOAD=$(jq -n \
  --arg APP_DOMAIN "$APP_DOMAIN" \
  --arg WEB_PORT "$WEB_PORT" \
  --arg JWT_SECRET "$JWT_SECRET" \
  --arg ENCRYPTION_KEY "$ENCRYPTION_KEY" \
  --arg POSTGRES_PASSWORD "$POSTGRES_PASSWORD" \
  --arg ADMIN_DEFAULT_EMAIL "$ADMIN_DEFAULT_EMAIL" \
  --arg ADMIN_DEFAULT_PASSWORD "$ADMIN_DEFAULT_PASSWORD" \
  --arg SEED_DEMO "$SEED_DEMO" \
  '{
    data: [
      { key: "APP_DOMAIN", value: $APP_DOMAIN, is_preview: false },
      { key: "WEB_PORT", value: $WEB_PORT, is_preview: false },
      { key: "ROUTER_PREFIX", value: "intercomdev", is_preview: false },
      { key: "ENABLE_TRAEFIK", value: "false", is_preview: false },
      { key: "JWT_SECRET", value: $JWT_SECRET, is_preview: false },
      { key: "ENCRYPTION_KEY", value: $ENCRYPTION_KEY, is_preview: false },
      { key: "POSTGRES_PASSWORD", value: $POSTGRES_PASSWORD, is_preview: false },
      { key: "ADMIN_DEFAULT_EMAIL", value: $ADMIN_DEFAULT_EMAIL, is_preview: false },
      { key: "ADMIN_DEFAULT_PASSWORD", value: $ADMIN_DEFAULT_PASSWORD, is_preview: false },
      { key: "SEED_DEMO", value: $SEED_DEMO, is_preview: false }
    ]
  }')

api_post "/applications/${APP_UUID}/envs/bulk" "$ENV_PAYLOAD" >/dev/null
echo "    Variables injectées avec succès."

echo "==> 5/5 Déclenchement du déploiement dans Coolify..."
api_get "/deploy?uuid=${APP_UUID}&force=true" >/dev/null

echo ""
echo "=================================================================="
echo "  Ressources Coolify créées et déploiement lancé !"
echo "  - Application UUID : ${APP_UUID}"
echo "  - URL Intercom     : http://${APP_DOMAIN}:${WEB_PORT}"
echo "  - Admin            : ${ADMIN_DEFAULT_EMAIL} / ${ADMIN_DEFAULT_PASSWORD}"
echo "  - ENCRYPTION_KEY   : ${ENCRYPTION_KEY} (à sauvegarder hors serveur)"
echo "=================================================================="
