import assert from 'node:assert/strict';
import test from 'node:test';
import { isSafeUrl, parseInline, parseMarkdown } from '../src/utils/markdown.ts';

test('parseMarkdown handles paragraphs and bold inline formatting', () => {
  const blocks = parseMarkdown(
    'If you only add one color first, make it **oatmeal** (or a soft, heathered ecru).\n\n- **What to look for:** Aim for 100% merino wool.\n- **Brands worth exploring:** **Harley of Scotland** or **Jamieson\'s**.'
  );

  assert.equal(blocks.length, 2);
  assert.equal(blocks[0]?.type, 'paragraph');
  if (blocks[0]?.type === 'paragraph') {
    assert.deepEqual(blocks[0].children, [
      { type: 'text', value: 'If you only add one color first, make it ' },
      { type: 'strong', children: [{ type: 'text', value: 'oatmeal' }] },
      { type: 'text', value: ' (or a soft, heathered ecru).' },
    ]);
  }

  assert.equal(blocks[1]?.type, 'list');
  if (blocks[1]?.type === 'list') {
    assert.equal(blocks[1].ordered, false);
    assert.equal(blocks[1].items.length, 2);
    const firstItem = blocks[1].items[0]!.children[0]!;
    assert.equal(firstItem.type, 'paragraph');
    if (firstItem.type === 'paragraph') {
      assert.equal(firstItem.children[0]?.type, 'strong');
    }
  }
});

test('parseMarkdown parses headings, horizontal rules, and blockquotes', () => {
  const blocks = parseMarkdown(
    '## Wardrobe Notes\n\n> Keep **earth tones** cohesive.\n\n---'
  );

  assert.equal(blocks.length, 3);
  assert.equal(blocks[0]?.type, 'heading');
  if (blocks[0]?.type === 'heading') {
    assert.equal(blocks[0].level, 2);
    assert.deepEqual(blocks[0].children, [
      { type: 'text', value: 'Wardrobe Notes' },
    ]);
  }

  assert.equal(blocks[1]?.type, 'blockquote');
  if (blocks[1]?.type === 'blockquote') {
    assert.equal(blocks[1].children[0]?.type, 'paragraph');
  }

  assert.equal(blocks[2]?.type, 'hr');
});

test('parseMarkdown parses ordered and nested lists', () => {
  const blocks = parseMarkdown(
    '3. Third step\n4. Fourth step\n  - Nested bullet\n  - Second nested'
  );

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]?.type, 'list');
  if (blocks[0]?.type === 'list') {
    assert.equal(blocks[0].ordered, true);
    assert.equal(blocks[0].start, 3);
    assert.equal(blocks[0].items.length, 2);
    const secondItemBlocks = blocks[0].items[1]!.children;
    assert.equal(secondItemBlocks.length, 2);
    assert.equal(secondItemBlocks[1]?.type, 'list');
  }
});

test('parseMarkdown parses fenced code blocks without interpreting inner markdown', () => {
  const blocks = parseMarkdown('```ts\nconst x = "**not bold**";\n```');

  assert.equal(blocks.length, 1);
  assert.deepEqual(blocks[0], {
    type: 'code_block',
    language: 'ts',
    value: 'const x = "**not bold**";',
  });
});

test('parseMarkdown parses GFM tables with alignments', () => {
  const blocks = parseMarkdown(
    '| Piece | Color | Fit |\n| :--- | :---: | ---: |\n| Overshirt | Forest | Relaxed |'
  );

  assert.equal(blocks.length, 1);
  assert.equal(blocks[0]?.type, 'table');
  if (blocks[0]?.type === 'table') {
    assert.deepEqual(blocks[0].alignments, ['left', 'center', 'right']);
    assert.equal(blocks[0].headers.length, 3);
    assert.equal(blocks[0].rows.length, 1);
  }
});

test('parseInline handles emphasis, code, strikethrough, and avoids snake_case', () => {
  const nodes = parseInline(
    'Use `care_status` with *italic*, ***both***, ~~old~~, and _emphasized_.'
  );

  assert.equal(
    nodes.some((n) => n.type === 'code' && n.value === 'care_status'),
    true
  );
  assert.equal(
    nodes.some((n) => n.type === 'em'),
    true
  );
  assert.equal(
    nodes.some((n) => n.type === 'strong'),
    true
  );
  assert.equal(
    nodes.some((n) => n.type === 'del'),
    true
  );

  const snakeOnly = parseInline('foo_bar_baz');
  assert.deepEqual(snakeOnly, [{ type: 'text', value: 'foo_bar_baz' }]);
});

test('isSafeUrl allows http/https/mailto/relative and rejects javascript:', () => {
  assert.equal(isSafeUrl('https://example.com/lookbook'), true);
  assert.equal(isSafeUrl('http://localhost:3000'), true);
  assert.equal(isSafeUrl('mailto:hi@example.com'), true);
  assert.equal(isSafeUrl('/wardrobe'), true);
  assert.equal(isSafeUrl('javascript:alert(1)'), false);
  assert.equal(isSafeUrl('//evil.example.com'), false);

  const nodes = parseInline('[click](javascript:alert(1)) and [ok](https://tansu.app)');
  assert.equal(
    nodes.some((n) => n.type === 'link' && n.href === 'https://tansu.app'),
    true
  );
  assert.equal(
    nodes.some((n) => n.type === 'link' && n.href.includes('javascript')),
    false
  );
});
