function Icon({ name, className = "" }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

export default function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  confirmVariant = "danger",
  onCancel,
  onConfirm,
  busy = false,
}) {
  if (!open) return null

  const confirmClass =
    confirmVariant === "primary" ? "app-button" : "app-button-danger"

  return (
    <div className="app-modal-shell" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title">
      <div className="app-modal-card max-w-sm p-7 text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
          <Icon name="warning" className="text-[28px]" aria-hidden="true" />
        </div>
        <h2 id="confirm-dialog-title" className="font-headline text-lg font-bold text-slate-900">
          {title}
        </h2>
        {description && (
          <p className="mt-2 text-sm leading-6 text-slate-500">
            {description}
          </p>
        )}
        <div className="mt-6 flex justify-center gap-3">
          <button type="button" onClick={onCancel} className="app-button-secondary" disabled={busy}>
            {cancelLabel}
          </button>
          <button type="button" onClick={onConfirm} className={confirmClass} disabled={busy}>
            {busy && <span className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
