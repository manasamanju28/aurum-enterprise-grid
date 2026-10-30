/**
 * Controls banks typically ask for around sensitive data on screen. All opt-in.
 *
 *  - createScreenWatermark: the viewer's name and time drawn faintly over the grid, so photos or
 *    screenshots of confidential data can be traced (a common data-loss-prevention control).
 *  - createPrivacyScreen: hides the grid after a period of inactivity or when the tab is hidden, and
 *    can require re-authentication to continue (supports policies such as PCI DSS 8.2.8, which asks
 *    for re-authentication after 15 minutes of idle time — your app's session handling still owns
 *    the real sign-in).
 */
import type { Grid } from '@aurum-grid/core';

type Root = { eRoot?: HTMLElement; eGui?: HTMLElement };
const rootOf = (grid: Grid<unknown>): HTMLElement => {
  const r = grid as unknown as Root;
  const el = r.eRoot ?? r.eGui?.querySelector<HTMLElement>('.agr-root');
  if (!el) throw new Error('Aurum Grid: grid root not found');
  return el;
};

export interface ScreenWatermarkOptions {
  /** Text to draw, e.g. () => `${user.id} · ${new Date().toISOString().slice(0, 16)}`. */
  text: () => string;
  /** 0–1, default 0.08 — visible on a photo, unobtrusive on screen. */
  opacity?: number;
  /** Re-draw the text (e.g. to keep the time current). Default 60 000 ms; 0 = never. */
  refreshMs?: number;
}

export function createScreenWatermark<T>(grid: Grid<T>, opts: ScreenWatermarkOptions): { refresh(): void; dispose(): void } {
  const root = rootOf(grid as Grid<unknown>);
  const layer = document.createElement('div');
  layer.className = 'agr-screen-watermark';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.opacity = String(opts.opacity ?? 0.08);
  root.append(layer);
  const draw = () => {
    const text = opts.text().slice(0, 120);
    const tiles: HTMLElement[] = [];
    for (let i = 0; i < 48; i++) {
      const t = document.createElement('span');
      t.textContent = text;
      tiles.push(t);
    }
    layer.replaceChildren(...tiles);
  };
  draw();
  const timer = (opts.refreshMs ?? 60_000) > 0 ? setInterval(draw, opts.refreshMs ?? 60_000) : null;
  return {
    refresh: draw,
    dispose() {
      if (timer) clearInterval(timer);
      layer.remove();
    },
  };
}

export interface PrivacyScreenOptions {
  /** Lock after this much inactivity. Default 15 minutes. */
  idleMs?: number;
  /** Also lock when the browser tab is hidden. Default false. */
  lockWhenHidden?: boolean;
  /** Called to continue. Resolve true to unlock — e.g. re-check the user's session. Default: unlock on click. */
  unlock?: () => boolean | Promise<boolean>;
  message?: string;
  onLock?: () => void;
  onUnlock?: () => void;
}

export interface PrivacyScreen {
  lock(): void;
  unlock(): Promise<boolean>;
  isLocked(): boolean;
  dispose(): void;
}

const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

export function createPrivacyScreen<T>(grid: Grid<T>, opts: PrivacyScreenOptions = {}): PrivacyScreen {
  const root = rootOf(grid as Grid<unknown>);
  const idle = opts.idleMs ?? 15 * 60_000;
  let locked = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cover = document.createElement('div');
  cover.className = 'agr-privacy-screen';
  cover.hidden = true;
  cover.setAttribute('role', 'region');
  cover.setAttribute('aria-label', 'Data hidden');
  const msg = document.createElement('p');
  msg.textContent = opts.message ?? 'Data hidden after inactivity.';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'agr-btn';
  btn.textContent = 'Show data';
  cover.append(msg, btn);
  root.append(cover);

  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = idle > 0 ? setTimeout(() => api.lock(), idle) : null;
  };
  const onActivity = () => { if (!locked) arm(); };
  const onVisibility = () => { if (opts.lockWhenHidden && document.visibilityState === 'hidden') api.lock(); };
  for (const ev of ACTIVITY) document.addEventListener(ev, onActivity, { passive: true, capture: true });
  document.addEventListener('visibilitychange', onVisibility);
  btn.addEventListener('click', () => void api.unlock());

  const api: PrivacyScreen = {
    lock() {
      if (locked) return;
      locked = true;
      if (timer) clearTimeout(timer);
      (grid as unknown as { stopEditing?: (c: boolean) => void }).stopEditing?.(true);
      root.classList.add('agr-privacy-locked');
      root.querySelectorAll<HTMLElement>('.agr-main, .agr-status-bar, .agr-paging').forEach((el) => el.setAttribute('inert', ''));
      cover.hidden = false;
      grid.announce('Data hidden after inactivity. Press Show data to continue.');
      opts.onLock?.();
    },
    async unlock() {
      if (!locked) return true;
      const ok = opts.unlock ? await opts.unlock() : true;
      if (!ok) return false;
      locked = false;
      root.classList.remove('agr-privacy-locked');
      root.querySelectorAll<HTMLElement>('[inert]').forEach((el) => el.removeAttribute('inert'));
      cover.hidden = true;
      arm();
      opts.onUnlock?.();
      return true;
    },
    isLocked: () => locked,
    dispose() {
      if (timer) clearTimeout(timer);
      for (const ev of ACTIVITY) document.removeEventListener(ev, onActivity, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      root.classList.remove('agr-privacy-locked');
      root.querySelectorAll<HTMLElement>('[inert]').forEach((el) => el.removeAttribute('inert'));
      cover.remove();
    },
  };
  arm();
  return api;
}
