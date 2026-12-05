import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Markdown, { MarkdownInline } from '../Markdown';

const html = (node: React.ReactElement) => render(node).container.innerHTML;

describe('MarkdownInline', () => {
  it('renders bold, italic and code', () => {
    expect(html(<MarkdownInline text="**Bold**, *soft* and `grind 12`" />)).toBe(
      '<strong>Bold</strong>, <em>soft</em> and <code>grind 12</code>',
    );
  });

  it('nests italic inside bold, and leaves code alone', () => {
    expect(html(<MarkdownInline text="**very *fine* grind** `**raw**`" />)).toBe(
      '<strong>very <em>fine</em> grind</strong> <code>**raw**</code>',
    );
  });

  it('opens http and https links in a new tab', () => {
    const { container } = render(<MarkdownInline text="See [the guide](https://example.com/a)." />);
    const a = container.querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://example.com/a');
    expect(a?.getAttribute('target')).toBe('_blank');
    expect(a?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(container.textContent).toBe('See the guide.');
  });

  it('leaves any other link as plain text', () => {
    const { container } = render(
      <MarkdownInline text="[click](javascript:alert(1)) [mail](mailto:a@b.c)" />,
    );
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('[click](javascript:alert(1)) [mail](mailto:a@b.c)');
  });

  it('never turns text into markup', () => {
    const { container } = render(<MarkdownInline text={'<img src=x onerror="alert(1)"> **hi**'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('<img src=x onerror="alert(1)"> hi');
  });

  it('leaves stray asterisks as they are', () => {
    expect(html(<MarkdownInline text="2 * 3 * 4, and a lone * star" />)).toBe(
      '2 * 3 * 4, and a lone * star',
    );
  });
});

describe('Markdown', () => {
  it('splits paragraphs on blank lines and keeps single line breaks', () => {
    const { container } = render(<Markdown text={'First line\nsecond line\n\nNext paragraph'} />);
    const paras = container.querySelectorAll('p');
    expect(paras).toHaveLength(2);
    expect(paras[0].textContent).toBe('First line\nsecond line');
  });

  it('turns dash and star lines into one list, between the text around it', () => {
    const { container } = render(
      <Markdown
        text={'What changed:\n- **Bags** can finish\n* Edit from the page\nThat is all.'}
      />,
    );
    expect(Array.from(container.children).map((el) => el.tagName)).toEqual(['P', 'UL', 'P']);
    expect(container.querySelector('li strong')?.textContent).toBe('Bags');
    expect(container.querySelectorAll('li')).toHaveLength(2);
  });

  it('renders plain text as it always did', () => {
    expect(html(<Markdown text="Just words." />)).toBe('<p>Just words.</p>');
  });
});
