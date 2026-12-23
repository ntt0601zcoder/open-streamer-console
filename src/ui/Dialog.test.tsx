import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from './Dialog';

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Dialog
        open={open}
        title="Delete cam1"
        onClose={() => {
          onClose?.();
          setOpen(false);
        }}
      >
        <p>Body text</p>
        <button type="button">Inside</button>
      </Dialog>
    </>
  );
}

/** A dialog whose opener goes away while it is open. */
function Gone() {
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState(true);
  return (
    <main id="content" tabIndex={-1}>
      {opener && (
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
      )}
      <Dialog open={open} title="Settings" onClose={() => setOpen(false)}>
        <button type="button" onClick={() => setOpener(false)}>
          Remove the opener
        </button>
      </Dialog>
    </main>
  );
}

/** A dialog with an actions row. */
function WithFooter() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Dialog open={open} title="Ask" onClose={() => setOpen(false)} footer={<button type="button">Go</button>}>
        <p>Sure?</p>
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('Esc closes, focus returns', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Open' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Delete cam1' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('opening focuses the first control of the body, not Close in the header', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('button', { name: 'Inside' })).toHaveFocus();
  });

  it('the Close button closes and returns focus', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open' });
    await user.click(opener);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Body text')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('the <dialog> carries no modal class; its content is in .modal-content', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete cam1' });
    expect(dialog.tagName).toBe('DIALOG');
    expect(dialog).toHaveClass('os-dialog');
    expect(dialog.className).not.toMatch(/\bmodal/);
    const content = dialog.querySelector(':scope > .modal-content');
    expect(content).not.toBeNull();
    const title = screen.getByRole('heading', { level: 2, name: 'Delete cam1' });
    expect(title).toHaveClass('modal-title');
    expect(title.closest('.modal-header')?.parentElement).toBe(content);
    const close = screen.getByRole('button', { name: 'Close' });
    expect(close).toHaveClass('btn-close');
    expect(close.closest('.modal-header')).not.toBeNull();
    expect(screen.getByText('Body text').closest('.modal-body')?.parentElement).toBe(content);
  });

  it('the footer goes in .modal-footer', async () => {
    const user = userEvent.setup();
    render(<WithFooter />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('button', { name: 'Go' }).closest('.modal-content > .modal-footer')).not.toBeNull();
  });

  it('size xl widens the dialog (os-dialog--xl), still with no modal class', () => {
    render(
      <Dialog open title="Review" size="xl" onClose={() => {}}>
        <p>Wide</p>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Review' });
    expect(dialog).toHaveClass('os-dialog', 'os-dialog--xl');
    expect(dialog.className).not.toMatch(/\bmodal/);
  });

  it('renders no content while closed', () => {
    render(<Harness />);
    expect(screen.queryByText('Body text')).toBeNull();
  });

  it('uses showModal and the cancel event where the browser has them', async () => {
    const user = userEvent.setup();
    const show = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
    Object.assign(HTMLDialogElement.prototype, { showModal: show, close });
    try {
      const onClose = vi.fn();
      render(<Harness onClose={onClose} />);
      await user.click(screen.getByRole('button', { name: 'Open' }));
      expect(show).toHaveBeenCalledTimes(1);
      const dialog = screen.getByRole('dialog');
      // The native Esc path: the browser fires cancel; keydown is left to it.
      await user.keyboard('{Escape}');
      expect(onClose).not.toHaveBeenCalled();
      const cancel = new Event('cancel', { cancelable: true });
      act(() => {
        dialog.dispatchEvent(cancel);
      });
      expect(cancel.defaultPrevented).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    }
  });

  it('stays open in StrictMode, whose remount closes and reopens it (a stale close event is ignored)', async () => {
    const user = userEvent.setup();
    Object.assign(HTMLDialogElement.prototype, {
      showModal(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
      close(this: HTMLDialogElement) {
        this.removeAttribute('open');
        // Browsers fire close in a task, after the remount reopened it.
        setTimeout(() => this.dispatchEvent(new Event('close')), 0);
      },
    });
    try {
      const onClose = vi.fn();
      render(
        <StrictMode>
          <Harness onClose={onClose} />
        </StrictMode>,
      );
      await user.click(screen.getByRole('button', { name: 'Open' }));
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
      expect(onClose).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog')).toHaveAttribute('open');
      // A close the browser makes on its own is followed.
      const d = screen.getByRole('dialog');
      act(() => {
        d.removeAttribute('open');
        d.dispatchEvent(new Event('close'));
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    }
  });

  it('a dialog that another replaces does not close the one that took its place', async () => {
    // A browser may fire close before React runs the passive cleanups; here it fires at once.
    Object.assign(HTMLDialogElement.prototype, {
      showModal(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
      close(this: HTMLDialogElement) {
        this.removeAttribute('open');
        this.dispatchEvent(new Event('close'));
      },
    });
    try {
      const onClose = vi.fn();
      const ask = (title: string) => (
        <Dialog key={title} open title={title} onClose={onClose}>
          <button type="button">Inside</button>
        </Dialog>
      );
      const { rerender, unmount } = render(ask('Delete it?'));
      rerender(ask('In use'));
      expect(screen.getByRole('dialog', { name: 'In use' })).toHaveAttribute('open');
      expect(onClose).not.toHaveBeenCalled();
      unmount();
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
    }
  });

  it('when the opener is gone, closing focuses main#content', async () => {
    const user = userEvent.setup();
    render(<Gone />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.click(screen.getByRole('button', { name: 'Remove the opener' }));
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});
