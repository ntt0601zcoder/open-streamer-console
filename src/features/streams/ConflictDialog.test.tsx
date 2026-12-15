import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../api/queries';
import { ConflictDialog } from './ConflictDialog';
import { knownUrls } from './editor/review';

vi.mock('../../ui/DiffView', () => ({
  DiffView: (p: { a: string; b: string; aLabel: string; bLabel: string }) =>
    createElement(
      'div',
      null,
      createElement('textarea', { 'aria-label': p.aLabel, readOnly: true, value: p.a }),
      createElement('textarea', { 'aria-label': p.bLabel, readOnly: true, value: p.b }),
    ),
}));

const SECRET = 'Typed9Secret';

describe('ConflictDialog', () => {
  it('both sides pass through reviewDoc: a typed passphrase, header value and rtmp key are in no text node or attribute; a stored URL shows as it is', () => {
    const stored: Stream = { name: 'cam1', inputs: [{ url: 'rtmp://h/live/abxxxxx' }] };
    const mine: Stream = {
      name: 'cam1',
      inputs: [{ url: 'rtmp://h/live/abxxxxx', headers: { 'X-Key': SECRET } }],
      outputs: { srt_passphrase: SECRET, push: [{ url: `rtmp://p/live/${SECRET}` }] },
    };
    render(
      <ConflictDialog
        stored={stored}
        mine={mine}
        known={knownUrls(stored)}
        busy={false}
        error={null}
        onOverwrite={() => {}}
        onDiscard={() => {}}
        onCancel={() => {}}
      />,
    );
    const dlg = screen.getByRole('dialog', { name: 'Changed since you opened it' });
    const text = [dlg.innerHTML, ...[...dlg.querySelectorAll('textarea')].map((t) => t.value)].join('\n');
    expect(text).not.toContain(SECRET);
    expect((screen.getByLabelText('Yours') as HTMLTextAreaElement).value).toContain('rtmp://h/live/abxxxxx"');
    expect((screen.getByLabelText('Stored') as HTMLTextAreaElement).value).toContain('rtmp://h/live/abxxxxx');
  });
});
