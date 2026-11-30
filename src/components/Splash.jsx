import { LogoMark } from './Logo'

export default function Splash({ label }) {
  return (
    <div className="h-full w-full relative overflow-hidden flex flex-col items-center justify-center app-bg">
      <div className="splash-aura" aria-hidden="true" />
      <div className="splash-grain" aria-hidden="true" />

      <div className="relative flex flex-col items-center splash-rise">
        <div className="splash-halo">
          <div className="splash-logo">
            <LogoMark size={96} />
          </div>
        </div>

        <h1 className="mt-6 font-display font-extrabold splash-word">وصل</h1>
        <p className="dim text-[13px] mt-2 tracking-wide splash-fade">{label}</p>

        <div className="flex gap-1.5 mt-8 splash-fade">
          <span className="splash-dot" />
          <span className="splash-dot" style={{ animationDelay: '.16s' }} />
          <span className="splash-dot" style={{ animationDelay: '.32s' }} />
        </div>
      </div>

      <p className="absolute bottom-9 text-[10px] dim tracking-[0.4em] uppercase splash-fade">WASL</p>
    </div>
  )
}
