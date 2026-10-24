import { h, icon } from './utils.js';
import type { MenuItemDef } from './types.js';

export interface PopupHandle {
  el: HTMLElement;
  close: () => void;
}

/**
 * Popups are mounted inside the grid root so they inherit the theme's CSS
 * variables, and positioned with `position: fixed` against the anchor.
 */
export class PopupManager {
  private current: PopupHandle | null = null;
  private cleanup: Array<() => void> = [];

  constructor(private host: HTMLElement) {}

  isOpen(): boolean {
    return !!this.current;
  }

  show(
    anchor: HTMLElement | { x: number; y: number },
    content: HTMLElement,
    opts: { onClose?: () => void; label?: string; restoreFocus?: HTMLElement | null; role?: string } = {},
  ): PopupHandle {
    this.close();
    const el = h('div', { class: 'agr-popup', role: opts.role ?? 'dialog', 'aria-label': opts.label ?? 'Menu', tabindex: '-1' }, [content]);
    this.host.append(el);
    const place = () => {
      const r = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, top: anchor.y, right: anchor.x };
      const pw = el.offsetWidth || 260;
      const ph = el.offsetHeight || 200;
      const vw = globalThis.innerWidth || 1024;
      const vh = globalThis.innerHeight || 768;
      let x = r.left;
      let y = r.bottom + 4;
      if (x + pw > vw - 8) x = Math.max(8, vw - pw - 8);
      if (y + ph > vh - 8) y = Math.max(8, r.top - ph - 4);
      el.style.left = `${Math.round(x)}px`;
      el.style.top = `${Math.round(y)}px`;
    };
    place();
    const onDown = (e: PointerEvent) => {
      if (!el.contains(e.target as Node) && !(anchor instanceof HTMLElement && anchor.contains(e.target as Node))) this.close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.close();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    el.addEventListener('keydown', onKey);
    const restore = opts.restoreFocus ?? (document.activeElement as HTMLElement | null);
    this.cleanup = [
      () => document.removeEventListener('pointerdown', onDown, true),
      () => el.removeEventListener('keydown', onKey),
    ];
    const handle: PopupHandle = {
      el,
      close: () => {
        if (this.current !== handle) return;
        this.cleanup.forEach((f) => f());
        this.cleanup = [];
        el.remove();
        this.current = null;
        opts.onClose?.();
        try {
          restore?.focus({ preventScroll: true });
        } catch {
          /* element may be gone */
        }
      },
    };
    this.current = handle;
    queueMicrotask(() => {
      const first = el.querySelector<HTMLElement>('input, select, button, [tabindex="0"]');
      (first ?? el).focus({ preventScroll: true });
    });
    return handle;
  }

  close(): void {
    this.current?.close();
  }

  destroy(): void {
    this.close();
  }
}

/** Accessible menu (role=menu) with arrow-key navigation. */
export function buildMenu(items: MenuItemDef[], onAction: () => void): HTMLElement {
  const list = h('div', { class: 'agr-menu', role: 'menu' });
  const buttons: HTMLButtonElement[] = [];
  const render = (defs: MenuItemDef[], container: HTMLElement, depth: number) => {
    for (const item of defs) {
      if (item.separator) {
        container.append(h('div', { class: 'agr-menu-sep', role: 'separator' }));
        continue;
      }
      const btn = h(
        'button',
        {
          type: 'button',
          class: `agr-menu-item ${(item.cssClasses ?? []).join(' ')}`,
          role: item.checked != null ? 'menuitemcheckbox' : 'menuitem',
          'aria-checked': item.checked != null ? String(item.checked) : undefined,
          disabled: item.disabled,
          style: depth ? `padding-left:${12 + depth * 14}px` : undefined,
          tabindex: '-1',
        },
        [
          h('span', { class: 'agr-menu-check', 'aria-hidden': 'true' }, [item.checked ? icon('check', 12) : '']),
          h('span', { class: 'agr-menu-label', text: item.name }),
          item.shortcut ? h('span', { class: 'agr-menu-shortcut', text: item.shortcut }) : null,
          item.subMenu ? icon('chevronDown', 12) : null,
        ],
      );
      buttons.push(btn);
      container.append(btn);
      if (item.subMenu) {
        const sub = h('div', { class: 'agr-submenu', role: 'group', hidden: true });
        btn.setAttribute('aria-haspopup', 'true');
        btn.setAttribute('aria-expanded', 'false');
        btn.addEventListener('click', () => {
          const open = sub.hidden;
          sub.hidden = !open;
          btn.setAttribute('aria-expanded', String(open));
        });
        render(item.subMenu, sub, depth + 1);
        container.append(sub);
      } else {
        btn.addEventListener('click', () => {
          if (item.disabled) return;
          onAction();
          item.action?.();
        });
      }
    }
  };
  render(items, list, 0);
  if (buttons[0]) buttons[0].tabIndex = 0;
  list.addEventListener('keydown', (e) => {
    const visible = buttons.filter((b) => b.offsetParent !== null || !b.closest('[hidden]'));
    const i = visible.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = visible[(i + (e.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length];
      next?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      visible[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      visible[visible.length - 1]?.focus();
    }
  });
  return list;
}
