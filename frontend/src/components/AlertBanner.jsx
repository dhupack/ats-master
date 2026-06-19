function Icon({ name, className = "" }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const VARIANT_META = {
  error: {
    icon: "error",
    className: "app-alert app-alert-error",
  },
  success: {
    icon: "check_circle",
    className: "app-alert app-alert-success",
  },
  warning: {
    icon: "warning",
    className: "app-alert app-alert-warning",
  },
}

export default function AlertBanner({
  variant = "error",
  message,
  className = "",
  icon = true,
}) {
  if (!message) return null

  const meta = VARIANT_META[variant] || VARIANT_META.error

  return (
    <div className={`${meta.className} ${className}`.trim()} aria-live="polite">
      {icon && <Icon name={meta.icon} className="mt-0.5 text-base shrink-0" aria-hidden="true" />}
      <p className="leading-5">{message}</p>
    </div>
  )
}
