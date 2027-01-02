import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(import.meta.dirname, '..');
const read = (file: string) => readFileSync(path.join(SRC, file), 'utf8');

describe('source rules', () => {
  it('imports the polyfill before anything else, because the SDK needs Buffer while it loads', () => {
    expect(read('index.tsx').split('\n')[0]).toBe("import './polyfill';");
  });

  it('uses components/Dropdown instead of <select>, whose popup ignores the theme', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(file => file.endsWith('.tsx'));
    expect(files.filter(file => /<select\b/.test(read(file).replace(/\/\*[\s\S]*?\*\//g, '')))).toEqual([]);
  });

  it('declares .btn before its variants, which win by order', () => {
    const rules = Array.from(read('index.css').matchAll(/^\.btn[\w-]*(?=[ .:{])/gm), ([rule]) => rule);
    expect(rules.lastIndexOf('.btn')).toBeLessThan(rules.findIndex(rule => rule !== '.btn'));
  });
});
