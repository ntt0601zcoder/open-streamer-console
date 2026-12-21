import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ICON_NAMES, Icon } from './icons';

const svgOf = (c: HTMLElement) => c.querySelector('svg') as SVGSVGElement;

describe('icons', () => {
  it('every icon is a 24 px Tabler outline: viewBox 0 0 24 24, aria-hidden, not focusable', () => {
    expect(ICON_NAMES.length).toBeGreaterThan(40);
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      const svg = svgOf(container);
      expect(svg, name).toHaveClass('icon');
      expect(svg, name).toHaveAttribute('viewBox', '0 0 24 24');
      expect(svg, name).toHaveAttribute('aria-hidden', 'true');
      expect(svg, name).toHaveAttribute('focusable', 'false');
      expect(svg.querySelectorAll('path').length, name).toBeGreaterThan(0);
      unmount();
    }
  });

  it('arrow-up and arrow-down are Tabler arrows, for moving an input', () => {
    for (const name of ['arrow-up', 'arrow-down'] as const) {
      const { container, unmount } = render(<Icon name={name} />);
      expect(svgOf(container).querySelectorAll('path'), name).toHaveLength(3);
      unmount();
    }
  });

  it('exchange is Tabler arrows-exchange, for the manual input switch', () => {
    expect(ICON_NAMES).toContain('exchange');
    const { container } = render(<Icon name="exchange" />);
    expect([...svgOf(container).querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual([
      'M7 10h14l-4 -4',
      'M17 14h-14l4 4',
    ]);
  });

  it('video is Tabler movie, for the track chips', () => {
    expect(ICON_NAMES).toContain('video');
    const { container } = render(<Icon name="video" />);
    expect(svgOf(container).querySelectorAll('path')).toHaveLength(8);
  });

  it('size sets --tblr-icon-size and no width, height or stroke-width attribute; without size there is no style', () => {
    const sized = render(<Icon name="copy" size={14} />);
    const s = svgOf(sized.container);
    expect(s.style.getPropertyValue('--tblr-icon-size')).toBe('14px');
    for (const a of ['width', 'height', 'stroke-width']) expect(s).not.toHaveAttribute(a);
    sized.unmount();
    const plain = render(<Icon name="copy" />);
    const p = svgOf(plain.container);
    expect(p).not.toHaveAttribute('style');
    for (const a of ['width', 'height', 'stroke-width']) expect(p).not.toHaveAttribute(a);
  });

  it('every icon keeps fill none, stroke currentColor and round caps and joins', () => {
    for (const name of ICON_NAMES) {
      const { container, unmount } = render(<Icon name={name} />);
      const svg = svgOf(container);
      expect(svg, name).toHaveAttribute('fill', 'none');
      expect(svg, name).toHaveAttribute('stroke', 'currentColor');
      expect(svg, name).toHaveAttribute('stroke-linecap', 'round');
      expect(svg, name).toHaveAttribute('stroke-linejoin', 'round');
      // An outline icon: no path of its own fills or drops the stroke.
      for (const path of svg.querySelectorAll('path')) {
        expect(path, name).not.toHaveAttribute('fill');
        expect(path, name).not.toHaveAttribute('stroke');
      }
      unmount();
    }
  });
});
