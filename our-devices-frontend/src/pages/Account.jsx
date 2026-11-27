import { useId, useState } from "react";
import { useNavigate } from "react-router-dom";
import LoadingButton from "../components/ui/LoadingButton";
import Modal from "../components/ui/Modal";
import useCurrentUser from "../hooks/useCurrentUser";
import { useToast } from "../hooks/useToast";
import { changePassword, deleteAccount, updateProfile } from "../service/authService";
import { formatDateTime } from "../utils/device";
import { clearSession } from "../utils/session";

const inputClass =
  "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950/60 px-3 py-2 text-slate-100 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-500/40";
const labelClass = "block text-sm font-medium text-slate-300";

function Card({ title, description, tone = "default", children }) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className={`rounded-2xl border bg-slate-900/80 p-6 ${
        tone === "danger" ? "border-red-900/60" : "border-slate-800"
      }`}
    >
      <h2 id={titleId} className={`text-lg font-semibold ${tone === "danger" ? "text-red-200" : "text-white"}`}>
        {title}
      </h2>
      {description ? <p className="mt-1 text-sm text-slate-400">{description}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function ErrorText({ children }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-lg bg-red-950/70 px-3 py-2 text-sm text-red-200">
      {children}
    </p>
  );
}

const normalize = (value) => value.trim().toLowerCase();

