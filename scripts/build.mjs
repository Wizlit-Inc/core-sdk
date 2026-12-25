import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const tscBin = require.resolve('typescript/bin/tsc');
const rootDir = resolve(process.cwd());
const distDir = join(rootDir, 'dist');
const esmTmpDir = join(rootDir, '.esm-dist');

function runTsc(tsconfigPath) {
  execFileSync(process.execPath, [tscBin, '-p', tsconfigPath], {
    stdio: 'inherit',
  });
}

function rewriteRelativeSpecifiers(code) {
  return code
    .replace(
      /(from\s+['"])(\.\.?\/[^'"]+?)(?<!\.mjs)(?<!\.js)(['"])/g,
      '$1$2.mjs$3'
    )
    .replace(
      /(import\s+['"])(\.\.?\/[^'"]+?)(?<!\.mjs)(?<!\.js)(['"])/g,
      '$1$2.mjs$3'
    )
    .replace(
      /(import\s*\(\s*['"])(\.\.?\/[^'"]+?)(?<!\.mjs)(?<!\.js)(['"]\s*\))/g,
      '$1$2.mjs$3'
    );
}

function copyEsmOutputs(srcDir, targetDir) {
  mkdirSync(targetDir, { recursive: true });
  for (const entry of readdirSync(srcDir)) {
    const srcPath = join(srcDir, entry);
    const stat = statSync(srcPath);
    if (stat.isDirectory()) {
      copyEsmOutputs(srcPath, join(targetDir, entry));
      continue;
    }
    if (entry.endsWith('.d.ts')) {
      const targetPath = join(targetDir, entry.slice(0, -5) + '.d.mts');
      const content = readFileSync(srcPath, 'utf8');
      writeFileSync(targetPath, rewriteRelativeSpecifiers(content), 'utf8');
    } else if (entry.endsWith('.js')) {
      const targetPath = join(targetDir, entry.slice(0, -3) + '.mjs');
      const content = readFileSync(srcPath, 'utf8');
      writeFileSync(targetPath, rewriteRelativeSpecifiers(content), 'utf8');
    } else {
      cpSync(srcPath, join(targetDir, entry));
    }
  }
}

rmSync(distDir, { recursive: true, force: true });
rmSync(esmTmpDir, { recursive: true, force: true });

try {
  runTsc(join(rootDir, 'tsconfig.build.json'));
  runTsc(join(rootDir, 'tsconfig.esm.json'));
  if (existsSync(esmTmpDir)) {
    copyEsmOutputs(esmTmpDir, distDir);
  }
} finally {
  rmSync(esmTmpDir, { recursive: true, force: true });
}
