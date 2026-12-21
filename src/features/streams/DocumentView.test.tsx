import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RAW, RESOLVED } from '../../test/streamServer';
import { DocumentView, unitSources } from './DocumentView';

const row = (unit: string) => document.querySelector(`tr[data-unit="${unit}"]`) as HTMLElement;

describe('DocumentView', () => {
  it('units absent in raw and present in resolved marked inherited from t; written units marked own; secrets xxxxx in both', () => {
    const raw = { ...RAW, outputs: { srt: true, srt_passphrase: 'xxxxx' } };
    render(<DocumentView raw={raw} resolved={{ ...RESOLVED, outputs: raw.outputs }} />);
    expect(within(row('dvr')).getByText('inherited from cams')).toBeInTheDocument();
    expect(within(row('thumbnail')).getByText('inherited from cams')).toBeInTheDocument();
    expect(within(row('inputs')).getByText('own')).toBeInTheDocument();
    expect(within(row('outputs')).getByText('own')).toBeInTheDocument();
    expect(within(row('layout')).getByText('not set')).toBeInTheDocument();
    // Off values as help.
    expect(within(row('dvr')).getByText('dvr: {}')).toBeInTheDocument();
    expect(within(row('inputs')).getByText('It has no off value.')).toBeInTheDocument();
    const docs = document.querySelectorAll('pre.doc');
    expect(docs).toHaveLength(2);
    for (const d of docs) expect(d.textContent).toContain('"srt_passphrase": "xxxxx"');
    expect(screen.getByRole('heading', { name: 'As written' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'As it runs' })).toBeInTheDocument();
  });

  it('playback_policy absent in raw and present in resolved is marked inherited from t', () => {
    const r = render(<DocumentView raw={RAW} resolved={{ ...RESOLVED, playback_policy: 'geo' }} />);
    expect(within(row('playback_policy')).getByText('inherited from cams')).toBeInTheDocument();
    expect(within(row('playback_policy')).getByText('playback_policy: ""')).toBeInTheDocument();
    // Turned off is the stream's own.
    r.rerender(<DocumentView raw={{ ...RAW, playback_policy: '' }} resolved={{ ...RESOLVED, playback_policy: '' }} />);
    expect(within(row('playback_policy')).getByText('own')).toBeInTheDocument();
  });

  it('an older server: the units it does not know are not listed', () => {
    render(<DocumentView raw={RAW} resolved={RESOLVED} v201={false} />);
    expect(row('playback_policy')).toBeNull();
    expect(row('transcode.video')).toBeNull();
    expect(row('outputs')).not.toBeNull();
  });

  it('without a template nothing is inherited', () => {
    const own = { name: 'a', outputs: { hls: true } };
    expect(unitSources(own, own)).toMatchObject({ outputs: 'own', dvr: 'unset' });
    render(<DocumentView raw={own} resolved={own} />);
    expect(screen.queryByText(/inherited from/)).toBeNull();
    expect(screen.getByText('The same document: it names no template.')).toBeInTheDocument();
  });

  it('a runtime stream: every unit it runs comes from its template', () => {
    render(<DocumentView raw={{ name: 'cams-c1', template: 'cams' }} resolved={RESOLVED} runtime />);
    expect(screen.getByText(/A runtime stream has no record of its own/)).toBeInTheDocument();
    expect(within(row('inputs')).getByText('inherited from cams')).toBeInTheDocument();
  });
});
