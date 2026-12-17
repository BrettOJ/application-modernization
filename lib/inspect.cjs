'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {assess} = require('./assess.cjs');

const checks = [
  [/System\.Web\b|Microsoft\.Win32\.Registry|ServiceBase\.Run|DllImport\("user32|[A-Z]:\\|win32service/i,
    'Windows API or local drive reference. Check OS portability and service lifecycle.'],
  [/localhost|127\.0\.0\.1|::1\b/i,
    'Loopback dependency or binding. Move external dependencies to DNS and bind the service to all interfaces.'],
  [/sqlite|File\.Write|writeFile[^(]*\(|open\([^)]*,\s*['"][wa]|\/var\/lib\/|uploads[\\/]/i,
    'Local writes or data storage. Separate scratch space from persistent state and check backup requirements.'],
  [/ConnectionStrings?|postgres|jdbc:|mssql|sqlclient|mongodb|mysql|redis|kafka|rabbitmq/i,
    'Database, cache or broker dependency. Plan runtime identity, DNS, network access, migrations and failover.'],
  [/cronjob|AddHostedService|BackgroundService|celery|@Scheduled|node-cron/i,
    'Background or scheduled work. Check duplicate execution and whether a Job, CronJob or worker is more appropriate.'],
  [/InMemorySession|express-session|AddDistributedMemoryCache|AddSession\(/i,
    'Session state may be process-local. Verify replica safety before scaling out.'],
  [/password\s*[:=]|api[_-]?key\s*[:=]|-----BEGIN [A-Z ]*PRIVATE KEY/i,
    'Credential-like configuration. Run secret scanning and remove sensitive data from all build inputs.']
];
const skip = new Set(['.git','node_modules','bin','obj','.venv','target','dist','out','__pycache__']);
const rootFile = /^(?:modernize\.json|package\.json|pom\.xml|Dockerfile|\.dockerignore|.*\.csproj)$/;
const sourceFile = /\.(?:[cm]?[jt]sx?|cs|py|java|go|php|properties|xml|conf|config|ya?ml|json)$/i;
const secrets = /^(?:\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|id_rsa|credentials|.*\.(?:pem|pfx|p12|key))$/i;

function servicePath(base, relative) {
  if (relative !== '.' && (!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(relative) ||
      relative.split('/').some(p => ['.','..','.git'].includes(p)))) throw new Error('Invalid service directory');
  let root = path.resolve(base);
  for (const part of [ '.', ...relative.split('/') ]) {
    root = path.join(root,part);
    if (!fs.lstatSync(root).isDirectory()) throw new Error('Use a service directory without symbolic links.');
  }
  return root;
}

function inspect(root) {
  const files = Object.create(null);
  const signals = new Set();
  let count = 0;
  let remaining = 8 * 1024 * 1024;
  let truncated = false;
  let sensitive = false;
  let symlink = false;
  function walk(dir, depth) {
    const entries = fs.readdirSync(dir,{withFileTypes:true});
    for (const e of entries) {
      if (e.name === '.git') continue;
      if (e.isSymbolicLink()) { symlink = true; continue; }
      if (!e.isFile()) continue;
      const p = path.join(dir,e.name);
      const manifest = depth === 0 && rootFile.test(e.name);
      if (depth === 0) files[e.name] = '';
      if (secrets.test(e.name) && !/^\.env\.(?:example|template)$/i.test(e.name)) { sensitive = true; continue; }
      if (!manifest && (!sourceFile.test(e.name) || /-lock\.json$/.test(e.name))) continue;
      const size = fs.statSync(p).size;
      if (manifest && size > 512 * 1024) throw new Error('Manifest over 512 KiB. Split this build context.');
      if (!manifest && (size > 256 * 1024 || size > remaining || count >= 1000)) { truncated = true; continue; }
      const body = fs.readFileSync(p,'utf8');
      if (manifest) files[e.name] = body;
      remaining -= size;
      count++;
      for (const [pattern,note] of checks) if (pattern.test(body)) signals.add(note);
    }
    for (const e of entries) if (e.isDirectory() && !skip.has(e.name)) {
      if (depth >= 12 || remaining <= 0 || count >= 1000) { truncated = true; continue; }
      walk(path.join(dir,e.name),depth+1);
    }
  }
  walk(root,0);
  if (truncated) signals.add('Static sample reached a limit. Inspect remaining sources manually.');
  const result = assess(files,[...signals]);
  result.report.filesRead = count;
  if (sensitive || symlink) {
    if (sensitive) result.report.blockers.push('Possible credential files in the service directory. Remove them or narrow the build context.');
    if (symlink) result.report.blockers.push('Symbolic links require an explicit build context review. Use a self-contained service directory.');
    result.report.status = 'review-required';
    return {report: result.report};
  }
  return result;
}

module.exports = {inspect, servicePath};
