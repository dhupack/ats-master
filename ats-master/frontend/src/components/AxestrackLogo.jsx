/**
 * Axestrack logo mark — matches the brand X + three dots on navy.
 * size: pixel width/height (square). showText: show wordmark beside the mark.
 */
export default function AxestrackLogo({ size = 40, showText = false, textClass = '' }) {
  return (
    <div className="flex items-center gap-3">
      <img
        src="/icon.svg"
        alt="Axestrack"
        width={size}
        height={size}
        style={{ borderRadius: size * 0.18 }}
      />
      {showText && (
        <div>
          <p className={`font-headline font-bold leading-none tracking-tight ${textClass}`}>
            Axestrack ATS
          </p>
          <p className="text-[10px] uppercase tracking-widest font-bold mt-0.5 opacity-60">
            Talent Acquisition
          </p>
        </div>
      )}
    </div>
  )
}
