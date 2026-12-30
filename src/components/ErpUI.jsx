import React, { useEffect } from 'react';
import { Search, X } from 'lucide-react';
import FlowText from './FlowText.jsx';

const TONE_MAP = {
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  amber: 'bg-amber-100 text-amber-900 border-amber-200',
  rose: 'bg-rose-100 text-rose-800 border-rose-200',
  sky: 'bg-sky-100 text-sky-800 border-sky-200',
  indigo: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  violet: 'bg-violet-100 text-violet-800 border-violet-200',
  teal: 'bg-teal-100 text-teal-800 border-teal-200',
  orange: 'bg-orange-100 text-orange-900 border-orange-200',
  stone: 'bg-stone-200/80 text-stone-800 border-stone-300',
};

const KPI_BORDER = {
  emerald: 'border-t-emerald-600',
  amber: 'border-t-amber-500',
  rose: 'border-t-rose-500',
  sky: 'border-t-sky-500',
  indigo: 'border-t-indigo-600',
  teal: 'border-t-teal-600',
  orange: 'border-t-orange-500',
  violet: 'border-t-violet-600',
};

export function themeOf(theme = {}) {
  return {
    cardBg: theme.cardBg || 'bg-white border border-stone-200 shadow-sm',
    subtleBg: theme.subtleBg || 'bg-stone-50 border border-stone-200/80',
    inputBg: theme.inputBg || 'bg-white border border-stone-300 text-stone-900',
    tableHead: theme.tableHead || 'bg-stone-100 text-stone-700 border-b border-stone-200',
    tableRowHover: theme.tableRowHover || 'hover:bg-stone-50',
    divideCls: theme.divideCls || 'divide-stone-200',
    textMain: theme.textMain || 'text-stone-900',
    textSoft: theme.textSoft || 'text-stone-700',
    textMuted: theme.textMuted || 'text-stone-500',
    isDark: Boolean(theme.isDark),
  };
}

