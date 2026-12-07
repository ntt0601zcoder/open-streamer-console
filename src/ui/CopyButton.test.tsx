import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderUi } from '../test/render';
import { COPY_HINT, CopyButton } from './CopyButton';

const URL_TEXT = 'http://10.0.0.5:8080/cam1/index.m3u8';

function setClipboard(writeText: ((t: string) => Promise<void>) | undefined, secure: boolean) {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: secure });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: writeText === undefined ? undefined : { writeText },
  });
}

afterEach(() => {
  Reflect.deleteProperty(window, 'isSecureContext');
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('CopyButton', () => {
  it('copies with the clipboard in a secure context and says so', async () => {
    const write = vi.fn(async () => {});
    setClipboard(write, true);
    // userEvent.setup() would install its own clipboard, so no setup here.
    renderUi(<CopyButton text={URL_TEXT} label="Copy HLS URL" />);
    screen.getByRole('button', { name: 'Copy HLS URL' }).click();
    await waitFor(() => expect(write).toHaveBeenCalledWith(URL_TEXT));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(document.querySelector('[aria-live="polite"]')).toHaveTextContent('Copied');
  });

  it('without navigator.clipboard (plain HTTP on a LAN) selects the text and hints Ctrl/Cmd+C (P-9)', async () => {
    setClipboard(undefined, false);
    renderUi(<CopyButton text={URL_TEXT} label="Copy HLS URL" />);
    screen.getByRole('button', { name: 'Copy HLS URL' }).click();
    const box = (await screen.findByRole('textbox', { name: 'Copy HLS URL' })) as HTMLInputElement;
    expect(box.value).toBe(URL_TEXT);
    expect(box).toHaveAttribute('readonly');
    expect(box).toHaveFocus();
    expect(box.selectionStart).toBe(0);
    expect(box.selectionEnd).toBe(URL_TEXT.length);
    expect(screen.getByText(COPY_HINT, { selector: '.copy-hint' })).toBeInTheDocument();
    expect(COPY_HINT).toMatch(/Ctrl\+C/);
    expect(COPY_HINT).toMatch(/Cmd\+C/);
  });

  it('a refused clipboard write falls back the same way', async () => {
    setClipboard(
      vi.fn(async () => {
        throw new DOMException('denied', 'NotAllowedError');
      }),
      true,
    );
    renderUi(<CopyButton text={URL_TEXT} label="Copy" />);
    screen.getByRole('button', { name: 'Copy' }).click();
    expect(await screen.findByText(COPY_HINT, { selector: '.copy-hint' })).toBeInTheDocument();
  });

  it('selects a target element instead when given one', async () => {
    setClipboard(undefined, false);
    const user = userEvent.setup();
    renderUi(
      <>
        <code id="u1">{URL_TEXT}</code>
        <CopyButton text={URL_TEXT} label="Copy" selectId="u1" />
      </>,
    );
    // user-event installs a clipboard; take it away again.
    setClipboard(undefined, false);
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(window.getSelection()?.toString()).toBe(URL_TEXT);
    expect(screen.getByText(COPY_HINT, { selector: '.copy-hint' })).toBeInTheDocument();
  });

  it('a name labels the button for assistive tech', async () => {
    const write = vi.fn(async () => {});
    setClipboard(write, true);
    renderUi(<CopyButton text={URL_TEXT} label="Copy" name="Copy the HLS URL" />);
    const button = screen.getByRole('button', { name: 'Copy the HLS URL' });
    expect(button).toHaveTextContent('Copy');
    button.click();
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('a name labels the fallback box too', async () => {
    setClipboard(undefined, false);
    renderUi(<CopyButton text={URL_TEXT} label="Copy" name="Copy the HLS URL" />);
    screen.getByRole('button', { name: 'Copy the HLS URL' }).click();
    expect(await screen.findByRole('textbox', { name: 'Copy the HLS URL' })).toHaveValue(URL_TEXT);
  });
});
