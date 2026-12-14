import { useEffect, useState } from "react";
import LoadingButton from "./ui/LoadingButton";
import { useToast } from "../hooks/useToast";
import {
  getAlertSettings,
  saveAlertSettings,
  sendTestAlert,
  setDeviceAlertsMuted,
} from "../service/alertService";

const FIELDS = [
  "offlineEnabled",
  "offlineHours",
  "lowBatteryEnabled",
  "lowBatteryPercent",
  "emailEnabled",
  "telegramChatId",
];

const TEST_RESULT = {
  sent: "enviada",
  failed: "falló",
  disabled: "no activado",
  unavailable: "no configurado en el servidor",
};
// Página de la cuenta en Cuenta bgyato, donde se agrega y se confirma el correo.
const ACCOUNT_URL = `${(import.meta.env.VITE_OIDC_ISSUER || "").replace(/\/+$/, "")}/account`;
const CHANNEL_LABEL = { email: "Correo", telegram: "Telegram" };

const pickForm = (settings) =>
  Object.fromEntries(FIELDS.map((field) => [field, settings[field] ?? ""]));

const inputClass =
  "w-20 rounded-md border border-gray-600 bg-gray-900 px-2 py-1 text-center text-gray-100 focus:border-blue-400 focus:outline-none disabled:opacity-50";

