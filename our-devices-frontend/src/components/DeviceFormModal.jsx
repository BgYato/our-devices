import { useId, useState } from "react";
import { updateDevice } from "../service/deviceService";
import LoadingButton from "./ui/LoadingButton";
import Modal from "./ui/Modal";
import { useToast } from "../hooks/useToast";

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-white outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/40";

function DeviceFormModal({ device, onDeviceSaved, onClose }) {
  const [name, setName] = useState(device?.name || "");
  const [customName, setCustomName] = useState(device?.customName || "");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const { addToast } = useToast();
  const titleId = useId();
  const descriptionId = useId();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage("");
    try {
      const savedDevice = await updateDevice(device.id, {
        name: name.trim(),
        customName: customName.trim(),
      });
      onDeviceSaved(savedDevice);
      addToast("Dispositivo actualizado.", "success");
      onClose();
    } catch (err) {
      setErrorMessage(
        err.response?.data?.description ||
          err.response?.data?.message ||
          "No se pudo guardar el dispositivo."
      );
      setLoading(false);
    }
  };

  return (
    <Modal labelledBy={titleId} describedBy={descriptionId} onClose={onClose} canClose={!loading}>
      <h2 id={titleId} className="mb-1 text-xl font-semibold text-white">
        Editar dispositivo
      </h2>
      <p id={descriptionId} className="mb-5 text-sm text-slate-400">
        Actualiza el nombre o alias de este equipo.
      </p>

      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block text-sm font-medium text-slate-300">
          Nombre del dispositivo
          <input
            type="text"
            placeholder="Ej. PC oficina"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={inputClass}
            maxLength={100}
            required
            autoFocus
          />
        </label>
        <label className="block text-sm font-medium text-slate-300">
          Alias (opcional)
          <input
            type="text"
            placeholder="Ej. Mi estación de trabajo"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            className={inputClass}
            maxLength={100}
          />
        </label>

        {errorMessage && (
          <p role="alert" className="rounded-lg bg-red-950/70 px-3 py-2 text-sm text-red-200">
            {errorMessage}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
          >
            Cancelar
          </button>
          <LoadingButton type="submit" isLoading={loading} className="rounded-lg bg-blue-600 px-4 py-2 hover:bg-blue-500">
            Guardar cambios
          </LoadingButton>
        </div>
      </form>
    </Modal>
  );
}

export default DeviceFormModal;