function ProfileForm({ user, onSaved, onEmailChanged }) {
  const [form, setForm] = useState({
    firstName: user.firstName ?? "",
    lastName: user.lastName ?? "",
    username: user.username ?? "",
    email: user.email ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const updateField = (event) =>
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  // Solo se envía lo que cambió (el backend acepta actualizaciones parciales).
  const changes = {};
  if (form.firstName.trim() !== (user.firstName ?? "")) changes.firstName = form.firstName.trim();
  if (form.lastName.trim() !== (user.lastName ?? "")) changes.lastName = form.lastName.trim();
  if (normalize(form.username) !== (user.username ?? "")) changes.username = form.username.trim();
  if (normalize(form.email) !== (user.email ?? "")) changes.email = form.email.trim();
  const hasChanges = Object.keys(changes).length > 0;
  const emailChanged = "email" in changes;

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!hasChanges) return;
    setSaving(true);
    setError("");
    try {
      const updatedUser = await updateProfile(changes);
      if (emailChanged) {
        onEmailChanged();
        return;
      }
      onSaved(updatedUser);
    } catch (err) {
      setError(err.description || "No se pudieron guardar tus datos.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          Nombre
          <input className={inputClass} name="firstName" autoComplete="given-name" maxLength={80}
            value={form.firstName} onChange={updateField} required />
        </label>
        <label className={labelClass}>
          Apellido
          <input className={inputClass} name="lastName" autoComplete="family-name" maxLength={80}
            value={form.lastName} onChange={updateField} required />
        </label>
      </div>
      <label className={labelClass}>
        Nombre de usuario
        <input className={inputClass} name="username" autoComplete="username" minLength={3} maxLength={30}
          pattern="[A-Za-z0-9._-]+" title="Usa letras, números, punto, guion o guion bajo."
          autoCapitalize="none" spellCheck={false}
          value={form.username} onChange={updateField} required />
      </label>
      <label className={labelClass}>
        Correo electrónico
        <input className={inputClass} name="email" type="email" autoComplete="email" maxLength={254}
          value={form.email} onChange={updateField} required aria-describedby="email-hint" />
        <span id="email-hint" className={`mt-1 block text-xs ${emailChanged ? "text-amber-300" : "text-slate-400"}`}>
          {emailChanged
            ? "Al guardar se cerrará tu sesión y deberás entrar con el correo nuevo."
            : "Lo usas para iniciar sesión."}
        </span>
      </label>

      <ErrorText>{error}</ErrorText>

      <div className="flex justify-end">
        <LoadingButton type="submit" isLoading={saving} disabled={!hasChanges}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm hover:bg-blue-500">
          Guardar cambios
        </LoadingButton>
      </div>
    </form>
  );
}

function PasswordForm({ accountName, onChanged }) {
  const emptyForm = { currentPassword: "", newPassword: "", confirmPassword: "" };
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const updateField = (event) =>
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    if (form.newPassword !== form.confirmPassword) {
      setError("Las contraseñas nuevas no coinciden.");
      return;
    }
    if (form.newPassword === form.currentPassword) {
      setError("La contraseña nueva debe ser distinta de la actual.");
      return;
    }
    setSaving(true);
    try {
      await changePassword(form.currentPassword, form.newPassword);
      setForm(emptyForm);
      onChanged();
    } catch (err) {
      setError(err.description || "No se pudo cambiar la contraseña.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Ayuda a los gestores de contraseñas a asociar el cambio con la cuenta. */}
      <input type="text" name="username" autoComplete="username" value={accountName} hidden readOnly />
      <label className={labelClass}>
        Contraseña actual
        <input className={inputClass} name="currentPassword" type="password" autoComplete="current-password"
          value={form.currentPassword} onChange={updateField} required />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={labelClass}>
          Contraseña nueva
          <input className={inputClass} name="newPassword" type="password" autoComplete="new-password"
            minLength={8} maxLength={72} value={form.newPassword} onChange={updateField} required
            aria-describedby="password-hint" />
        </label>
        <label className={labelClass}>
          Confirmar contraseña nueva
          <input className={inputClass} name="confirmPassword" type="password" autoComplete="new-password"
            minLength={8} maxLength={72} value={form.confirmPassword} onChange={updateField} required />
        </label>
      </div>
      <p id="password-hint" className="text-xs text-slate-400">Entre 8 y 72 caracteres.</p>

      <ErrorText>{error}</ErrorText>

      <div className="flex justify-end">
        <LoadingButton type="submit" isLoading={saving}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm hover:bg-blue-500">
          Cambiar contraseña
        </LoadingButton>
      </div>
    </form>
  );
}

function DeleteAccountDialog({ onCancel, onDeleted }) {
  const [password, setPassword] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const titleId = useId();
  const descriptionId = useId();

  const handleSubmit = async (event) => {
    event.preventDefault();
    setDeleting(true);
    setError("");
    try {
      await deleteAccount(password);
      onDeleted();
    } catch (err) {
      setError(err.description || "No se pudo eliminar la cuenta.");
      setDeleting(false);
    }
  };

  return (
    <Modal labelledBy={titleId} describedBy={descriptionId} onClose={onCancel} canClose={!deleting}>
      <h2 id={titleId} className="text-lg font-semibold text-white">¿Eliminar tu cuenta?</h2>
      <p id={descriptionId} className="mt-2 text-sm leading-6 text-slate-400">
        No podrás volver a iniciar sesión con ella ni ver tus dispositivos. Escribe tu
        contraseña para confirmar.
      </p>
      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <label className={labelClass}>
          Contraseña
          <input className={inputClass} type="password" autoComplete="current-password"
            value={password} onChange={(event) => setPassword(event.target.value)} required autoFocus />
        </label>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} disabled={deleting}
            className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-medium text-slate-200 transition hover:bg-slate-800 disabled:opacity-50">
            Cancelar
          </button>
          <LoadingButton type="submit" isLoading={deleting}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm hover:bg-red-500">
            Eliminar cuenta
          </LoadingButton>
        </div>
      </form>
    </Modal>
  );
}

export default function Account() {
  const { user, updateUser } = useCurrentUser();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  // La sesión se cierra cuando el token deja de ser válido para la cuenta.
  const endSession = (notice) => {
    clearSession();
    navigate("/login", { replace: true, state: { notice } });
  };

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-blue-300">Cuenta</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-white">Mi cuenta</h1>
        {user?.dateCreation ? (
          <p className="mt-2 text-sm text-slate-400">
            Miembro desde {formatDateTime(user.dateCreation)}
          </p>
        ) : null}
      </header>

      {!user ? (
        <p role="status" className="rounded-2xl border border-slate-800 bg-slate-900/50 p-8 text-center text-slate-400">
          Cargando tu cuenta...
        </p>
      ) : (
        <div className="space-y-6">
          <Card title="Datos personales" description="Así te identificas en Our Devices.">
            {/* key: si llegan datos nuevos del servidor, el formulario parte de ellos */}
            <ProfileForm
              key={user.updatedAt ?? user.id}
              user={user}
              onSaved={(updatedUser) => {
                updateUser(updatedUser);
                addToast("Datos actualizados.", "success");
              }}
              onEmailChanged={() => endSession("emailChanged")}
            />
          </Card>

          <Card title="Contraseña" description="Usa una contraseña que no utilices en otros sitios.">
            <PasswordForm accountName={user.email ?? ""} onChanged={() => addToast("Contraseña actualizada.", "success")} />
          </Card>

          <Card
            title="Eliminar cuenta"
            description="Se desactiva tu cuenta y dejas de tener acceso a tus dispositivos."
            tone="danger"
          >
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="rounded-lg border border-red-800 px-4 py-2 text-sm font-semibold text-red-200 transition hover:bg-red-950/60"
            >
              Eliminar mi cuenta
            </button>
          </Card>
        </div>
      )}

      {confirmingDelete ? (
        <DeleteAccountDialog
          onCancel={() => setConfirmingDelete(false)}
          onDeleted={() => endSession("accountDeleted")}
        />
      ) : null}
    </main>
  );
}
