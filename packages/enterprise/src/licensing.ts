/*
 * Aurum Grid Enterprise: licence check. Licensed under the Aurum Grid Enterprise licence.
 *
 * Community grids never show a notice. Once Enterprise is registered, grids run as a 30-day trial;
 * after that (or with an invalid key) a small notice is drawn over each grid until a key is set.
 */
import { h, type GridModule } from '@aurum-grid/core';
import { LicenseManager, needsWatermark, type LicenseStatus } from '@aurum-grid/license';

function notice(status: LicenseStatus): Array<Node | string> | null {
  if (!needsWatermark(status)) return null;
  const parts: Array<Node | string> = [
    h('strong', { text: 'Aurum Grid Enterprise' }),
    h('span', { text: status.state === 'trial-expired' ? ' · 30-day evaluation ended — licence required' : ' · Licence invalid or expired' }),
  ];
  const buy = LicenseManager.getPurchaseUrl?.();
  if (buy) parts.push(h('a', { class: 'agr-watermark-link', href: buy, target: '_blank', rel: 'noopener noreferrer', text: 'Buy a licence' }));
  return parts;
}

export const LicenseModule: GridModule = {
  name: 'License',
  provides: { setLicenseKey: (key: string | null | undefined) => void LicenseManager.setLicenseKey(key) },
  install(grid) {
    grid.setWatermark(notice(LicenseManager.getStatus()));
    const off = LicenseManager.subscribe((s) => grid.setWatermark(notice(s)));
    void LicenseManager.ready().then((s) => grid.setWatermark(notice(s)));
    return off;
  },
};

export { LicenseManager, TRIAL_DAYS, needsWatermark } from '@aurum-grid/license';
export type { LicenseStatus } from '@aurum-grid/license';