export function PageHeader({ icon: Icon, iconCls = 'bg-emerald-100 text-emerald-700', title, subtitle, theme, actions, tabs }) {
  const t = themeOf(theme);
  const inlineTriple = Boolean(tabs && actions);
  return (
    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        {Icon && (
          <span className={`w-8 h-8 rounded-xl grid place-items-center shrink-0 ${iconCls}`}>
            <Icon className="w-4 h-4" />
          </span>
        )}
        <div className="min-w-0">
          <h2 className={`text-base sm:text-lg font-black leading-tight truncate ${t.textMain}`}>{title}</h2>
          {subtitle && !inlineTriple && <p className={`text-[11px] truncate ${t.textMuted}`}>{subtitle}</p>}
        </div>
      </div>
      {tabs && <div className={`min-w-0 ${inlineTriple ? 'lg:mx-auto' : 'lg:ml-auto'}`}>{tabs}</div>}
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function TabBar({ items, active, onChange, theme, accentCls = 'bg-emerald-600 text-white shadow-sm', wrap = false }) {
  const t = themeOf(theme);
  return (
    <div className={`flex items-center gap-1 p-1 rounded-xl w-full ${wrap ? 'flex-wrap' : 'lg:w-fit overflow-x-auto scrollbar-none'} ${t.subtleBg}`}>
      {items.map((item) => {
        const isActive = active === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            aria-pressed={isActive}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition flex items-center gap-1.5 ${
              isActive ? accentCls : `${t.textSoft} hover:bg-black/5`
            }`}
          >
            <span>{item.label}</span>
            {item.count != null && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono leading-none ${
                  isActive ? 'bg-white/25 text-white' : 'bg-black/10 opacity-80'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function KpiRow({ items, theme, cols = 'grid-cols-2 lg:grid-cols-4' }) {
  const t = themeOf(theme);
  return (
    <div className={`grid ${cols} gap-3 items-stretch`}>
      {items.map((item) => (
        <div
          key={item.label}
          className={`${t.cardBg} h-full flex flex-col justify-between rounded-2xl px-3.5 py-3 border-t-[3px] ${KPI_BORDER[item.tone] || KPI_BORDER.emerald} min-w-0`}
        >
          <div className={`text-[10px] font-bold uppercase tracking-wider truncate ${t.textMuted}`}>{item.label}</div>
          <div className={`mt-1 text-base sm:text-lg font-black font-mono tabular-nums truncate ${item.valueCls || t.textMain}`}>
            {item.value}
          </div>
          {item.hint && <div className={`mt-0.5 text-[10px] truncate ${t.textMuted}`}>{item.hint}</div>}
        </div>
      ))}
    </div>
  );
}

export function StatusBadge({ children, tone = 'stone' }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-extrabold whitespace-nowrap ${TONE_MAP[tone] || TONE_MAP.stone}`}>
      {children}
    </span>
  );
}

export function DataCard({ title, subtitle, search, onSearch, searchPlaceholder = 'Search...', toolbar, children, theme }) {
  const t = themeOf(theme);
  return (
    <section className={`${t.cardBg} h-full flex flex-col rounded-2xl overflow-hidden`}>
      <div className={`px-4 py-3 border-b ${t.isDark ? 'border-amber-900/35' : 'border-stone-200/80'} flex flex-col sm:flex-row sm:items-center justify-between gap-2.5`}>
        <div className="min-w-0">
          <h3 className={`text-xs font-black uppercase tracking-wider truncate ${t.textMain}`}><FlowText text={title} /></h3>
          {subtitle && <p className={`text-[11px] truncate ${t.textMuted}`}>{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {typeof onSearch === 'function' && (
            <label className="relative">
              <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${t.textMuted}`} />
              <input
                type="search"
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                placeholder={searchPlaceholder}
                className={`pl-8 pr-3 py-1.5 rounded-xl text-xs w-44 sm:w-52 ${t.inputBg}`}
              />
            </label>
          )}
          {toolbar}
        </div>
      </div>
      {children}
    </section>
  );
}

export function DataTable({ headers, rows, emptyText = 'No records found.', minWidth = 'min-w-[680px]', theme }) {
  const t = themeOf(theme);
  if (!rows.length) {
    return <p className={`px-4 py-8 text-center text-xs font-semibold ${t.textMuted}`}>{emptyText}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className={`w-full ${minWidth} text-left text-xs`}>
        <thead className={t.tableHead}>
          <tr>
            {headers.map((h) => (
              <th
                key={h.label}
                className={`px-3.5 py-2.5 text-[10px] font-black uppercase tracking-wider whitespace-nowrap ${h.align === 'right' ? 'text-right' : h.align === 'center' ? 'text-center' : 'text-left'}`}
              >
                <FlowText text={h.label} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={`divide-y ${t.divideCls}`}>{rows}</tbody>
      </table>
    </div>
  );
}

export function AppModal({ open = true, title, subtitle, onClose, maxWidth = 'max-w-xl', theme, footer, error, children, onSubmit }) {
  const t = themeOf(theme);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;

  const content = (
    <>
      <div className={`px-5 py-3.5 border-b ${t.isDark ? 'border-amber-900/35' : 'border-stone-200'} flex items-start justify-between gap-3 shrink-0`}>
        <div className="min-w-0">
          <h3 className={`text-sm font-black truncate ${t.textMain}`}>{title}</h3>
          {subtitle && <p className={`text-[11px] truncate ${t.textMuted}`}>{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title}`}
          className={`p-1 rounded-lg cursor-pointer hover:bg-black/10 shrink-0 ${t.textSoft}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="px-5 py-4 overflow-y-auto flex-1 space-y-3 text-xs">
        {error && (
          <p role="alert" className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
            {error}
          </p>
        )}
        {children}
      </div>
      {footer && (
        <div className={`px-5 py-3 border-t ${t.isDark ? 'border-amber-900/35' : 'border-stone-200'} flex items-center justify-end gap-2 shrink-0 ${t.subtleBg}`}>
          {footer}
        </div>
      )}
    </>
  );

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      {onSubmit ? (
        <form
          onSubmit={onSubmit}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={`${t.cardBg} w-full ${maxWidth} max-h-[90dvh] rounded-2xl shadow-2xl flex flex-col overflow-hidden`}
        >
          {content}
        </form>
      ) : (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={`${t.cardBg} w-full ${maxWidth} max-h-[90dvh] rounded-2xl shadow-2xl flex flex-col overflow-hidden`}
        >
          {content}
        </div>
      )}
    </div>
  );
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="block text-[10px] font-bold uppercase tracking-wide opacity-75">{label}</span>
      {children}
      {hint && <span className="block text-[10px] opacity-65">{hint}</span>}
    </label>
  );
}

export function ModalTrigger({ label, title, subtitle, buttonCls, theme, maxWidth = 'max-w-3xl', children, className = '' }) {
  const [open, setOpen] = React.useState(false);
  const t = themeOf(theme);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          buttonCls ||
          `${t.subtleBg} ${t.textMain} px-3.5 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-between gap-2 cursor-pointer hover:shadow-sm transition ${className}`
        }
      >
        {label}
      </button>
      <AppModal open={open} title={title || (typeof label === 'string' ? label : 'Details')} subtitle={subtitle} theme={theme} maxWidth={maxWidth} onClose={() => setOpen(false)}>
        {typeof children === 'function' ? children(() => setOpen(false)) : children}
      </AppModal>
    </>
  );
}
