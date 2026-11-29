import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const files = ['src/App.tsx', 'src/lib/api.ts', 'src/main.tsx', 'api/src/index.ts'];
let failed = false;
for (const relative of files) {
  const source = await fs.readFile(path.join(root, relative), 'utf8');
  const result = ts.transpileModule(source, {
    fileName: relative,
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  const diagnostics = (result.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
  if (diagnostics.length) {
    failed = true;
    for (const diagnostic of diagnostics) {
      const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
      console.error(`FAIL ${relative}: ${message}`);
    }
  } else {
    console.log(`PASS TypeScript/TSX syntax: ${relative}`);
  }
}
if (failed) process.exit(1);
