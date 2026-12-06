import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App, mount } from './main';

afterEach(() => {
  document.body.replaceChildren();
});

describe('smoke', () => {
  it('renders its title', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Open Streamer console' })).toBeInTheDocument();
  });

  it('mounts into a root element', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const r = mount(root);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Open Streamer console');
    r.unmount();
  });
});
