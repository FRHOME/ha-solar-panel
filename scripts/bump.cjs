// Usage : npm run bump -- 2.1.0
// Met à jour la version dans package.json et src/00-utils.js, puis reconstruit dist/.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const v = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(v || '')) { console.error('Usage : npm run bump -- x.y.z'); process.exit(1); }
const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
pkg.version = v;
fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
const u = path.join(root, 'src/00-utils.js');
fs.writeFileSync(u, fs.readFileSync(u, 'utf8').replace(/const VERSION = '[^']+';/, `const VERSION = '${v}';`));
execSync('sh build.sh', { cwd: root, stdio: 'inherit' });
console.log(`Version ${v}. Pense à compléter CHANGELOG.md.`);
