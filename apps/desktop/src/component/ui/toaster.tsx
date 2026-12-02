import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useToastStore, type ToastTone } from '@/stores';

const TONE_STYLES: Record<ToastTone, string> = {
  success: 'border-emerald-700/70 bg-emerald-950/90 text-emerald-100',
  error: 'border-rose-700/70 bg-rose-950/90 text-rose-100',
  warning: 'border-amber-700/70 bg-amber-950/90 text-amber-100',
  info: 'border-indigo-700/70 bg-slate-900/95 text-slate-100',
};

const TONE_ICONS: Record<ToastTone, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const TONE_ICON_COLORS: Record<ToastTone, string> = {
  success: 'text-emerald-400',
  error: 'text-rose-400',
  warning: 'text-amber-400',
  info: 'text-indigo-400',
};

export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  const dismissToast = useToastStore((state) => state.dismissToast);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-5 bottom-5 z-50 flex w-full max-w-sm flex-col gap-2.5"
    >
      {toasts.map((item) => {
        const Icon = TONE_ICONS[item.tone];
        return (
          <div
            key={item.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-xl backdrop-blur-md transition-all duration-200 animate-in fade-in-0 slide-in-from-bottom-2 ${TONE_STYLES[item.tone]}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${TONE_ICON_COLORS[item.tone]}`} />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-xs font-semibold leading-snug">{item.title}</div>
              {item.description ? (
                <div className="text-[11px] leading-relaxed opacity-85">{item.description}</div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(item.id)}
              aria-label="Dismiss notification"
              className="shrink-0 cursor-pointer rounded p-0.5 opacity-60 transition hover:bg-white/10 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
