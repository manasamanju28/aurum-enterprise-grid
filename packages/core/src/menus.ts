import { h, icon } from './utils.js';
import type { MenuItemDef } from './types.js';

export interface PopupHandle {
  el: HTMLElement;
  close: () => void;
}

/** Keep a fixed-position box inside the viewport (8px margin). */
export function clampToViewport(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const vw = globalThis.innerWidth || 1024;
  const vh = globalThis.innerHeight || 768;
  return {
    x: Math.max(8, Math.min(x, vw - w - 8)),
    y: Math.max(8, Math.min(y, vh - h - 8)),
  };
}

/**
 * Popups are mounted inside the grid root so they inherit the theme's CSS
 * variables, and positioned with `position: fixed` against the anchor.
 */
export class PopupManager {
  private current: PopupHandle | null = null;
  private cleanup: Array<() => void> = [];

  constructor(private hostRef: HTMLElement | (() => HTMLElement)) {}

  private get host(): HTMLElement {
    return typeof this.hostRef === 'function' ? this.hostRef() : this.hostRef;
  }

  isOpen(): boolean {
    return !!this.current;
  }

  show(
    anchor: HTMLElement | { x: number; y: number },
    content: HTMLElement,
    opts: { onClose?: () => void; label?: string; restoreFocus?: HTMLElement | null; role?: string; className?: string } = {},
  ): PopupHandle {
    this.close();
    const el = h('div', { class: `agr-popup ${opts.className ?? ''}`, role: opts.role ?? 'dialog', 'aria-label': opts.label ?? 'Menu', tabindex: '-1' }, [content]);
    this.host.append(el);
    // a button inside a column header (filter funnel, column menu) always opens directly below its header,
    // in the same place every time: never flipped above it. When there isn't room below, the page is
    // scrolled once (on opening) so the header moves up, and the popup scrolls inside itself if still needed.
    const headerCell = anchor instanceof HTMLElement ? anchor.closest<HTMLElement>('.agr-header-cell, .agr-floating-cell') : null;
    let opening = true;
    const place = () => {
      const a = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, top: anchor.y, right: anchor.x };
      const cell = headerCell;
      el.style.maxHeight = '';
      el.style.overflowY = '';
      const pw = el.offsetWidth || 260;
      let ph = el.offsetHeight || 200;
      const vh = globalThis.innerHeight || 768;
      const gap = 4;
      if (cell) {
        let v = cell.getBoundingClientRect();
        let below = vh - v.bottom - gap - 8;
        if (opening && below < ph) {
          // too close to the bottom of the window: bring the header up so the whole popup fits under it,
          // but keep the header itself in view (below a sticky site header)
          const need = Math.max(0, Math.min(ph - below, v.top - 80));
          const scroller = document.scrollingElement;
          if (scroller) scroller.scrollTop += need;
          v = cell.getBoundingClientRect();
          below = vh - v.bottom - gap - 8;
        }
        if (ph > below) {
          el.style.maxHeight = `${Math.max(120, Math.floor(below))}px`;
          el.style.overflowY = 'auto';
          ph = Math.max(120, below);
        }
        const x = clampToViewport(Math.max(v.left, a.left - 24), 0, pw, 0).x;
        el.style.left = `${Math.round(x)}px`;
        el.style.top = `${Math.round(v.bottom + gap)}px`;
        return;
      }
      const v = a;
      const below = vh - v.bottom - gap - 8;
      const above = v.top - gap - 8;
      let y: number;
      if (ph <= below) y = v.bottom + gap;
      else if (ph <= above) y = v.top - gap - ph;
      else {
        // fits on neither side: use the roomier side and scroll inside the popup
        const room = Math.max(below, above, 160);
        el.style.maxHeight = `${Math.floor(room)}px`;
        el.style.overflowY = 'auto';
        ph = Math.min(ph, room);
        y = below >= above ? v.bottom + gap : v.top - gap - ph;
      }
      const p = clampToViewport(a.left, y, pw, ph);
      el.style.left = `${Math.round(p.x)}px`;
      el.style.top = `${Math.round(Math.max(8, y))}px`;
    };
    place();
    opening = false;
    const onDown = (e: PointerEvent) => {
      if (!el.contains(e.target as Node) && !(anchor instanceof HTMLElement && anchor.contains(e.target as Node))) this.close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.stopPropagation();
        this.close();
      }
    };
    const onResize = () => this.close();
    // the page or grid scrolled: follow the anchor (or close once it has scrolled out of view)
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && el.contains(e.target)) return;
      if (anchor instanceof HTMLElement) {
        const r = anchor.getBoundingClientRect();
        if (!anchor.isConnected || r.bottom < 0 || r.top > (globalThis.innerHeight || 768)) {
          this.close();
          return;
        }
      }
      place();
    };
    document.addEventListener('pointerdown', onDown, true);
    el.addEventListener('keydown', onKey);
    globalThis.addEventListener?.('resize', onResize);
    globalThis.addEventListener?.('scroll', onScroll, true);
    const restore = opts.restoreFocus ?? (document.activeElement as HTMLElement | null);
    this.cleanup = [
      () => document.removeEventListener('pointerdown', onDown, true),
      () => el.removeEventListener('keydown', onKey),
      () => globalThis.removeEventListener?.('resize', onResize),
      () => globalThis.removeEventListener?.('scroll', onScroll, true),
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
      const first = el.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled]), input, select, button, [tabindex="0"]');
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

