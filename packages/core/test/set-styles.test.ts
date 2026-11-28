import { describe, it, expect, vi } from 'vitest';
import { h, setStyles } from '../src/index';

describe('setStyles (CSP-safe styles: Safari blocks style.cssText under a strict CSP)', () => {
  it('sets each declaration with style.setProperty, never cssText', () => {
    const el = document.createElement('div');
    const setProperty = vi.spyOn(el.style, 'setProperty');
    setStyles(el, 'position:fixed; top: 0;  width:1px;opacity:0;');
    expect(setProperty).toHaveBeenCalledTimes(4);
    expect(el.style.position).toBe('fixed');
    expect(el.style.top).toBe('0px');
    expect(el.style.width).toBe('1px');
    expect(el.style.opacity).toBe('0');
  });

  it('keeps semicolons inside url(), quotes and calc()', () => {
    const el = document.createElement('div');
    setStyles(el, `background-image:url("data:image/png;base64,AAA=");font-family:"A;B", serif;width:calc(100% - 2px)`);
    expect(el.style.backgroundImage).toContain('base64,AAA=');
    expect(el.style.fontFamily).toContain('A;B');
    expect(el.style.width).toBe('calc(100% - 2px)');
  });

  it('supports custom properties and !important, and ignores junk', () => {
    const el = document.createElement('div');
    setStyles(el, '--agr-accent: #123456; color: red !important; nonsense; :novalue; empty:;');
    expect(el.style.getPropertyValue('--agr-accent').trim()).toBe('#123456');
    expect(el.style.getPropertyPriority('color')).toBe('important');
    expect(el.style.color).toBe('red');
  });

  it('h() uses it for the style attribute', () => {
    const el = h('span', { style: 'display:inline-block;width:12px' });
    expect(el.style.display).toBe('inline-block');
    expect(el.style.width).toBe('12px');
  });
});
