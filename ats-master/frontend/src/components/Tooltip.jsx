export default function Tooltip({
  label,
  children,
  side = "top",
  align = "center",
}) {
  if (!label) return children

  const sideClass =
    side === "bottom"
      ? "top-full mt-2 group-hover/tooltip:translate-y-0 group-focus-within/tooltip:translate-y-0 -translate-y-1"
      : "bottom-full mb-2 group-hover/tooltip:-translate-y-0.5 group-focus-within/tooltip:-translate-y-0.5 translate-y-1"

  const alignClass =
    align === "start"
      ? "left-0"
      : align === "end"
        ? "right-0"
        : "left-1/2 -translate-x-1/2"

  return (
    <span className="relative inline-flex group/tooltip">
      {children}
      <span
        role="tooltip"
        className={`app-tooltip ${sideClass} ${alignClass} group-hover/tooltip:opacity-100 group-focus-within/tooltip:opacity-100`}
      >
        {label}
      </span>
    </span>
  )
}
