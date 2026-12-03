import React from 'react';
import { render } from '@testing-library/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, it, expect } from 'vitest';

const renderMd = (md: string, components?: Record<string, unknown>) => {
  const { container } = render(
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components as never}>
      {md}
    </ReactMarkdown>
  );
  return { container };
};

describe('BpmnAi markdown rendering (react-markdown + remark-gfm)', () => {
  it('renders a table', () => {
    const { container } = renderMd('| a | b |\n|---|---|\n| 1 | 2 |');
    expect(container.querySelectorAll('table')).toHaveLength(1);
    expect(container.querySelectorAll('th')).toHaveLength(2);
    expect(container.querySelectorAll('td')).toHaveLength(2);
    expect(container.querySelector('th')?.textContent).toBe('a');
    expect(container.querySelector('td')?.textContent).toBe('1');
  });

  it('renders a table with an alignment row', () => {
    const { container } = renderMd('| a | b |\n|:--|--:|\n| 1 | 2 |');
    expect(container.querySelector('table')).not.toBeNull();
  });

  it('renders strikethrough', () => {
    const { container } = renderMd('~~gone~~');
    expect(container.querySelector('del')?.textContent).toBe('gone');
  });

  it('renders task lists', () => {
    const { container } = renderMd('- [x] done\n- [ ] todo');
    const boxes = container.querySelectorAll('li input[type="checkbox"]');
    expect(boxes).toHaveLength(2);
    expect((boxes[0] as HTMLInputElement).checked).toBe(true);
    expect((boxes[1] as HTMLInputElement).checked).toBe(false);
    boxes.forEach((box) => expect((box as HTMLInputElement).disabled).toBe(true));
  });

  it('renders autolinks', () => {
    const { container } = renderMd('https://example.com');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com');

    const { container: wwwContainer } = renderMd('www.example.com');
    expect(wwwContainer.querySelector('a')?.getAttribute('href')).toContain('example.com');
  });

  it('does not render a table without the plugin', () => {
    const { container } = render(<ReactMarkdown>{'| a | b |\n|---|---|\n| 1 | 2 |'}</ReactMarkdown>);
    expect(container.querySelector('table')).toBeNull();
    expect(container.textContent).toContain('| a | b |');
  });

  it('applies custom components', () => {
    const components = {
      a: ({ href, children }: { href?: string; children?: React.ReactNode }) => (
        <a className="lnk" href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      ),
      table: ({ children }: { children?: React.ReactNode }) => <table className="tbl">{children}</table>,
      th: ({ children }: { children?: React.ReactNode }) => <th className="cell">{children}</th>,
      td: ({ children }: { children?: React.ReactNode }) => <td className="cell">{children}</td>,
      li: ({ children }: { children?: React.ReactNode }) => <li className="item">{children}</li>,
      code: ({ className, children }: { className?: string; children?: React.ReactNode }) =>
        /language-/.test(className || '') ? (
          <div data-testid="code-block">{String(children).replace(/\n$/, '')}</div>
        ) : (
          <code className={className}>{children}</code>
        )
    };

    const md = '| a | b |\n|---|---|\n| 1 | 2 |\n\n- item\n\n[link](https://example.com)\n\n`x`\n\n```json\n{"k": 1}\n```';
    const { container } = renderMd(md, components);

    expect(container.querySelector('table.tbl')).not.toBeNull();
    expect(container.querySelectorAll('th.cell, td.cell')).toHaveLength(4);
    expect(container.querySelector('li.item')).not.toBeNull();
    const link = container.querySelector('a.lnk');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');

    const blocks = container.querySelectorAll('div[data-testid="code-block"]');
    expect(blocks).toHaveLength(1);
    expect(blocks[0].textContent).toBe('{"k": 1}');
    const inline = Array.from(container.querySelectorAll('code')).find((c) => c.textContent === 'x');
    expect(inline).toBeDefined();
  });

  it('renders a fenced json block', () => {
    const { container } = renderMd('```json\n{"key": "value"}\n```');
    expect(container.textContent).toContain('{"key": "value"}');
  });

  it('distinguishes inline code from language-less multi-line fences', () => {
    const components = {
      code: ({ className, children }: { className?: string; children?: React.ReactNode }) =>
        /language-/.test(className || '') || String(children).includes('\n') ? (
          <div data-testid="code-block">{String(children).replace(/\n$/, '')}</div>
        ) : (
          <code>{children}</code>
        )
    };

    const { container: inline } = renderMd('`x`', components);
    expect(inline.querySelector('[data-testid="code-block"]')).toBeNull();
    expect(inline.querySelector('code')?.textContent).toBe('x');

    const { container: block } = renderMd('```\nline1\nline2\n```', components);
    expect(block.querySelectorAll('[data-testid="code-block"]')).toHaveLength(1);
  });
});
