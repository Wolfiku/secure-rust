import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';
import en from '../src/en';
import es from '../src/es';
import type { Texts } from '../src/index';
import zh from '../src/zh';

const root = join(import.meta.dirname, '..', '..', '..');
const files = ['packages', 'apps']
  .flatMap((folder) =>
    readdirSync(join(root, folder)).map((name) => join(root, folder, name, 'src')),
  )
  .flatMap((folder) =>
    readdirSync(folder, { recursive: true, encoding: 'utf8' }).map((file) => join(folder, file)),
  )
  .filter((file) => /\.tsx?$/.test(file) && !file.includes(join('packages', 'text')));

/** Every German text that the interface looks up, and calls whose text cannot be checked. */
function collect(): { used: Set<string>; unclear: string[] } {
  const used = new Set<string>();
  const unclear: string[] = [];
  for (const file of files) {
    const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const text = readFileSync(file, 'utf8');
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
    const take = (node: ts.Expression | undefined): void => {
      if (node && ts.isStringLiteral(node)) used.add(node.text);
      else unclear.push(`${file.slice(root.length + 1)}: ${node?.getText()}`);
    };
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        if (node.expression.text === 't') take(node.arguments[0]);
        if (node.expression.text === 'count') node.arguments.slice(1).forEach(take);
        if (node.expression.text === 'spanWith') take(node.arguments[1]);
      }
      if (ts.isPropertyAssignment(node) && ['one', 'many'].includes(node.name.getText())) {
        take(node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { used, unclear };
}

const { used, unclear } = collect();
const marks = (text: string): string => [...new Set(text.match(/\{\d\}/g))].sort().join();

test('every text can be checked', () => {
  // Passed on by functions whose callers are checked above.
  expect(unclear.map((line) => line.split(': ')[1])).toEqual(
    expect.arrayContaining(['module.one', 'module.many', 'days']),
  );
  expect(unclear).toHaveLength(3);
  expect(used.size).toBeGreaterThan(500);
});

describe.each<[string, Texts]>([
  ['en', en],
  ['zh', zh],
  ['es', es],
])('%s', (language, texts) => {
  test('has every text and no others', () => {
    expect([...used].filter((text) => !Object.hasOwn(texts, text))).toEqual([]);
    expect(Object.keys(texts).filter((text) => !used.has(text))).toEqual([]);
  });

  test('uses the same values', () => {
    const wrong = Object.entries(texts).filter(([german, text]) => marks(german) !== marks(text));
    expect(wrong).toEqual([]);
  });

  test('has no German left over', () => {
    const left = Object.entries(texts).filter(
      ([german, text]) =>
        !text.trim() ||
        /[äöß„]/.test(text) ||
        (language === 'zh' && german === text && / /.test(text)),
    );
    expect(left).toEqual([]);
  });
});