function AlertSettingsCard() {
  const { addToast } = useToast();
  const [settings, setSettings] = useState(null);
  const [form, setForm] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [mutingId, setMutingId] = useState(null);

  useEffect(() => {
    let active = true;
    getAlertSettings()
      .then((data) => {
        if (!active) return;
        setSettings(data);
        setForm(pickForm(data));
      })
      .catch((error) => {
        if (active) setLoadError(error.description || "No se pudieron cargar las alertas.");
      });
    return () => {
      active = false;
    };
  }, []);

  if (loadError) {
    return <p role="alert" className="text-red-300">{loadError}</p>;
  }
  if (!settings || !form) {
    return <p className="text-gray-300">Cargando alertas…</p>;
  }

  const noChannel = !settings.emailAvailable && !settings.telegramAvailable;
  const dirty = FIELDS.some((field) => (settings[field] ?? "") !== form[field]);
  const update = (field) => (event) => {
    const { type, checked, value } = event.target;
    setForm((current) => ({
      ...current,
      [field]: type === "checkbox" ? checked : type === "number" ? Number(value) : value,
    }));
  };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const saved = await saveAlertSettings({ ...form, telegramChatId: form.telegramChatId.trim() });
      setSettings(saved);
      setForm(pickForm(saved));
      addToast("Alertas guardadas.", "success");
    } catch (error) {
      addToast(error.description || "No se pudieron guardar las alertas.", "error");
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    try {
      const result = await sendTestAlert();
      const summary = Object.entries(result)
        .map(([channel, status]) => `${CHANNEL_LABEL[channel] || channel}: ${TEST_RESULT[status] || status}`)
        .join(" · ");
      const anySent = Object.values(result).includes("sent");
      addToast(`Prueba — ${summary}`, anySent ? "success" : "error");
    } catch (error) {
      addToast(error.description || "No se pudo enviar la prueba.", "error");
    } finally {
      setTesting(false);
    }
  };

  const toggleMuted = async (device) => {
    setMutingId(device.id);
    try {
      await setDeviceAlertsMuted(device.id, !device.muted);
      setSettings((current) => ({
        ...current,
        devices: current.devices.map((item) =>
          item.id === device.id ? { ...item, muted: !device.muted } : item,
        ),
      }));
    } catch (error) {
      addToast(error.description || "No se pudo cambiar el dispositivo.", "error");
    } finally {
      setMutingId(null);
    }
  };

  return (
    <form onSubmit={save} className="space-y-6">
      {noChannel && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          El servidor todavía no tiene configurado el correo ni Telegram, así que las alertas no se
          pueden enviar. Puedes dejarlas listas desde ahora.
        </p>
      )}

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-400">Avisarme cuando</legend>
        <label className="flex flex-wrap items-center gap-2">
          <input type="checkbox" checked={form.offlineEnabled} onChange={update("offlineEnabled")} className="h-4 w-4 accent-blue-500" />
          <span>Un dispositivo pase</span>
          <input
            type="number" min={1} max={168} required aria-label="Horas sin reportar"
            value={form.offlineHours} onChange={update("offlineHours")} disabled={!form.offlineEnabled}
            className={inputClass}
          />
          <span>horas sin reportar</span>
        </label>
        <label className="flex flex-wrap items-center gap-2">
          <input type="checkbox" checked={form.lowBatteryEnabled} onChange={update("lowBatteryEnabled")} className="h-4 w-4 accent-blue-500" />
          <span>La batería baje de</span>
          <input
            type="number" min={5} max={50} required aria-label="Porcentaje de batería"
            value={form.lowBatteryPercent} onChange={update("lowBatteryPercent")} disabled={!form.lowBatteryEnabled}
            className={inputClass}
          />
          <span>% y no esté cargando</span>
        </label>
        <p className="text-sm text-gray-400">
          Recibes un solo aviso por episodio: se repite cuando el dispositivo vuelva a reportar o a cargar.
        </p>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-400">Recibirlas por</legend>
        <label className={`flex items-center gap-2 ${settings.emailAvailable ? "" : "opacity-50"}`}>
          <input
            type="checkbox" checked={form.emailEnabled} onChange={update("emailEnabled")}
            disabled={!settings.emailAvailable || !settings.email} className="h-4 w-4 accent-blue-500"
          />
          <span>
            Correo{settings.email ? ` a ${settings.email}` : " (sin correo confirmado)"}
            {!settings.emailAvailable && " — no configurado en el servidor"}
          </span>
        </label>
        {settings.emailAvailable && !settings.email && (
          <p className="ml-6 text-sm text-gray-400">
            Solo se usa un correo confirmado en Cuenta bgyato. Agrégalo o confírmalo en{" "}
            <a href={ACCOUNT_URL} target="_blank" rel="noreferrer" className="text-blue-300 underline">tu cuenta</a>{" "}
            y vuelve a abrir esta página.
          </p>
        )}
        <div className={settings.telegramAvailable ? "" : "opacity-50"}>
          <label className="flex flex-wrap items-center gap-2">
            <span>Telegram, chat ID</span>
            <input
              type="text" inputMode="numeric" placeholder="123456789" value={form.telegramChatId}
              onChange={update("telegramChatId")} disabled={!settings.telegramAvailable}
              pattern="-?\d{1,20}" title="Solo números (p. ej. 123456789)"
              className="w-40 rounded-md border border-gray-600 bg-gray-900 px-2 py-1 text-gray-100 focus:border-blue-400 focus:outline-none disabled:opacity-50"
            />
            {!settings.telegramAvailable && <span className="text-sm">— no configurado en el servidor</span>}
          </label>
          {settings.telegramAvailable && (
            <p className="mt-1 text-sm text-gray-400">
              Escribe <code>/start</code> a{" "}
              {settings.telegramBotUsername ? (
                <a href={`https://t.me/${settings.telegramBotUsername}`} target="_blank" rel="noreferrer" className="text-blue-300 underline">
                  @{settings.telegramBotUsername}
                </a>
              ) : (
                "el bot de OurDevices"
              )}{" "}
              y pega aquí tu chat ID (te lo dice{" "}
              <a href="https://t.me/userinfobot" target="_blank" rel="noreferrer" className="text-blue-300 underline">@userinfobot</a>).
              Déjalo vacío para no usar Telegram.
            </p>
          )}
        </div>
      </fieldset>

      <div className="flex flex-wrap gap-3">
        <LoadingButton type="submit" isLoading={saving} disabled={!dirty} className="bg-blue-600 px-5 hover:bg-blue-500">
          Guardar
        </LoadingButton>
        <LoadingButton
          type="button" onClick={test} isLoading={testing} disabled={noChannel || dirty}
          title={dirty ? "Guarda los cambios antes de probar" : undefined}
          className="bg-gray-700 px-5 hover:bg-gray-600"
        >
          Enviar prueba
        </LoadingButton>
      </div>

      {settings.devices.length > 0 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-gray-400">Dispositivos</legend>
          <ul className="divide-y divide-gray-700 border-y border-gray-700">
            {settings.devices.map((device) => (
              <li key={device.id} className="flex items-center justify-between gap-3 py-2">
                <span className={device.muted ? "text-gray-500 line-through" : ""}>{device.name}</span>
                <LoadingButton
                  type="button" onClick={() => toggleMuted(device)} isLoading={mutingId === device.id}
                  aria-pressed={device.muted}
                  className={`px-3 text-sm ${device.muted ? "bg-gray-600 hover:bg-gray-500" : "bg-gray-800 hover:bg-gray-700"}`}
                >
                  {device.muted ? "Silenciado" : "Silenciar"}
                </LoadingButton>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
    </form>
  );
}

export default AlertSettingsCard;
