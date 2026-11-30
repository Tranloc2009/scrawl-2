const fs = require('node:fs');
const path = require('node:path');
const { isBuiltin } = require('node:module');

const [metafile, destination] = process.argv.slice(2);
const root = process.cwd();
const copied = new Set();
const manifest = JSON.parse(fs.readFileSync(metafile, 'utf8'));

function copyPackage(name, from, optional) {
  for (let directory = from; directory.startsWith(root); directory = path.dirname(directory)) {
    const source = path.join(directory, 'node_modules', name);
    const packageFile = path.join(source, 'package.json');
    if (fs.existsSync(packageFile)) {
      if (copied.has(source)) return;
      copied.add(source);
      const target = path.join(destination, path.relative(root, source));
      fs.cpSync(source, target, { recursive: true, dereference: true,
        filter: (entry) => entry === source || path.basename(entry) !== 'node_modules' });
      const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
      for (const dependency of Object.keys(pkg.dependencies || {})) {
        copyPackage(dependency, source, Boolean(pkg.optionalDependencies?.[dependency]));
      }
      for (const dependency of Object.keys({ ...pkg.optionalDependencies, ...pkg.peerDependencies })) {
        copyPackage(dependency, source, true);
      }
      return;
    }
    if (directory === root) break;
  }
  if (!optional) throw new Error('Missing dependency "' + name + '" from ' + from);
}

for (const output of Object.values(manifest.outputs)) {
  for (const entry of output.imports) {
    if (!entry.external || isBuiltin(entry.path)) continue;
    const name = entry.path.split('/').slice(0, entry.path.startsWith('@') ? 2 : 1).join('/');
    copyPackage(name, root, false);
  }
}
