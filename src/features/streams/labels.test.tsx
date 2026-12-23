import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fold, StreamTitle, TagChips, tagCounts, tagsIn } from './labels';

describe('fold', () => {
  it('finds a text without its accents and in either Unicode form, in any case', () => {
    const typed = ['Bóng đá Việt Nam', 'bong da viet nam', 'BÓNG ĐÁ'.normalize('NFD')].map(fold);
    for (const t of typed) expect(fold('Kênh Bóng Đá Việt Nam'.normalize('NFD'))).toContain(t);
  });

  it('leaves other scripts whole: a mark that is part of a letter stays', () => {
    expect(fold('ガ')).not.toBe(fold('カ'));
    expect(fold('ガ'.normalize('NFD'))).toBe(fold('ガ'));
    expect(fold('हिन्दी')).toContain(fold('हिन्दी'));
    expect(fold('スポーツ 中文')).toContain(fold('中文'));
  });
});

describe('tags', () => {
  it('tagsIn reads each tag of the address once, in order, without empty ones', () => {
    expect(tagsIn(new URLSearchParams('tag=th%E1%BB%83+thao&view=grid&tag=HD&tag=&tag=HD'))).toEqual([
      'thể thao',
      'HD',
    ]);
    expect(tagsIn(new URLSearchParams('view=grid'))).toEqual([]);
  });

  it('tagCounts counts the streams of each tag, chosen ones that none has included, in natural order', () => {
    const rows = [{ tags: ['khu 10', 'HD'] }, { tags: ['khu 2', 'HD'] }, {}];
    expect(tagCounts(rows, ['gone'])).toEqual([
      ['gone', 0],
      ['HD', 2],
      ['khu 2', 1],
      ['khu 10', 1],
    ]);
    expect(tagCounts([{}], [])).toEqual([]);
  });
});

describe('StreamTitle', () => {
  it('is the name alone without a title, and the title with the name beside it with one', () => {
    const { container, rerender } = render(<StreamTitle name="cam1" />);
    expect(container.innerHTML).toBe('cam1');
    rerender(<StreamTitle name="cam1" title="Kênh <b>1</b>" />);
    expect(container).toHaveTextContent('Kênh <b>1</b> cam1');
    // The title's own direction never moves the name (a right-to-left script).
    expect(container.querySelector('bdi')).toHaveTextContent('Kênh <b>1</b>');
    expect(container.querySelector('.mono')).toHaveTextContent('cam1');
  });
});

describe('TagChips', () => {
  it('shows the first tags and names the rest behind a count', () => {
    render(<TagChips tags={['a', 'b', 'c', 'd', 'e']} max={3} />);
    const list = screen.getByRole('list', { name: 'Tags' });
    expect([...list.children].map((c) => c.textContent)).toEqual(['a', 'b', 'c', '+2 (d, e)']);
    expect(list.lastElementChild?.querySelector('[title]')).toHaveAttribute('title', 'd, e');
  });

  it('a chip that its card cuts short has the whole tag in its title', () => {
    const { container, rerender } = render(<TagChips tags={['放送局の生中継']} />);
    expect(container.querySelector('.st-tag')).toHaveAttribute('title', '放送局の生中継');
    rerender(<TagChips tags={['放送局の生中継']} links />);
    expect(screen.getByRole('link', { name: '放送局の生中継' })).toHaveAttribute(
      'title',
      'Streams tagged 放送局の生中継',
    );
  });

  it('is nothing without tags', () => {
    const { container } = render(<TagChips tags={undefined} max={3} />);
    expect(container).toBeEmptyDOMElement();
  });
});
