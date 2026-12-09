import Constants from "expo-constants";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const REQUEST_TIMEOUT_MS = 12_000;

/**
 * URL de la API. La define app.config.ts a partir de environments.json (ambiente APP_ENV);
 * EXPO_PUBLIC_API_URL en .env la reemplaza para apuntar a tu PC en desarrollo.
 */
export function getApiBaseUrl(): string {
  const fromConfig = Constants.expoConfig?.extra?.apiUrl;
  return (process.env.EXPO_PUBLIC_API_URL || (typeof fromConfig === "string" ? fromConfig : ""))
    .trim()
    .replace(/\/+$/, "");
}

export async function apiRequest<T = void>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    token?: string;
    /** Credencial del dispositivo (no vence): la usan las tareas en segundo plano. */
    deviceToken?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    throw new Error(
      "No se configuró la API. Revisa APP_ENV y environments.json, o define EXPO_PUBLIC_API_URL en el .env del proyecto móvil.",
    );
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  let response: Response;
  let responseText: string;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: options.method || "GET",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(options.deviceToken
          ? { Authorization: `Device ${options.deviceToken}` }
          : options.token
            ? { Authorization: `Bearer ${options.token}` }
            : {}),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: controller.signal,
    });
    responseText = await response.text();
  } catch {
    if (timedOut) {
      throw new Error(
        "La API tardó más de 12 segundos en responder. Verifica EXPO_PUBLIC_API_URL y que el servidor sea accesible desde esta red.",
      );
    }
    throw new Error(
      "No se pudo conectar con la API. Verifica EXPO_PUBLIC_API_URL y que el backend o el túnel de Cloudflare estén activos.",
    );
  } finally {
    clearTimeout(timeoutId);
  }

  let data: unknown;
  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = undefined;
    }
  }

  if (!response.ok) {
    const payload =
      typeof data === "object" && data !== null
        ? (data as { description?: string; message?: string })
        : undefined;
    const message =
      payload?.description ||
      payload?.message ||
      `La API respondió con el estado ${response.status}.`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}
