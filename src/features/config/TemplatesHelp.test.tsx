import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { X13_UNITS } from '../../lib/x13';
import { TemplatesHelp } from './TemplatesHelp';

describe('TemplatesHelp', () => {
  it('each unit with its off value; the outputs-is-one-unit warning', () => {
    render(<TemplatesHelp templates={[]} onJump={() => {}} />);
    const table = screen.getByRole('table', { name: /Units a stream inherits/ });
    const rows = within(table).getAllByRole('row').slice(1);
    // Every unit of X13_UNITS, in its order, each with its off value (P-14: read, not written again).
    expect(rows).toHaveLength(X13_UNITS.length);
    X13_UNITS.forEach((u, i) => {
      const row = rows[i] as HTMLElement;
      expect(within(row).getByRole('rowheader')).toHaveTextContent(u.unit);
      const cell = within(row).getByRole('cell');
      if (u.off === '' || u.off === 'none') expect(cell).toHaveTextContent('No off value');
      else expect(cell).toHaveTextContent(u.off);
      if (u.note !== undefined) expect(cell).toHaveTextContent(u.note);
    });
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toContain('outputs');
    // inputs has no off value, and says so in words rather than as a literal.
    const inputs = rows.find((r) => within(r).getByRole('rowheader').textContent === 'inputs') as HTMLElement;
    expect(within(inputs).getByRole('cell')).toHaveTextContent('No off value');
    expect(within(inputs).queryByText('none', { selector: 'code' })).toBeNull();
    const warn = screen.getByRole('note');
    expect(warn).toHaveTextContent('outputs is one unit.');
    expect(warn).toHaveTextContent('play_auth and srt_passphrase');
    expect(screen.getByText(/None\. Add a/)).toBeInTheDocument();
  });

  it("lists the config's templates, each a jump", async () => {
    const onJump = vi.fn();
    render(
      <TemplatesHelp
        templates={[
          { label: 'cams', kind: 'template', from: 40 },
          { label: 'prot', kind: 'template', from: 90 },
        ]}
        onJump={onJump}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'prot' }));
    expect(onJump).toHaveBeenCalledWith(90);
  });
});
