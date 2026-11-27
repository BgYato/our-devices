function UserMenu({ id, user, onLogout }) {
  const fullName = [user?.firstName, user?.lastName].filter(Boolean).join(" ");

  return (
    <div
      id={id}
      role="menu"
      aria-label="Menú de usuario"
      className="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/40"
    >
      {user ? (
        <div className="border-b border-slate-800 px-4 py-3">
          <p className="truncate text-sm font-medium text-slate-100">{fullName || user.username}</p>
          {user.email ? <p className="mt-0.5 truncate text-xs text-slate-400">{user.email}</p> : null}
        </div>
      ) : null}
      <button
        type="button"
        role="menuitem"
        onClick={onLogout}
        className="block w-full cursor-pointer px-4 py-2.5 text-left text-sm text-red-300 transition hover:bg-red-950/50 focus-visible:bg-red-950/50"
      >
        Cerrar sesión
      </button>
    </div>
  );
}

export default UserMenu;
