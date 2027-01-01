import type { ReactNode } from "react";

// Same card look as the status boxes on the Orders page.
const COLORS: Record<string, [string, string]> = {
  all: ["border-slate-400 hover:bg-slate-400/10", "bg-slate-600"],
  order: ["border-violet-400 hover:bg-violet-400/10", "bg-violet-600"],
  ordered: ["border-violet-400 hover:bg-violet-400/10", "bg-violet-600"],
  pending: ["border-teal-400 hover:bg-teal-400/10", "bg-teal-600"],
  new: ["border-teal-400 hover:bg-teal-400/10", "bg-teal-600"],
  complete: ["border-green-400 hover:bg-green-400/10", "bg-green-600"],
  hold: ["border-amber-400 hover:bg-amber-400/10", "bg-amber-600"],
  phone_off: ["border-zinc-400 hover:bg-zinc-400/10", "bg-zinc-600"],
  not_received: ["border-orange-400 hover:bg-orange-400/10", "bg-orange-600"],
  later: ["border-blue-400 hover:bg-blue-400/10", "bg-blue-600"],
  will_take_later: ["border-blue-400 hover:bg-blue-400/10", "bg-blue-600"],
  fraud: ["border-red-400 hover:bg-red-400/10", "bg-red-600"],
  call_back: ["border-emerald-400 hover:bg-emerald-400/10", "bg-emerald-600"],
  call_back_later: ["border-emerald-400 hover:bg-emerald-400/10", "bg-emerald-600"],
};

export function StatusCards({ items, value, onChange }: {
  items: { key: string; label: string; count: ReactNode }[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <div role="group" aria-label="Status tabs" className="grid w-full grid-cols-[repeat(auto-fit,minmax(92px,1fr))] gap-1.5">
      {items.map((t) => {
        const [idle, on] = COLORS[t.key] ?? COLORS.all;
        const border = idle.split(" ")[0];
        const active = value === t.key;
        return (
          <button key={t.key} type="button" aria-pressed={active} onClick={() => onChange(t.key)}
            className={`flex min-w-0 flex-col items-center justify-center rounded-md border-2 px-1.5 py-1.5 transition-colors ${active ? `${border} ${on} text-white shadow-md` : `${idle} bg-card`}`}>
            <span className="w-full truncate text-center text-[11px] font-semibold leading-tight">{t.label}</span>
            <span className="text-base font-bold tabular-nums leading-tight">{t.count}</span>
          </button>
        );
      })}
    </div>
  );
}
