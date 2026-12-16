import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Tabs } from './Tabs';

const TABS = [
  { id: 'overview', label: 'Overview', panel: <p>Overview panel</p> },
  { id: 'document', label: 'Document', panel: <p>Document panel</p> },
  { id: 'json', label: 'JSON', panel: <p>JSON panel</p> },
];

describe('Tabs', () => {
  it('ARIA tabs: one tab stop, arrows, Home and End move and select', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Tabs label="Stream views" tabs={TABS} onSelect={onSelect} />);
    expect(screen.getByRole('tablist', { name: 'Stream views' })).toBeInTheDocument();
    const [a, b, c] = screen.getAllByRole('tab');
    expect(a).toHaveAttribute('aria-selected', 'true');
    expect(a).toHaveAttribute('tabindex', '0');
    expect(b).toHaveAttribute('tabindex', '-1');
    // Only the rendered panel is pointed at.
    expect(a).toHaveAttribute('aria-controls', screen.getByRole('tabpanel').id);
    expect(b).not.toHaveAttribute('aria-controls');
    expect(screen.getByRole('tabpanel', { name: 'Overview' })).toHaveTextContent('Overview panel');
    expect(screen.queryByText('Document panel')).toBeNull();

    await user.tab();
    expect(a).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(b).toHaveFocus();
    expect(b).toHaveAttribute('aria-selected', 'true');
    expect(onSelect).toHaveBeenLastCalledWith('document');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Document panel');
    await user.keyboard('{End}');
    expect(c).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(a).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(c).toHaveFocus();
    await user.keyboard('{Home}');
    expect(a).toHaveFocus();
    await user.click(screen.getByRole('tab', { name: 'JSON' }));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('JSON panel');
  });

  it('can be controlled', () => {
    const { rerender } = render(<Tabs label="v" tabs={TABS} selected="json" onSelect={() => {}} />);
    expect(screen.getByRole('tab', { name: 'JSON' })).toHaveAttribute('aria-selected', 'true');
    rerender(<Tabs label="v" tabs={TABS} selected="document" onSelect={() => {}} />);
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Document panel');
  });

  it('Tabler markup: nav-tabs with nav-link tabs, card-header-tabs inCard', () => {
    const { rerender } = render(<Tabs label="Views" tabs={TABS} />);
    const list = screen.getByRole('tablist', { name: 'Views' });
    expect(list).toHaveClass('nav', 'nav-tabs');
    expect(list).not.toHaveClass('card-header-tabs');
    const [a, b] = screen.getAllByRole('tab');
    expect(a).toHaveClass('nav-link', 'active');
    expect(b).toHaveClass('nav-link');
    expect(b).not.toHaveClass('active');
    expect(list.closest('.card-header')).toBeNull();
    rerender(<Tabs label="Views" tabs={TABS} inCard />);
    const inCard = screen.getByRole('tablist', { name: 'Views' });
    expect(inCard).toHaveClass('nav-tabs', 'card-header-tabs');
    // Tabler's card-header-tabs sit in a .card-header; the panel follows it as the card's body.
    expect(inCard.parentElement).toHaveClass('card-header');
    expect(inCard.parentElement?.nextElementSibling).toBe(screen.getByRole('tabpanel'));
  });
});
