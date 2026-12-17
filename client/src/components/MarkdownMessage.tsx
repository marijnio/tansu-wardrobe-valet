import React, { useMemo } from 'react';
import {
  parseMarkdown,
  type BlockNode,
  type InlineNode,
} from '../utils/markdown';

interface MarkdownMessageProps {
  content: string;
  className?: string;
}

function renderInlineNodes(nodes: InlineNode[], keyPrefix: string): React.ReactNode {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case 'text':
        return <React.Fragment key={key}>{node.value}</React.Fragment>;
      case 'break':
        return <br key={key} />;
      case 'strong':
        return (
          <strong key={key} className="font-semibold text-[var(--ink)]">
            {renderInlineNodes(node.children, key)}
          </strong>
        );
      case 'em':
        return (
          <em key={key} className="italic">
            {renderInlineNodes(node.children, key)}
          </em>
        );
      case 'del':
        return (
          <del key={key} className="line-through opacity-75">
            {renderInlineNodes(node.children, key)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className="px-1.5 py-0.5 rounded bg-[var(--surface)] text-[0.85em] font-mono text-[var(--ink)] break-words"
          >
            {node.value}
          </code>
        );
      case 'link': {
        const isExternal = /^https?:\/\//i.test(node.href);
        return (
          <a
            key={key}
            href={node.href}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            className="text-[var(--accent)] underline underline-offset-2 hover:opacity-80 break-words"
          >
            {renderInlineNodes(node.children, key)}
          </a>
        );
      }
    }
  });
}

const HEADING_CLASSES: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  1: 'text-base font-semibold text-[var(--ink)] mt-3 mb-1.5 first:mt-0 last:mb-0',
  2: 'text-[15px] font-semibold text-[var(--ink)] mt-3 mb-1.5 first:mt-0 last:mb-0',
  3: 'text-sm font-semibold text-[var(--ink)] mt-2.5 mb-1 first:mt-0 last:mb-0',
  4: 'text-sm font-medium text-[var(--ink)] mt-2 mb-1 first:mt-0 last:mb-0',
  5: 'text-xs font-semibold uppercase tracking-wide text-[var(--ink-muted)] mt-2 mb-1 first:mt-0 last:mb-0',
  6: 'text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)] mt-2 mb-1 first:mt-0 last:mb-0',
};

function renderBlockNodes(
  blocks: BlockNode[],
  keyPrefix: string,
  inListItem = false
): React.ReactNode {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case 'heading': {
        const Tag = `h${block.level}` as const;
        return (
          <Tag key={key} className={HEADING_CLASSES[block.level]}>
            {renderInlineNodes(block.children, key)}
          </Tag>
        );
      }
      case 'paragraph':
        return (
          <p
            key={key}
            className={
              inListItem
                ? 'm-0 mt-1 first:mt-0'
                : 'm-0 leading-relaxed'
            }
          >
            {renderInlineNodes(block.children, key)}
          </p>
        );
      case 'code_block':
        return (
          <pre
            key={key}
            className="m-0 rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5 overflow-x-auto text-xs font-mono leading-relaxed text-[var(--ink)]"
          >
            <code>{block.value}</code>
          </pre>
        );
      case 'blockquote':
        return (
          <blockquote
            key={key}
            className="m-0 border-l-2 border-[var(--border-strong)] pl-3 text-[var(--ink-muted)] space-y-1.5"
          >
            {renderBlockNodes(block.children, key)}
          </blockquote>
        );
      case 'hr':
        return (
          <hr
            key={key}
            className="border-0 border-t border-[var(--border)] my-2.5"
          />
        );
      case 'list': {
        const ListTag = block.ordered ? 'ol' : 'ul';
        return (
          <ListTag
            key={key}
            start={block.ordered ? block.start : undefined}
            className={`m-0 pl-5 space-y-1.5 ${
              block.ordered ? 'list-decimal' : 'list-disc'
            } ${inListItem ? 'mt-1.5' : ''}`}
          >
            {block.items.map((item, itemIdx) => (
              <li key={`${key}-li-${itemIdx}`} className="pl-0.5">
                {renderBlockNodes(item.children, `${key}-li-${itemIdx}`, true)}
              </li>
            ))}
          </ListTag>
        );
      }
      case 'table':
        return (
          <div
            key={key}
            className="overflow-x-auto rounded-lg border border-[var(--border)]"
          >
            <table className="w-full border-collapse text-xs">
              <thead className="bg-[var(--surface)]/70">
                <tr>
                  {block.headers.map((cell, cellIdx) => {
                    const align = block.alignments[cellIdx] ?? 'left';
                    return (
                      <th
                        key={`${key}-th-${cellIdx}`}
                        style={{ textAlign: align }}
                        className="px-2.5 py-1.5 font-semibold text-[var(--ink)] border-b border-[var(--border)]"
                      >
                        {renderInlineNodes(cell, `${key}-th-${cellIdx}`)}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIdx) => (
                  <tr
                    key={`${key}-tr-${rowIdx}`}
                    className="border-b border-[var(--border)] last:border-b-0"
                  >
                    {row.map((cell, cellIdx) => {
                      const align = block.alignments[cellIdx] ?? 'left';
                      return (
                        <td
                          key={`${key}-td-${rowIdx}-${cellIdx}`}
                          style={{ textAlign: align }}
                          className="px-2.5 py-1.5 text-[var(--ink)] align-top"
                        >
                          {renderInlineNodes(
                            cell,
                            `${key}-td-${rowIdx}-${cellIdx}`
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
    }
  });
}

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({
  content,
  className = '',
}) => {
  const blocks = useMemo(() => parseMarkdown(content), [content]);

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className={`space-y-2.5 break-words ${className}`.trim()}>
      {renderBlockNodes(blocks, 'md')}
    </div>
  );
};
