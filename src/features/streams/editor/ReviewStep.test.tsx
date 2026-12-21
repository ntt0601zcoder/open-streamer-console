import { render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Stream } from '../../../api/queries';
import { testModel } from '../../../test/editor';
import { RAW, RESOLVED } from '../../../test/streamServer';
import type { Review } from './model';
import { ReviewStep } from './ReviewStep';
import { changeLines, effectsOf, knownUrls } from './review';

vi.mock('../../../ui/DiffView', () => ({
  DiffView: (p: { a: string; b: string; aLabel: string; bLabel: string }) =>
    createElement(
      'div',
      null,
      createElement('textarea', { 'aria-label': p.aLabel, readOnly: true, value: p.a }),
      createElement('textarea', { 'aria-label': p.bLabel, readOnly: true, value: p.b }),
    ),
}));

function reviewOf(doc: Stream, o: Partial<Review> = {}, before: Stream | null = RAW): Review {
  const base = before ?? {};
  const known = knownUrls(before, RESOLVED);
  return {
    doc,
    at: { base, etag: '"e1"', resolved: RESOLVED },
    before,
    known,
    behind: false,
    lines: changeLines(base, doc, known, before === null ? undefined : RESOLVED),
    effects: effectsOf(before, doc, { isNew: before === null, base, resolved: RESOLVED }),
    warnings: [],
    notes: [],
    inherit: null,
    templateLines: null,
    ...o,
  };
}

const SECRET = 'S3cretPw9';

describe('ReviewStep', () => {
  it("the diff's sides are labelled Stored and To be saved, and show the changed field", () => {
    render(<ReviewStep model={testModel({ review: reviewOf({ ...RAW, audio_language: 'en' }) })} />);
    expect(screen.getByRole('heading', { name: 'Review the save' })).toBeInTheDocument();
    expect((screen.getByLabelText('Stored') as HTMLTextAreaElement).value).not.toContain('audio_language');
    expect((screen.getByLabelText('To be saved') as HTMLTextAreaElement).value).toContain('"audio_language": "en"');
    expect(screen.getByText('Language tag: Not declared → en')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm save' })).toBeInTheDocument();
    expect(screen.getByText("The server's answer after the save says what it did.")).toHaveClass('text-secondary');
  });

  it('a typed value is in no text node or attribute of the review', () => {
    const doc: Stream = {
      ...RAW,
      inputs: [{ url: `rtsp://user:${SECRET}@cam.example/1` }],
      outputs: { srt: true, srt_passphrase: SECRET, push: [{ url: `rtmp://h/live/${SECRET}` }] },
    };
    const { container } = render(<ReviewStep model={testModel({ review: reviewOf(doc) })} />);
    const all = [container.innerHTML, ...[...container.querySelectorAll('textarea')].map((t) => t.value)].join('\n');
    expect(all).not.toContain(SECRET);
    expect(all).toContain('(replaced)');
  });

  it('a new stream\'s left side is "Nothing yet"', () => {
    const doc: Stream = { name: 'n1', inputs: [{ url: 'srt://a:1' }] };
    render(
      <ReviewStep model={testModel({ mode: 'new', base: {}, resolved: undefined, review: reviewOf(doc, {}, null) })} />,
    );
    expect(screen.getByRole('heading', { name: 'Review the new stream' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nothing yet')).toHaveValue('{}\n');
    expect(screen.getByLabelText('To be created')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create stream' })).toBeInTheDocument();
    expect(screen.getByText('Nothing is sent until you press Create stream.')).toBeInTheDocument();
  });

  it('warnings show under "Check these"', () => {
    render(
      <ReviewStep
        model={testModel({
          review: reviewOf({ ...RAW, audio_language: 'en' }, { warnings: ['Inputs: Input 1 URL: look'] }),
        })}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Check these' })).toBeInTheDocument();
    expect(screen.getByText('Inputs: Input 1 URL: look')).toBeInTheDocument();
  });

  it('notes show under "Check these" too', () => {
    render(
      <ReviewStep
        model={testModel({ review: reviewOf({ ...RAW, audio_language: 'en' }, { notes: ['AV1 is fMP4 only.'] }) })}
      />,
    );
    expect(screen.getByRole('region', { name: 'Check these' })).toHaveTextContent('AV1 is fMP4 only.');
  });

  it('the behind note shows when the stored record changed since the draft began', () => {
    render(<ReviewStep model={testModel({ review: reviewOf({ ...RAW, audio_language: 'en' }, { behind: true }) })} />);
    expect(screen.getByText(/This stream was saved elsewhere after you began/)).toBeInTheDocument();
  });

  it('Saving… while busy', () => {
    render(<ReviewStep model={testModel({ busy: true, review: reviewOf({ ...RAW, audio_language: 'en' }) })} />);
    expect(screen.getByRole('button', { name: 'Saving…' })).toHaveAttribute('aria-busy', 'true');
  });
});
