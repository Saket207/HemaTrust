import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import '../styles/workspace/dialog.css';

let openDialogs = 0;

interface DialogProps {
  title: string;
  /** Small printed line above the title */
  label?: string;
  icon?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** On a phone: a short sheet at the bottom. Without it the dialog fills the screen, which suits forms. */
  sheet?: boolean;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * One dialog for the whole workspace. The browser's own <dialog> keeps focus inside, closes on Escape,
 * gives focus back afterwards and stacks correctly when one dialog opens another.
 */
export const Dialog: React.FC<DialogProps> = ({ title, label, icon, size = 'md', sheet = false, onClose, children, footer }) => {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const page = document.documentElement;
    if (openDialogs === 0) {
      // Keep the page still when its scroll bar disappears
      page.style.setProperty('--wk-scrollbar', `${window.innerWidth - page.clientWidth}px`);
      page.classList.add('wk-scroll-lock');
    }
    openDialogs += 1;

    const onCancel = (e: Event) => {
      e.preventDefault();
      close.current();
    };
    // Some browsers close on a second Escape without asking first.
    const onNativeClose = () => {
      if (!dialog.open) close.current();
    };
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('close', onNativeClose);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('close', onNativeClose);
      dialog.close();
      openDialogs -= 1;
      if (openDialogs === 0) page.classList.remove('wk-scroll-lock');
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={ref} className={`wk-dialog wk-dialog-${size}${sheet ? ' wk-dialog-short' : ''}`} aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
      <div className="wk-dialog-sheet">
        <header className="wk-dialog-head">
          {icon && <span className="wk-dialog-icon" aria-hidden="true">{icon}</span>}
          <div>
            {label && <p className="wk-dialog-label">{label}</p>}
            <h2 id={titleId} tabIndex={-1}>{title}</h2>
          </div>
          <button type="button" className="wk-dialog-close" onClick={onClose} aria-label="Close this window">
            <X size={22} aria-hidden="true" />
          </button>
        </header>
        <div className="wk-dialog-body">{children}</div>
        {footer && <footer className="wk-dialog-foot">{footer}</footer>}
      </div>
    </dialog>
  );
};
