const BASE_CLASSES =
  "flex cursor-pointer items-center justify-center gap-2 rounded-lg py-2 font-semibold text-white shadow-lg transition duration-200 disabled:cursor-not-allowed disabled:opacity-50";

// Solo se aplican si no se pasa className: mezclar dos colores de fondo en Tailwind
// no garantiza cuál gana.
const DEFAULT_CLASSES = "w-full bg-blue-600 hover:bg-blue-500";

function LoadingButton({ isLoading, children, className, disabled, ...buttonProps }) {
  return (
    <button
      {...buttonProps}
      disabled={isLoading || disabled}
      aria-busy={isLoading || undefined}
      className={`${BASE_CLASSES} ${className || DEFAULT_CLASSES}`}
    >
      {isLoading ? (
        <>
          <svg
            className="h-5 w-5 animate-spin text-white"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
          </svg>
          <span className="sr-only">Procesando...</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}

export default LoadingButton;
