import assert from 'node:assert/strict';
import test from 'node:test';
import { longCommentBlocks } from './check-inline-comments.mjs';

test('two lines pass and three fail, also at the end of a file', () => {
  assert.deepEqual(longCommentBlocks('// a\n// b\ncode();'), []);
  assert.deepEqual(longCommentBlocks('code();\n  // a\n  // b\n  // c'), [2]);
});

test('doc comments, trailing comments, regions and lint directives do not count', () => {
  assert.deepEqual(longCommentBlocks('/**\n * a\n * b\n * c\n */\na(); // x\nb(); // y\nc(); // z'), []);
  assert.deepEqual(longCommentBlocks('// #region a\n// biome-ignore lint: b\n// c\n// d\ncode();'), []);
});
