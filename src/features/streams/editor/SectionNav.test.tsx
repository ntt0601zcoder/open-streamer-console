import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { testModel } from '../../../test/editor';
import { SECTIONS } from '../config/sections';
import { SectionNav } from './SectionNav';

const nav = () => screen.getByRole('navigation', { name: 'Sections' });

describe('SectionNav', () => {
  it('one item per section plus Advanced (JSON), in order', () => {
    render(<SectionNav model={testModel()} current={null} onJump={() => {}} />);
    const names = within(nav())
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(names).toEqual([...SECTIONS.map((s) => s.title), 'Advanced (JSON)']);
    expect(names.slice(names.indexOf('Play protection')).slice(0, 3)).toEqual([
      'Play protection',
      'Playback policy',
      'Push destinations',
    ]);
  });

  it('an edited section says "edited"; a section with errors says "1 error"', () => {
    render(
      <SectionNav
        model={testModel({ edited: new Set(['outputs']), errors: { audio_language: 'x' } })}
        current="outputs"
        onJump={() => {}}
      />,
    );
    expect(within(nav()).getByRole('button', { name: /^Outputs/ })).toHaveTextContent('Outputsedited');
    expect(within(nav()).getByRole('button', { name: /^Outputs/ })).toHaveAttribute('aria-current', 'true');
    expect(within(nav()).getByRole('button', { name: /^Tracks and language/ })).toHaveTextContent('1 error');
  });

  it('a click calls onJump with the section', async () => {
    const onJump = vi.fn();
    render(<SectionNav model={testModel()} current={null} onJump={onJump} />);
    await userEvent.setup().click(within(nav()).getByRole('button', { name: 'Inputs' }));
    expect(onJump).toHaveBeenCalledWith('inputs');
  });

  it('in JSON the section items are disabled, and Advanced (JSON) says "1 error" with a JSON error', () => {
    render(
      <SectionNav
        model={testModel({ surface: 'json', errors: { 'inputs.0.timeout_sec': 'Expected a whole number.' } })}
        current={null}
        onJump={() => {}}
      />,
    );
    expect(within(nav()).getByRole('button', { name: 'Inputs' })).toBeDisabled();
    const adv = within(nav()).getByRole('button', { name: /^Advanced \(JSON\)/ });
    expect(adv).toBeEnabled();
    expect(adv).toHaveTextContent('1 error');
    expect(adv).toHaveAttribute('aria-current', 'true');
  });
});
