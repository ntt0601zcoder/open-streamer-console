import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Segmented } from './Segmented';

type P = 'hls' | 'ts' | 'dash' | 'httpts';

function Harness({ initial = 'hls', disabled, onChange }: { initial?: P; disabled?: P; onChange?(v: P): void }) {
  const [v, setV] = useState<P>(initial);
  return (
    <Segmented<P>
      label="Play"
      value={v}
      onChange={(n) => {
        onChange?.(n);
        setV(n);
      }}
      options={[
        { value: 'hls', label: 'HLS' },
        { value: 'ts', label: 'HLS TS', disabled: disabled === 'ts' },
        { value: 'dash', label: 'DASH', disabled: disabled === 'dash' },
        { value: 'httpts', label: 'HTTP-TS' },
      ]}
    />
  );
}

const radio = (name: string) => screen.getByRole('radio', { name });

describe('Segmented', () => {
  it('a radiogroup named by label; the chosen radio is checked and focusable, the others tabindex -1', () => {
    render(<Harness initial="dash" />);
    const group = screen.getByRole('radiogroup', { name: 'Play' });
    expect(group).toHaveClass('nav', 'nav-segmented');
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(radio('DASH')).toHaveAttribute('aria-checked', 'true');
    expect(radio('DASH')).toHaveAttribute('tabindex', '0');
    expect(radio('DASH')).toHaveClass('nav-link', 'active');
    for (const n of ['HLS', 'HLS TS', 'HTTP-TS']) {
      expect(radio(n)).toHaveAttribute('aria-checked', 'false');
      expect(radio(n)).toHaveAttribute('tabindex', '-1');
      expect(radio(n)).not.toHaveClass('active');
    }
  });

  it('ArrowRight selects and focuses the next, wrapping; ArrowLeft the previous', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial="dash" onChange={onChange} />);
    await user.tab();
    expect(radio('DASH')).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(radio('HTTP-TS')).toHaveFocus();
    expect(radio('HTTP-TS')).toHaveAttribute('aria-checked', 'true');
    expect(onChange).toHaveBeenLastCalledWith('httpts');
    await user.keyboard('{ArrowRight}');
    expect(radio('HLS')).toHaveFocus();
    expect(onChange).toHaveBeenLastCalledWith('hls');
    await user.keyboard('{ArrowLeft}');
    expect(radio('HTTP-TS')).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(radio('DASH')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(radio('HTTP-TS')).toHaveFocus();
    expect(radio('HTTP-TS')).toHaveAttribute('aria-checked', 'true');
  });

  it('Home and End go to the ends', async () => {
    const user = userEvent.setup();
    render(<Harness initial="ts" />);
    await user.tab();
    await user.keyboard('{End}');
    expect(radio('HTTP-TS')).toHaveFocus();
    expect(radio('HTTP-TS')).toHaveAttribute('aria-checked', 'true');
    await user.keyboard('{Home}');
    expect(radio('HLS')).toHaveFocus();
    expect(radio('HLS')).toHaveAttribute('aria-checked', 'true');
  });

  it('a disabled option is skipped', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial="hls" disabled="ts" onChange={onChange} />);
    expect(radio('HLS TS')).toBeDisabled();
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(radio('DASH')).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(radio('HLS')).toHaveFocus();
    expect(onChange).not.toHaveBeenCalledWith('ts');
  });

  it('a click calls onChange with the value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.click(radio('HTTP-TS'));
    expect(onChange).toHaveBeenCalledWith('httpts');
    expect(radio('HTTP-TS')).toHaveAttribute('aria-checked', 'true');
  });

  it('an error describes the radiogroup', () => {
    render(
      <Segmented
        label="Tracks"
        options={[
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ]}
        value="a"
        onChange={() => {}}
        error="The layout has no audio."
      />,
    );
    const g = screen.getByRole('radiogroup', { name: 'Tracks' });
    expect(g).toHaveAccessibleDescription('The layout has no audio.');
    expect(g).toHaveAttribute('aria-invalid', 'true');
  });
});
