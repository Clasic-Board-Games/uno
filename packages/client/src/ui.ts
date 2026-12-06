export const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
export const $$ = <T extends HTMLElement = HTMLElement>(s: string, root: ParentNode = document) => [...root.querySelectorAll(s)] as T[];
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const initials = (n: string) => n.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';

let toastT = 0;
export function toast(msg: string, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastT);
  toastT = window.setTimeout(() => (t.hidden = true), ms);
}

const M = () => $('#M');
let closeCurrent: ((v: string) => void) | null = null;

/** Show a modal. Resolves with the data-v of the button pressed. `setup` can wire extra controls. */
export function ask(title: string, body: string, setup?: (box: HTMLElement) => void): Promise<string> {
  closeModal('replaced');
  return new Promise(res => {
    const m = M();
    m.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${title}</h3>${body}</div>`;
    m.hidden = false;
    const box = m.firstElementChild as HTMLElement;
    closeCurrent = v => { closeCurrent = null; m.hidden = true; m.innerHTML = ''; res(v); };
    box.addEventListener('click', e => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-v]');
      if (b && !(b as HTMLButtonElement).disabled) closeCurrent?.(b.dataset.v!);
    });
    setup?.(box);
    (box.querySelector('button.pri, button') as HTMLElement | null)?.focus();
  });
}
export function closeModal(v = 'closed') { closeCurrent?.(v); }
export const modalOpen = () => !M().hidden;
