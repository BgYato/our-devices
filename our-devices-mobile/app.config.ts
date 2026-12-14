/// <reference types="node" />
import { ConfigContext, ExpoConfig } from "expo/config";
import fs from "fs";
import path from "path";

/**
 * Elige la URL de la API desde environments.json (raíz del repositorio), el mismo archivo que
 * usan el cliente de escritorio y la web:
 *  - EXPO_PUBLIC_API_URL (en .env, para apuntar a tu PC por la IP de la red local) gana siempre;
 *  - si no, el ambiente APP_ENV (lo fija cada perfil de eas.json); por defecto, producción.
 * environments.local.json, al lado de environments.json, ajusta valores de un solo equipo.
 */
type Environment = { api_url?: string; label?: string };

function readJson(file: string): Record<string, Environment> {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
}

function loadEnvironments(): Record<string, Environment> {
  const root = path.resolve(__dirname, "..");
  const shared = readJson(path.join(root, "environments.json"));
  const local = readJson(path.join(root, "environments.local.json"));
  const merged: Record<string, Environment> = { ...shared };
  for (const [name, overrides] of Object.entries(local)) {
    merged[name] = { ...merged[name], ...overrides };
  }
  return merged;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const appEnv = process.env.APP_ENV || "production";
  const environment = loadEnvironments()[appEnv];
  if (!environment?.api_url && !process.env.EXPO_PUBLIC_API_URL) {
    throw new Error(
      `El ambiente «${appEnv}» no existe en environments.json o no tiene api_url. Revisa APP_ENV.`,
    );
  }
  const apiUrl = (process.env.EXPO_PUBLIC_API_URL || environment?.api_url || "").trim().replace(/\/+$/, "");
  const oidcIssuer = (process.env.EXPO_PUBLIC_OIDC_ISSUER || "https://auth.bgyato.com")
    .trim()
    .replace(/\/+$/, "");
  const oidcClientId = (process.env.EXPO_PUBLIC_OIDC_CLIENT_ID || "our-devices-521d4b").trim();

  return {
    ...(config as ExpoConfig),
    extra: {
      ...config.extra,
      appEnv,
      apiUrl,
      oidcIssuer,
      oidcClientId,
    },
  };
};
