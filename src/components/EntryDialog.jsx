import React from 'react';
import { X } from 'lucide-react';

// Use the visible window so the keyboard doesn't cover actions on short screens.
export default function EntryDialog({ id, title, closeLabel, theme, onClose, onSubmit, onChange, error, submitLabel = 'Save', children }) {
  const ref = React.useRef(null);
  React.useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    const viewport = window.visualViewport;
    const fit = () => {
      dialog.style.setProperty('--available', (viewport?.height || innerHeight) + 'px');
      dialog.style.setProperty('--top', (viewport?.offsetTop || 0) + 'px');
    };
    fit();
    viewport?.addEventListener('resize', fit);
    viewport?.addEventListener('scroll', fit);
    return () => {
      viewport?.removeEventListener('resize', fit);
      viewport?.removeEventListener('scroll', fit);
      dialog.close();
    };
  }, []);

  return (
    <dialog ref={ref} className={'stock-dialog ' + theme.cardBg + ' ' + theme.textMain} aria-labelledby={id} onCancel={onClose}>
      <form onSubmit={onSubmit} onChange={onChange} className="stock-form text-xs">
        <div className="shrink-0 flex items-center justify-between border-b border-stone-400/20 px-4 py-3">
          <h3 id={id} className="font-black text-base">
            {title}
          </h3>
          <button type="button" aria-label={closeLabel} className="rounded-lg p-2" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="stock-fields grid gap-3 px-4 py-3">{children}</div>
        <div className="shrink-0 px-4 py-3 border-t border-stone-400/20">
          {error && (
            <p role="alert" className="bg-rose-50 text-rose-900 rounded-lg p-2 mb-2">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" className={'flex-1 py-2 rounded-xl font-bold ' + theme.subtleBg} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="flex-1 py-2 rounded-xl bg-teal-700 text-white font-black">
              {submitLabel}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
