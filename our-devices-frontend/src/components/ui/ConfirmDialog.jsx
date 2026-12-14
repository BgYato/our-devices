import { useId } from "react";
import LoadingButton from "./LoadingButton";
import Modal from "./Modal";

export default function ConfirmDialog({
  title,
  message,
  confirmLabel = "Confirmar",
  busy = false,
  onConfirm,
  onCancel,
}) {
  const titleId = useId();
  const messageId = useId();

  return (
    <Modal labelledBy={titleId} describedBy={messageId} onClose={onCancel} canClose={!busy}>
      <h2 id={titleId} className="text-lg font-semibold text-white">
        {title}
      </h2>
      <p id={messageId} className="mt-2 text-sm leading-6 text-slate-400">
        {message}
      </p>
      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          autoFocus
          className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
        >
          Cancelar
        </button>
        <LoadingButton
          type="button"
          onClick={onConfirm}
          isLoading={busy}
          className="rounded-lg bg-red-600 px-4 py-2 text-sm hover:bg-red-500"
        >
          {confirmLabel}
        </LoadingButton>
      </div>
    </Modal>
  );
}