const HOVER_OPEN_MS = 120;
const HOVER_CLOSE_MS = 280;

/**
 * Accessible menu (role=menu) with flyout submenus.
 *  - Columns: [check/icon] [label] [shortcut] [submenu arrow], aligned on every row.
 *  - Submenus open beside their parent item, stay open while the pointer travels into them,
 *    and flip/clamp to stay inside the viewport.
 *  - Keyboard: ↑/↓/Home/End move, →/Enter/Space open a submenu, ←/Escape close it.
 */
export function buildMenu(items: MenuItemDef[], onAction: () => void, label = 'Menu'): HTMLElement {
  return new MenuView(items, onAction, null, label).el;
}

class MenuView {
  readonly el: HTMLElement;
  private rows: Array<{ btn: HTMLButtonElement; def: MenuItemDef }> = [];
  private openChild: { view: MenuView; row: HTMLButtonElement } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    items: MenuItemDef[],
    private onAction: () => void,
    private parent: MenuView | null,
    label: string,
  ) {
    const hasChecks = items.some((i) => i.checked != null || i.icon);
    this.el = h('div', { class: `agr-menu ${parent ? 'agr-menu-flyout' : ''} ${hasChecks ? 'agr-menu-has-lead' : ''}`, role: 'menu', 'aria-label': label, 'aria-orientation': 'vertical' });
    for (const item of items) {
      if (item.separator) {
        this.el.append(h('div', { class: 'agr-menu-sep', role: 'separator' }));
        continue;
      }
      const lead = item.checked != null
        ? (item.checked ? icon('check', 13) : null)
        : item.icon instanceof HTMLElement ? item.icon : item.icon ? icon(item.icon, 14) : null;
      const btn = h(
        'button',
        {
          type: 'button',
          class: `agr-menu-item ${(item.cssClasses ?? []).join(' ')}`,
          role: item.checked != null ? 'menuitemcheckbox' : 'menuitem',
          'aria-checked': item.checked != null ? String(item.checked) : undefined,
          'aria-disabled': item.disabled ? 'true' : undefined,
          disabled: item.disabled,
          title: item.tooltip,
          tabindex: '-1',
        },
        [
          h('span', { class: 'agr-menu-lead', 'aria-hidden': 'true' }, [lead]),
          h('span', { class: 'agr-menu-label', text: item.name }),
          h('span', { class: 'agr-menu-shortcut', text: item.shortcut ?? '' }),
          h('span', { class: 'agr-menu-arrow', 'aria-hidden': 'true' }, [item.subMenu ? icon('chevronRight', 12) : null]),
        ],
      );
      this.rows.push({ btn, def: item });
      this.el.append(btn);
      if (item.subMenu) {
        btn.setAttribute('aria-haspopup', 'menu');
        btn.setAttribute('aria-expanded', 'false');
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openSub(btn, item, true);
        });
        btn.addEventListener('pointerenter', () => this.schedule(() => this.openSub(btn, item, false), HOVER_OPEN_MS));
      } else {
        btn.addEventListener('click', () => {
          if (item.disabled) return;
          // suppressCloseOnSelect: the menu stays open (e.g. toggles)
          if (!item.suppressCloseOnSelect) this.root().onAction();
          item.action?.();
          if (item.suppressCloseOnSelect && item.checked != null) {
            item.checked = !item.checked;
            btn.setAttribute('aria-checked', String(item.checked));
            btn.querySelector('.agr-menu-lead')!.replaceChildren(...(item.checked ? [icon('check', 13)] : []));
          }
        });
        btn.addEventListener('pointerenter', () => {
          if (this.openChild) this.schedule(() => this.closeSub(false), HOVER_CLOSE_MS);
          btn.focus({ preventScroll: true });
        });
      }
    }
    this.el.addEventListener('pointerenter', () => {
      // returning to the parent row keeps its submenu open
      this.parent?.cancel();
    });
    this.el.addEventListener('keydown', (e) => this.onKey(e));
    const first = this.rows.find((r) => !r.def.disabled);
    if (first) first.btn.tabIndex = 0;
  }

  private root(): MenuView {
    return this.parent ? this.parent.root() : this;
  }

  private schedule(fn: () => void, ms: number): void {
    this.cancel();
    this.timer = setTimeout(fn, ms);
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private enabledRows(): HTMLButtonElement[] {
    return this.rows.filter((r) => !r.def.disabled).map((r) => r.btn);
  }

  focusFirst(): void {
    this.enabledRows()[0]?.focus({ preventScroll: true });
  }

  private openSub(row: HTMLButtonElement, def: MenuItemDef, focus: boolean): void {
    this.cancel();
    if (this.openChild?.row === row) {
      if (focus) this.openChild.view.focusFirst();
      return;
    }
    this.closeSub(false);
    const view = new MenuView(def.subMenu ?? [], this.onAction, this, def.name);
    // mount inside the same popup so outside-click and theming work
    const host = this.root().el.parentElement ?? this.root().el;
    host.append(view.el);
    view.el.style.position = 'fixed';
    const r = row.getBoundingClientRect();
    const w = view.el.offsetWidth || 220;
    const hgt = view.el.offsetHeight || 200;
    const vw = globalThis.innerWidth || 1024;
    let x = r.right + 2;
    if (x + w > vw - 8) x = r.left - w - 2; // flip to the left
    const p = clampToViewport(x, r.top - 4, w, hgt);
    view.el.style.left = `${Math.round(p.x)}px`;
    view.el.style.top = `${Math.round(p.y)}px`;
    row.setAttribute('aria-expanded', 'true');
    row.classList.add('agr-menu-item-open');
    this.openChild = { view, row };
    if (focus) view.focusFirst();
  }

  closeSub(focusRow: boolean): void {
    const c = this.openChild;
    if (!c) return;
    c.view.closeSub(false);
    c.view.cancel();
    c.view.el.remove();
    c.row.setAttribute('aria-expanded', 'false');
    c.row.classList.remove('agr-menu-item-open');
    this.openChild = null;
    if (focusRow) c.row.focus({ preventScroll: true });
  }

  private onKey(e: KeyboardEvent): void {
    if (e.target instanceof HTMLElement && !this.el.contains(e.target)) return;
    const rows = this.enabledRows();
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    const def = this.rows.find((r) => r.btn === document.activeElement)?.def;
    switch (e.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        e.preventDefault();
        e.stopPropagation();
        const next = rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length];
        next?.focus();
        break;
      }
      case 'Home':
        e.preventDefault();
        e.stopPropagation();
        rows[0]?.focus();
        break;
      case 'End':
        e.preventDefault();
        e.stopPropagation();
        rows[rows.length - 1]?.focus();
        break;
      case 'ArrowRight':
        if (def?.subMenu) {
          e.preventDefault();
          e.stopPropagation();
          this.openSub(document.activeElement as HTMLButtonElement, def, true);
        }
        break;
      case 'Enter':
      case ' ':
        if (def?.subMenu) {
          e.preventDefault();
          e.stopPropagation();
          this.openSub(document.activeElement as HTMLButtonElement, def, true);
        }
        break;
      case 'ArrowLeft':
        if (this.parent) {
          e.preventDefault();
          e.stopPropagation();
          this.parent.closeSub(true);
        }
        break;
      case 'Escape':
        if (this.parent) {
          // close only this level; the popup handles Escape at the root
          e.preventDefault();
          e.stopPropagation();
          this.parent.closeSub(true);
        }
        break;
      case 'Tab':
        e.preventDefault();
        break;
    }
  }
}
