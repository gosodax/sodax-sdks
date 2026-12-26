import assert from 'node:assert/strict';
import test from 'node:test';
import { cacheTestTitle, findStateViolations, findStateWrites } from './check-instance-state.mjs';

const writes = source => findStateWrites('src/Service.ts', source);

test('finds a field a method writes, and leaves what the constructor writes', () => {
  const source = `
    export class Service {
      private readonly config: string;
      private last: string | undefined;
      private total = 0;
      constructor(config: string) {
        this.config = config;
        this.total = 1;
      }
      public answer(question: string): string {
        this.last = question;
        this.total += 1;
        return this.config;
      }
    }`;
  assert.deepEqual(writes(source), ['Service.last', 'Service.total']);
});

test('finds a collection changed after construction, however it is changed', () => {
  const source = `
    export class Service {
      private readonly byKey = new Map<string, string>();
      private readonly seen = new Set<string>();
      private readonly list: string[] = [];
      private readonly table: Record<string, { hits: number }> = {};
      private counter = 0;
      private readonly read = new Map<string, string>();
      public answer(key: string): string | undefined {
        this.byKey.set(key, key);
        this.seen.add(key);
        this.list.push(key);
        this.table[key] = { hits: 0 };
        this.table[key].hits++;
        delete this.table.old;
        this.counter--;
        return this.read.has(key) ? this.read.get(key) : undefined;
      }
    }`;
  assert.deepEqual(writes(source), [
    'Service.byKey',
    'Service.counter',
    'Service.list',
    'Service.seen',
    'Service.table',
  ]);
});

test('counts a function written inside the constructor, which runs after it', () => {
  const source = `
    export class Service {
      private ticks = 0;
      private readonly started: number;
      constructor(onTick: (listener: () => void) => void) {
        this.started = Date.now();
        onTick(() => {
          this.ticks += 1;
        });
      }
    }`;
  assert.deepEqual(writes(source), ['Service.ticks']);
});

test('takes a private method that only construction calls as part of construction', () => {
  const source = `
    export class Service {
      private tokens = new Map<string, string>();
      private names = new Set<string>();
      constructor(config: Record<string, string>) {
        this.load(config);
      }
      private load(config: Record<string, string>): void {
        this.tokens = new Map(Object.entries(config));
        this.loadNames(config);
      }
      private loadNames(config: Record<string, string>): void {
        this.names = new Set(Object.keys(config));
      }
    }`;
  assert.deepEqual(writes(source), []);
});

test('does not take a method as construction when it also runs later, is public, or is handed on', () => {
  const calledLater = `
    export class Service {
      private tokens = new Map<string, string>();
      constructor(config: Record<string, string>) {
        this.load(config);
      }
      public reload(config: Record<string, string>): void {
        this.load(config);
      }
      private load(config: Record<string, string>): void {
        this.tokens = new Map(Object.entries(config));
      }
    }`;
  const publicLoader = calledLater
    .replace('public reload(config: Record<string, string>): void {\n        this.load(config);\n      }', '')
    .replace('private load', 'public load');
  const handedOn = calledLater.replace(
    'this.load(config);\n      }\n      public reload',
    'void this.load;\n      }\n      public reload',
  );
  const neverCalled = `
    export class Service {
      private tokens = new Map<string, string>();
      private load(config: Record<string, string>): void {
        this.tokens = new Map(Object.entries(config));
      }
    }`;
  for (const source of [calledLater, publicLoader, handedOn, neverCalled]) {
    assert.deepEqual(writes(source), ['Service.tokens'], source);
  }
});

test('reads every class of a file, and nothing outside a class', () => {
  const source = `
    let calls = 0;
    export function count(): number {
      calls += 1;
      return calls;
    }
    class Cursor {
      private pos = 0;
      next(): number {
        return this.pos++;
      }
    }
    export class Service {
      private last = 0;
      answer(): number {
        this.last = new Cursor().next();
        return this.last;
      }
    }`;
  assert.deepEqual(writes(source), ['Cursor.pos', 'Service.last']);
});

const CACHE_TEST = 'src/Service.test.ts';
const entries = {
  'Service.names': { kind: 'cache', why: 'Names a contract cannot change.', test: CACHE_TEST },
  'Service.lock': { kind: 'call', why: 'The lock of a running call.' },
  'Service.session': { kind: 'exception', why: 'Kept between two calls. Its own issue.' },
};
const written = Object.keys(entries);
const readTest = file =>
  file === CACHE_TEST ? `it('${cacheTestTitle('Service.names')}: a new instance answers the same')` : undefined;

test('passes a list that names every written field, with a test for each cache', () => {
  assert.deepEqual(findStateViolations(written, entries, readTest), []);
});

test('fails on a field a class starts to write without an entry', () => {
  assert.deepEqual(findStateViolations([...written, 'Service.added'], entries, readTest), [
    'Service.added is written after construction and has no entry in scripts/instance-state.json',
  ]);
});

test('fails on an entry for a field that is no longer written', () => {
  assert.deepEqual(findStateViolations(['Service.names', 'Service.lock'], entries, readTest), [
    'Service.session has an entry in scripts/instance-state.json and is no longer written',
  ]);
});

test('fails on an entry of no known kind, or that does not say why', () => {
  const unclear = {
    ...entries,
    'Service.lock': { kind: 'state', why: 'It is state.' },
    'Service.session': { kind: 'exception' },
  };
  assert.deepEqual(findStateViolations(written, unclear, readTest), [
    'Service.lock: kind must be one of cache, call, exception',
    'Service.session: the entry does not say why',
  ]);
});

test('fails on a cache without a test file, with a missing one, or with one that has no test named after the field', () => {
  const noTest = { ...entries, 'Service.names': { kind: 'cache', why: 'Names.' } };
  const missingFile = { ...entries, 'Service.names': { kind: 'cache', why: 'Names.', test: 'src/Gone.test.ts' } };
  const needsTheFile = ['Service.names: a cache names the test file that shows it can be dropped'];
  assert.deepEqual(findStateViolations(written, noTest, readTest), needsTheFile);
  assert.deepEqual(findStateViolations(written, missingFile, readTest), needsTheFile);
  assert.deepEqual(
    findStateViolations(written, entries, () => "it('answers')"),
    [`Service.names: ${CACHE_TEST} has no test named "Service.names is a cache"`],
  );
});
