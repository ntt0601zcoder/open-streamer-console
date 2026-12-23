import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { X13_UNITS } from '../../lib/x13';
import { TemplatesHelp } from './TemplatesHelp';

describe('TemplatesHelp', () => {
  it('each unit with its off value; the outputs-is-one-unit warning', () => {
    render(<TemplatesHelp templates={[]} onJump={() => {}} />);
    const table = screen.getByRole('table', { name: /Units a stream inherits/ });
    expect(table.parentElement).toHaveClass('table-responsive', 'table-wrap');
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

  it("video's off value is listed", () => {
    render(<TemplatesHelp templates={[]} onJump={() => {}} />);
    const row = screen.getByRole('rowheader', { name: 'transcode.video' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('transcode: {video: {}}', { selector: 'code' })).toBeInTheDocument();
    expect(row).toHaveTextContent('Progressive pictures, keys where the source has them.');
  });

  it('the help lists playback_policy with its off value', () => {
    render(<TemplatesHelp templates={[]} onJump={() => {}} />);
    const row = screen.getByRole('rowheader', { name: 'playback_policy' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('playback_policy: ""', { selector: 'code' })).toBeInTheDocument();
    expect(row).toHaveTextContent('No policy: anyone may play, unless play_auth asks for a token.');
  });

  it('an older server: the units it does not know are not listed', () => {
    render(<TemplatesHelp templates={[]} v201={false} onJump={() => {}} />);
    expect(screen.queryByRole('rowheader', { name: 'playback_policy' })).toBeNull();
    expect(screen.queryByRole('rowheader', { name: 'transcode.video' })).toBeNull();
    expect(screen.queryByRole('rowheader', { name: 'live' })).toBeNull();
    expect(screen.queryByText(/no title, description or tags/)).toBeNull();
    expect(screen.getByRole('rowheader', { name: 'outputs' })).toBeInTheDocument();
  });

  it('says that a template gives no title, description or tags', () => {
    render(<TemplatesHelp templates={[]} onJump={() => {}} />);
    expect(screen.getByText(/A template gives no title, description or tags/)).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: 'live' })).toBeInTheDocument();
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

  it('each template says how many streams use it, runtime ones counted apart', () => {
    render(
      <TemplatesHelp
        templates={[
          { label: 'cams', kind: 'template', from: 40 },
          { label: 'prot', kind: 'template', from: 90 },
          { label: 'live', kind: 'template', from: 120 },
          { label: 'new', kind: 'template', from: 150 },
        ]}
        usage={
          new Map([
            ['cams', { streams: 3, runtime: 0 }],
            ['prot', { streams: 1, runtime: 0 }],
            ['live', { streams: 4, runtime: 2 }],
          ])
        }
        onJump={() => {}}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'Templates in this config' })).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual([
      'camsused by 3 streams',
      'protused by 1 stream',
      'liveused by 4 streams, 2 of them runtime',
      'newused by no stream',
    ]);
  });

  it('without the streams list read, no count is shown', () => {
    render(<TemplatesHelp templates={[{ label: 'cams', kind: 'template', from: 40 }]} onJump={() => {}} />);
    expect(screen.queryByText(/used by/)).toBeNull();
  });

  it('a link to a template the text does not have says so', () => {
    render(
      <TemplatesHelp templates={[{ label: 'cams', kind: 'template', from: 40 }]} missing="gone" onJump={() => {}} />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('This config has no template named gone.');
  });

  it('explains prefixes and publish_auth', () => {
    render(<TemplatesHelp templates={[]} onJump={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Auto-publish' })).toBeInTheDocument();
    const text = document.body.textContent ?? '';
    expect(text).toContain('A template with prefixes takes publishes');
    expect(text).toContain('publish_auth: true');
    expect(text).toContain('sessions.token_secret');
  });
});
