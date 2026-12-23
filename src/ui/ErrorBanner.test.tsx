import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { signOut } from '../api/session';
import { renderUi, signInAs } from '../test/render';
import { ErrorBanner, messageOf } from './ErrorBanner';

afterEach(() => signOut('user'));

describe('ErrorBanner', () => {
  it('is an alert with the message and the details, redacted', () => {
    renderUi(
      <ErrorBanner
        error={new ApiError(422, 'invalid', 'The stream is not valid.', ['inputs[0].url: rtmp://h/live?token=abc'])}
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('The stream is not valid.');
    expect(alert).toHaveTextContent('token=xxxxx');
    expect(alert).not.toHaveTextContent('abc');
  });

  it('an alert-danger that keeps the banner hook', () => {
    renderUi(<ErrorBanner error="Can't reach the server." />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveClass('alert', 'alert-danger', 'banner');
    expect(alert).toHaveAttribute('data-tone', 'error');
    expect(alert.querySelector('.alert-icon')).toHaveAttribute('aria-hidden', 'true');
  });

  it('a 403 says what the role cannot do (R-CN7)', async () => {
    await signInAs('viewer');
    renderUi(<ErrorBanner error={new ApiError(403, 'forbidden', 'forbidden')} />);
    expect(screen.getByRole('alert')).toHaveTextContent("Your role (viewer) can't do this.");
  });

  it('Retry calls onRetry', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderUi(<ErrorBanner error="Can't reach the server." onRetry={onRetry} />);
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('messageOf: strings, errors and unknowns', () => {
    expect(messageOf('a http://u:p@h:1/x?token=t b', 'editor')).toBe('a http://xxxxx@h:1/x?token=xxxxx b');
    expect(messageOf(new Error('boom'), 'editor')).toBe('boom');
    expect(messageOf(42, 'editor')).toBe('Something went wrong.');
  });
});
