import type { MaskMode } from './types.js';

const BULLET = '•';

/** Returns the masked text for a value. Never returns any part of the value for 'full'. */
export function applyMask(mode: MaskMode, value: unknown, formatted: string): string {
  if (value == null || value === '') return '';
  if (typeof mode === 'function') {
    try {
      return String(mode(value) ?? '');
    } catch {
      return BULLET.repeat(6);
    }
  }
  const s = formatted || String(value);
  switch (mode) {
    case 'last4': {
      const compact = s.replace(/\s+/g, '');
      return compact.length <= 4 ? BULLET.repeat(4) : `${BULLET.repeat(4)} ${compact.slice(-4)}`;
    }
    case 'email': {
      const at = s.indexOf('@');
      if (at < 1) return BULLET.repeat(6);
      const domain = s.slice(at + 1);
      const dot = domain.lastIndexOf('.');
      return `${s[0]}${BULLET.repeat(3)}@${BULLET.repeat(3)}${dot > 0 ? domain.slice(dot) : ''}`;
    }
    case 'pan': {
      // PCI DSS 3.4.1: at most the BIN (first 6) and the last 4 digits may be displayed.
      const digits = s.replace(/\D/g, '');
      if (digits.length < 13) return BULLET.repeat(6);
      const masked = digits.slice(0, 6) + BULLET.repeat(digits.length - 10) + digits.slice(-4);
      return masked.replace(/(.{4})(?=.)/g, '$1 ');
    }
    case 'initials':
      return s.split(/\s+/).filter(Boolean).map((w) => `${w[0].toUpperCase()}.`).join(' ');
    case 'full':
    default:
      return BULLET.repeat(6);
  }
}
