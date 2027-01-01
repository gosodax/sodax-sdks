import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Lists what a built entry exports: the names that exist at run time, read from the module itself, and the names that
// are types, read from its declaration file. A class is both. Declarations cannot give the first list: an enum that
// exists only as a declaration reads there like one that is emitted.
// Usage: node list-entry-exports.mjs <module file> <declaration file>

export function listTypeNames(ts, declarationFile) {
  const program = ts.createProgram([declarationFile], {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    skipLibCheck: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const entry = checker.getSymbolAtLocation(program.getSourceFile(declarationFile));
  if (!entry) throw new Error(`${declarationFile} is not a module`);

  const names = [];
  for (const exported of checker.getExportsOfModule(entry)) {
    const target = exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    if (checker.isUnknownSymbol(target)) throw new Error(`${declarationFile}: cannot resolve ${exported.name}`);
    if (target.flags & (ts.SymbolFlags.Type | ts.SymbolFlags.Namespace)) names.push(exported.name);
  }
  return names.sort();
}

export async function listEntryExports(ts, { moduleFile, declarationFile }) {
  const values = Object.keys(await import(pathToFileURL(moduleFile).href)).sort();
  return { values, types: listTypeNames(ts, declarationFile) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [moduleFile, declarationFile] = process.argv.slice(2).map(file => resolve(file));
  const ts = createRequire(declarationFile)('typescript');
  console.log(JSON.stringify(await listEntryExports(ts, { moduleFile, declarationFile }), null, 2));
}
