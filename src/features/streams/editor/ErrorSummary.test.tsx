import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { testModel } from '../../../test/editor';
import { fromDoc } from './draft';
import { ErrorSummary } from './ErrorSummary';

const doc = { name: 'cam1', template: 'cams', inputs: [{ url: '' }, { url: 'x' }] };

describe('ErrorSummary', () => {
  it('"2 problems to fix before saving", in section order; a line\'s button focuses its control', async () => {
    const draft = fromDoc(doc);
    const id = draft.inputs?.[0]?.id ?? '';
    const onJump = vi.fn();
    render(
      <ErrorSummary
        model={testModel({
          draft,
          errors: {
            audio_language: 'A BCP 47 tag such as en or vi.',
            [`inputs.@${id}.url`]: 'Give this input a URL, or remove it.',
          },
        })}
        onJump={onJump}
      />,
    );
    expect(screen.getByRole('heading', { name: '2 problems to fix before saving' })).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Inputs: Input 1 URL: Give this input a URL, or remove it.');
    expect(items[1]).toHaveTextContent('Tracks and language: Language tag: A BCP 47 tag such as en or vi.');
    await userEvent.setup().click(screen.getByRole('button', { name: /Input 1 URL/ }));
    expect(onJump).toHaveBeenCalledWith(`inputs.@${id}.url`);
  });

  it("an error with no control is plain text with its section's title", () => {
    render(
      <ErrorSummary
        model={testModel({
          errors: { name: 'Too long.' },
          unplaced: ['something else'],
        })}
        onJump={() => {}}
      />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    // A stream's name has no control once it exists: the h1 names it.
    expect(screen.getByText('General: Name: Too long.')).toBeInTheDocument();
    expect(screen.getByText('something else')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '2 problems to fix before saving' })).toBeInTheDocument();
  });

  it('shows nothing with no error', () => {
    const { container } = render(<ErrorSummary model={testModel()} onJump={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
