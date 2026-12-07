import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Status, Stream } from '../../api/queries';
import { PlayPanel } from './PlayPanel';

describe('PlayPanel stub', () => {
  it('renders nothing until its task builds it', () => {
    const { container } = render(<PlayPanel name="cam1" resolved={{} as Stream} status={{} as Status} />);
    expect(container).toBeEmptyDOMElement();
  });
});
