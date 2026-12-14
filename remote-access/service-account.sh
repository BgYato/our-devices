#!/bin/bash
# Crea (o actualiza la contraseña de) la cuenta de servicio con la que el backend de Our Devices
# maneja MeshCentral: un grupo por usuario y el instalador del agente. Corre antes de arrancar el
# servidor, porque estos comandos de MeshCentral solo funcionan con el servidor detenido.
set -euo pipefail

user="${MESHCENTRAL_SERVICE_USER:-ourdevices-service}"
pass="${MESHCENTRAL_SERVICE_PASSWORD:-}"
if [[ -z "$pass" ]]; then
  echo "[service-account] Sin MESHCENTRAL_SERVICE_PASSWORD: el cliente no podrá instalar el agente solo."
  exit 0
fi
if [[ ! "$user" =~ ^[a-z0-9._-]{3,64}$ ]]; then
  echo "[service-account] MESHCENTRAL_SERVICE_USER solo admite minúsculas, números, punto, guion y guion bajo."
  exit 1
fi
if (( ${#pass} < 16 )); then
  echo "[service-account] MESHCENTRAL_SERVICE_PASSWORD debe tener al menos 16 caracteres (usa openssl rand -hex 32)."
  exit 1
fi

mc=(node /opt/meshcentral/meshcentral/meshcentral --configfile "$CONFIG_FILE")
out="$("${mc[@]}" --createaccount "$user" --pass "$pass" --name "Our Devices (servicio)" 2>&1 || true)"
if grep -q "already exists" <<<"$out"; then
  # Ya existía: se sincroniza la contraseña con el .env (y se desbloquea si lo estaba).
  "${mc[@]}" --resetaccount "$user" --pass "$pass" >/dev/null 2>&1 || true
  echo "[service-account] Cuenta $user lista."
elif grep -q "Done" <<<"$out"; then
  echo "[service-account] Cuenta $user creada."
else
  echo "[service-account] No se pudo crear la cuenta $user: $out"
  exit 1
fi
