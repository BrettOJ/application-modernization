'use strict';

const { dockerfile, ignore } = require('./recipes.cjs');
const appPattern = /^[a-z](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const imagePattern = /^(?:[a-z0-9.-]+(?::[0-9]{1,5})?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+@sha256:[0-9a-f]{64}$/;
const keySet = ['name','type','reviewed','port','healthPath','command','platforms','uid','image','vendorApproved'];
const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const safePath = x => typeof x === 'string' && /^\/[a-zA-Z0-9._/-]{0,160}$/.test(x);

function parseObject(s, file, blockers) {
  try {
    const data = JSON.parse(s);
    if (isObject(data)) return data;
  } catch { /* Never log source text or parser excerpts. */ }
  blockers.push(file + ' must contain a valid JSON object.');
  return {};
}

function detect(files, blockers, notes, command) {
  const names = Object.keys(files);
  const projects = names.filter(n => n.endsWith('.csproj'));
  const signals = [
    'package.json' in files && 'node',
    ('requirements.txt' in files || 'pyproject.toml' in files) && 'python',
    projects.length && 'dotnet',
    'pom.xml' in files && 'java'
  ].filter(Boolean);
  if (signals.length !== 1) {
    blockers.push(signals.length ? 'Multiple runtime manifests. Select one service directory or provide a Dockerfile.'
      : 'No supported root manifest. Select a service directory or supply a reviewed Dockerfile.');
    return {runtime: 'unknown'};
  }
  const runtime = signals[0];
  if (runtime === 'node') {
    const pkg = parseObject(files['package.json'], 'package.json', blockers);
    if (!('package-lock.json' in files)) blockers.push('Commit an npm package-lock.json for npm ci.');
    if (pkg.workspaces) blockers.push('Workspace builds need a reviewed Dockerfile with the correct context.');
    if (!command && (typeof pkg.scripts?.start !== 'string' || !pkg.scripts.start.trim())) blockers.push('Provide scripts.start or an exec-form command.');
    const engine = String(pkg.engines?.node || '').trim();
    const major = engine.match(/^(?:\^|~|=|v)?(22|24)(?:\.|$)/)?.[1] || '24';
    if (engine) notes.push('Verify the selected Node ' + major + ' base satisfies engines.node.');
    return {runtime, version: major};
  }
  if (runtime === 'python') {
    if (!('requirements.txt' in files)) blockers.push('Export requirements.txt or use a reviewed Dockerfile.');
    const entry = ['main.py', 'app.py'].filter(k => k in files);
    if (!command && entry.length !== 1) blockers.push('Specify an explicit Python production command.');
    if (!command) notes.push('Check the Python entry point starts a production server on 0.0.0.0 and reads PORT.');
    return {runtime, version: '3.12', entry: entry[0]};
  }
  if (runtime === 'dotnet') {
    const project = projects[0];
    const xml = files[project];
    const version = xml.match(/<TargetFramework>\s*net(8\.0|10\.0)\s*<\/TargetFramework>/i)?.[1];
    const assembly = xml.match(/<AssemblyName>\s*([^<]+?)\s*<\/AssemblyName>/i)?.[1] || project.slice(0,-7);
    if (projects.length !== 1 || !/^[\w.-]+\.csproj$/.test(project) || !/^[\w.-]+$/.test(assembly))
      blockers.push('Use one .csproj and a simple assembly name or supply a Dockerfile.');
    if (!version || !/Microsoft\.NET\.Sdk\.Web/i.test(xml) || /System\.Web\b|UseWindowsForms|UseWPF|net\d+\.\d+-windows/i.test(xml))
      blockers.push('Only Linux-compatible ASP.NET Core net8.0 and net10.0 web projects have recipes. Review Windows dependencies and runtime support.');
    if (/<ProjectReference\b/i.test(xml)) blockers.push('Check project references and provide a solution-level Dockerfile.');
    if (version === '8.0') notes.push('Plan migration to .NET 10 and check the support lifecycle before release.');
    return {runtime, project, version, assembly};
  }
  const pom = files['pom.xml'];
  const version = pom.match(/<(?:java\.version|maven\.compiler\.release)>\s*(17|21)\s*</i)?.[1];
  if (!version || !pom.includes('spring-boot-maven-plugin') || /<modules>|<packaging>\s*(war|pom)/i.test(pom))
    blockers.push('The JVM recipe requires a single Spring Boot executable JAR using Maven and Java 17 or 21.');
  return {runtime, version};
}

// files contains bounded manifest text and root file names only. signals
// contains categories from the static reader, never matching source lines.
function assess(files, signals = []) {
  const blockers = [];
  const notes = [...signals];
  const configured = 'modernize.json' in files;
  const cfg = configured ? parseObject(files['modernize.json'], 'modernize.json', blockers) : {};
  if (Object.keys(cfg).some(k => !keySet.includes(k))) blockers.push('Unknown modernize.json field. Check the contract.');
  const type = cfg.type ?? ('Dockerfile' in files ? 'dockerfile' : 'source');
  const name = cfg.name ?? 'preview';
  if ('reviewed' in cfg && typeof cfg.reviewed !== 'boolean') blockers.push('reviewed must be a boolean.');
  if ('port' in cfg && cfg.port === null) blockers.push('Provide an explicit numeric port.');
  if ('type' in cfg && typeof cfg.type !== 'string') blockers.push('Provide an application type.');
  const port = cfg.port ?? 8080;
  const healthPath = cfg.healthPath ?? null;
  const platforms = cfg.platforms ?? ['linux/amd64'];
  const uid = cfg.uid ?? 10001;
  if (!['source','dockerfile','vendor-image','installer'].includes(type)) blockers.push('Unknown application type.');
  if (typeof name !== 'string' || !appPattern.test(name)) blockers.push('Use a lowercase DNS application name of 1 to 40 characters, starting with a letter.');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) blockers.push('Set an unprivileged TCP port from 1024 to 65535.');
  if (healthPath !== null && !safePath(healthPath)) blockers.push('healthPath must be a simple absolute HTTP path.');
  if (!Number.isInteger(uid) || uid < 1 || uid > 2147483647) blockers.push('A numeric non-root uid is required.');
  if (!Array.isArray(platforms) || !platforms.length || platforms.some(p => !['linux/amd64','linux/arm64'].includes(p)) ||
      new Set(platforms).size !== platforms.length) blockers.push('Use unique linux/amd64 and/or linux/arm64 platforms.');
  if (cfg.command !== undefined && (type !== 'source' || !Array.isArray(cfg.command) || !cfg.command.length ||
      cfg.command.some(x => typeof x !== 'string' || !x || x.length > 512 || /[\x00-\x1f]/.test(x))))
    blockers.push('command is a nonempty JSON string array for source builds only. Never include secrets.');
  if (type !== 'vendor-image' && 'image' in cfg) blockers.push('image is only valid for vendor-image.');
  if (type === 'source' && uid !== 10001) blockers.push('Generated images use UID 10001. Use a custom image for another UID.');
  if (type === 'source' && 'Dockerfile.dockerignore' in files) blockers.push('Move custom exclusions into .dockerignore before recipe generation.');
  if (type === 'source' && 'Dockerfile' in files) blockers.push('Existing Dockerfile found. Select dockerfile or remove it explicitly.');
  if (type === 'installer') blockers.push('Installer only. Confirm vendor rights, unattended installation, OS and licensing. Use a reviewed Dockerfile or keep this workload on a VM.');
  if (type === 'dockerfile') {
    if (!files.Dockerfile || !/^\s*FROM\s+/im.test(files.Dockerfile)) blockers.push('Provide a Dockerfile with a FROM stage.');
    if (/windowsservercore|windows\/|nanoserver|mcr\.microsoft\.com\/dotnet\/framework/i.test(files.Dockerfile || ''))
      blockers.push('Windows containers require a separate builder and Windows node pool.');
    if (!files['.dockerignore']?.trim()) blockers.push('Review and add .dockerignore for the existing Dockerfile.');
    notes.push('Existing Dockerfile retained. Review build context, secret handling, base images and numeric UID.');
  }
  if (type === 'vendor-image') {
    if (cfg.vendorApproved !== true) blockers.push('Document vendor support, image provenance and permission to run and scan the image, then set vendorApproved.');
    if (typeof cfg.image !== 'string' || !imagePattern.test(cfg.image)) blockers.push('Pin the vendor image by repository@sha256 digest without a tag.');
    notes.push('Reference the approved vendor image directly. No rebuild or redistribution.');
  }
  if (type === 'source' && Object.keys(files).some(f => /\.(msi|msix)$/i.test(f)))
    blockers.push('Windows installer present. Separate installers from the Linux build context.');
  const profile = type === 'source' ? detect(files, blockers, notes, cfg.command) : {runtime:type};
  const reviewed = cfg.reviewed === true && !!cfg.name && cfg.port !== undefined && !!cfg.type;
  if (!reviewed) notes.push('Preview only. Review runtime, rights, state, dependencies and probes. Set name, type, port and reviewed=true to opt in.');
  if (!healthPath) notes.push('TCP readiness only. Supply a dedicated healthPath for HTTP checks.');
  const ready = blockers.length === 0 && reviewed;
  const report = {status: blockers.length ? 'review-required' : ready ? 'ready' : 'preview',
    runtime: profile.runtime, version: profile.version, blockers, notes};
  if (blockers.length) return {report};
  const plan = {name,type,port,healthPath,uid,platforms};
  if (type === 'vendor-image') plan.image = cfg.image;
  const recipe = type === 'source' ? {dockerfile: dockerfile(profile,port,cfg.command), ignore} : null;
  return {report, plan, recipe};
}

module.exports = {assess, appPattern, imagePattern, isObject, safePath};
