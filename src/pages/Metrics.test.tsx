import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { type ServerChoice, signOut } from '../api/session';
import { json, mockFetch } from '../test/http';
import { EXPOSITION } from '../test/metrics';
import { renderUi, signInAs } from '../test/render';
import { V201_EXPOSITION } from '../test/v201';
import { Metrics, scrapeSnippet, scrapeUrl } from './Metrics';

afterEach(() => signOut('user'));

function text(body: string) {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' } });
}

describe('Metrics', () => {
  it("the scrape URL is the server's /metrics", async () => {
    await signInAs('viewer');
    const { calls } = mockFetch(() => text(EXPOSITION));
    renderUi(<Metrics />);
    const url = 'http://10.0.0.5:8081/metrics';
    expect(screen.getByText(url, { selector: 'code' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'openstreamer_streams', level: 3 })).toBeInTheDocument();
    // The exposition is read from the same URL, signed in like the API.
    expect(calls.map((c) => c.url)).toEqual([url]);
    expect(new Headers(calls[0]?.init.headers).get('Authorization')).toMatch(/^Basic /);
    expect(scrapeUrl('https://edge.example.net:8443/os/')).toBe('https://edge.example.net:8443/os/metrics');
  });

  it('the scrape URL card has a Copy button', async () => {
    await signInAs('viewer');
    mockFetch(() => text(EXPOSITION));
    renderUi(<Metrics />);
    const card = screen.getByRole('region', { name: 'Scrape with Prometheus' });
    expect(card).toHaveClass('card');
    expect(within(card).getByText('http://10.0.0.5:8081/metrics', { selector: 'code' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Copy the scrape URL' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Copy the job' })).toBeInTheDocument();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Metrics' });
    expect(h1.closest('.page-header')?.querySelector('.page-pretitle')).toHaveTextContent('Live');
  });

  it('each family is a card with a compact table, and not a landmark', async () => {
    await signInAs('viewer');
    mockFetch(() => text(EXPOSITION));
    renderUi(<Metrics />);
    const name = await screen.findByRole('heading', { name: 'openstreamer_stream_restarts_total', level: 3 });
    const fam = name.closest('.mx-family') as HTMLElement;
    expect(fam).toHaveClass('card');
    expect(fam.tagName).not.toBe('SECTION');
    expect(within(fam).getByRole('table', { name: 'Samples of openstreamer_stream_restarts_total' })).toHaveClass(
      'table-sm',
      'card-table',
    );
  });

  it('a family of one unlabelled value shows it in its header, with no table', async () => {
    await signInAs('viewer');
    mockFetch(() => text(EXPOSITION));
    renderUi(<Metrics />);
    const name = await screen.findByRole('heading', { name: 'process_cpu_seconds_total', level: 3 });
    const fam = name.closest('.mx-family') as HTMLElement;
    expect(within(fam).queryByRole('table')).toBeNull();
    expect(within(fam).getByText('12.5')).toHaveClass('mx-single');
    expect(within(fam).getByText('counter')).toBeInTheDocument();
    // A narrow card breaks the name only after an underscore: a <wbr> after each, the text unchanged.
    expect(name.querySelectorAll('wbr')).toHaveLength(3);
    expect(name.innerHTML).toBe('process_<wbr>cpu_<wbr>seconds_<wbr>total');
  });

  it('single-value families sit in a grid of cards; families with a table run full width', async () => {
    await signInAs('viewer');
    mockFetch(() => text(EXPOSITION));
    renderUi(<Metrics />);
    const single = (await screen.findByRole('heading', { name: 'process_cpu_seconds_total', level: 3 })).closest(
      '.mx-family',
    ) as HTMLElement;
    const table = screen
      .getByRole('heading', { name: 'openstreamer_stream_restarts_total', level: 3 })
      .closest('.mx-family') as HTMLElement;
    const singleCol = single.parentElement as HTMLElement;
    const tableCol = table.parentElement as HTMLElement;
    // Three to a row from xl; four only from 1920 px (metrics.css): at xxl a quarter is too narrow
    // for a long name beside its value.
    expect(singleCol).toHaveClass('col-md-6', 'col-xl-4', 'mx-col-single');
    expect(singleCol).not.toHaveClass('col-xxl-3');
    // A wide screen (xxl) sets the families with series two to a row.
    expect(tableCol).toHaveClass('col-12', 'col-xxl-6');
    expect(tableCol).not.toHaveClass('col-md-6');
    // One grid holds them all, in the families' order.
    expect(singleCol.parentElement).toHaveClass('row', 'row-cards');
    expect(tableCol.parentElement).toBe(singleCol.parentElement);
  });

  it('the snippet\'s basic_auth has "<user>" and "<password>" placeholders', async () => {
    await signInAs('editor');
    mockFetch(() => text(EXPOSITION));
    renderUi(<Metrics />);
    const job = screen.getByText(/scrape_configs:/, { selector: 'pre' });
    expect(job.textContent).toBe(
      [
        'scrape_configs:',
        '  - job_name: open-streamer',
        '    scheme: http',
        '    metrics_path: /metrics',
        '    static_configs:',
        '      - targets: ["10.0.0.5:8081"]',
        '    basic_auth:',
        '      username: "<user>"',
        '      password: "<password>"',
      ].join('\n'),
    );
    // Never the signed-in user, never a password.
    expect(job).not.toHaveTextContent('alice');
    expect(job).not.toHaveTextContent('correct horse');
    expect(document.body).not.toHaveTextContent('correct horse');
    const https: ServerChoice = {
      name: null,
      url: 'https://edge.example.net:8443/os',
      sameOrigin: false,
      kind: 'typed',
    };
    expect(scrapeSnippet(https.url)).toContain('    scheme: https\n    metrics_path: /os/metrics');
    expect(scrapeSnippet(https.url)).toContain('targets: ["edge.example.net:8443"]');
  });

  it('families with labels and values; filter by prefix; refresh', async () => {
    await signInAs('viewer');
    const { calls } = mockFetch(() => text(EXPOSITION));
    const user = userEvent.setup();
    renderUi(<Metrics />);
    const fam = (await screen.findByRole('heading', { name: 'openstreamer_stream_restarts_total' })).closest(
      '.mx-family',
    ) as HTMLElement;
    expect(within(fam).getByText('counter')).toBeInTheDocument();
    expect(within(fam).getByText('stream="cam1", reason="failure"')).toBeInTheDocument();
    expect(within(fam).getByText('1,000,000')).toBeInTheDocument();
    expect(screen.getByText('4 metrics')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Name starts with' }), 'process_');
    await waitFor(() => expect(screen.getByText('1 of 4 metrics')).toBeInTheDocument());
    expect(screen.queryByRole('heading', { name: 'openstreamer_streams' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Name starts with' }), 'x');
    expect(await screen.findByText('No metric name starts with process_x.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(calls).toHaveLength(2));
  });

  it('a refused read shows the error with Retry', async () => {
    await signInAs('viewer');
    mockFetch(() => json(503, { error: { code: 'unavailable', message: 'the server is stopping' } }));
    renderUi(<Metrics />);
    expect(await screen.findByRole('alert')).toHaveTextContent('the server is stopping');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('the family groups set the filter', async () => {
    await signInAs('viewer');
    mockFetch(() => text(V201_EXPOSITION));
    const user = userEvent.setup();
    renderUi(<Metrics />);
    const group = await screen.findByRole('group', { name: 'Show' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Inputs', 'Tracks', 'Transcoders', 'Sessions', 'Play refusals', 'Policies']);
    const inputs = within(group).getByRole('button', { name: 'Inputs' });
    expect(inputs).toHaveAttribute('aria-pressed', 'false');
    await user.click(inputs);
    const filter = screen.getByRole('textbox', { name: 'Name starts with' });
    expect(filter).toHaveValue('openstreamer_stream_input_');
    expect(inputs).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() =>
      expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
        'openstreamer_stream_input_bytes_total',
        'openstreamer_stream_input_frames_total',
        'openstreamer_stream_input_packets_lost_total',
        'openstreamer_stream_input_packets_received_total',
      ]),
    );
    // Pressing it again clears the filter.
    await user.click(inputs);
    expect(filter).toHaveValue('');
    expect(inputs).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(screen.getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(4));
  });

  it('a group button is pressed only while the filter is its prefix', async () => {
    await signInAs('viewer');
    mockFetch(() => text(V201_EXPOSITION));
    const user = userEvent.setup();
    renderUi(<Metrics />);
    const group = await screen.findByRole('group', { name: 'Show' });
    await user.click(within(group).getByRole('button', { name: 'Tracks' }));
    await user.click(within(group).getByRole('button', { name: 'Policies' }));
    expect(screen.getByRole('textbox', { name: 'Name starts with' })).toHaveValue('openstreamer_policy_');
    expect(within(group).getByRole('button', { name: 'Tracks' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(group).getByRole('button', { name: 'Policies' })).toHaveAttribute('aria-pressed', 'true');
    await user.type(screen.getByRole('textbox', { name: 'Name starts with' }), 'r');
    expect(within(group).getByRole('button', { name: 'Policies' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('an exposition with none of the groups has no group bar', async () => {
    await signInAs('viewer');
    mockFetch(() => text(EXPOSITION));
    renderUi(<Metrics />);
    await screen.findByRole('heading', { name: 'openstreamer_streams', level: 3 });
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
  });
});
