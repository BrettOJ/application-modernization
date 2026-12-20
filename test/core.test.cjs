'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {assess} = require('../lib/assess.cjs');
const {makeRecord,promoted,chart,release,yaml,settings} = require('../lib/release.cjs');
const npm = {'package.json':'{"scripts":{"start":"node app.cjs"}}','package-lock.json':'{}'};
const config = {name:'orders', type:'source', reviewed:true, port:8080};
const descriptor = (opts = {}, files = npm) => ({...files, 'modernize.json':JSON.stringify({...config,...opts})});
const digest = 'sha256:' + 'a'.repeat(64);
const image = 'docker.io/acme/orders@' + digest;
const rec = (plan = assess(descriptor()).plan) => makeRecord(plan,image,'acme/orders','b'.repeat(40),'c'.repeat(40));
const blocked = files => assert.equal(assess(files).report.status,'review-required');

test('a missing descriptor produces a preview without release eligibility', () => {
  const result = assess(npm);
  assert.equal(result.report.status,'preview');
  assert.match(result.recipe.dockerfile,/npm ci/);
  assert.match(result.recipe.ignore,/\.env/);
  assert.match(result.recipe.ignore,/\.git/);
});

test('reviewed npm application builds as non-root and gets an exec command', () => {
  const result = assess(descriptor({command:['node','dist/index.js']}));
  assert.equal(result.report.status,'ready');
  assert.match(result.recipe.dockerfile,/USER 10001:10001/);
  assert.match(result.recipe.dockerfile,/CMD \["node","dist\/index.js"\]/);
});

test('direct Node commands copy only the clean Node binary and the pruned app into Debian', () => {
  for (const [version, executable] of [['22','/usr/local/bin/node'], ['24','node']]) {
    const command = [executable, '--enable-source-maps', 'server.cjs'];
    const files = {...npm, 'package.json': JSON.stringify({engines: {node: version}})};
    const {recipe} = assess(descriptor({command}, files));
    const [build, runtime] = recipe.dockerfile.split('FROM debian:bookworm-slim AS runtime\n');
    assert.ok(build.startsWith('FROM node:' + version + '-bookworm-slim AS node-base\nFROM node-base AS build\n'));
    assert.match(build, /RUN npm ci[\s\S]+npm prune --omit=dev/);
    assert.match(runtime, /COPY --from=node-base \/usr\/local\/bin\/node \/usr\/local\/bin\/node/);
    assert.match(runtime, /COPY --from=build --chown=10001:10001 \/app\/ \.\//);
    assert.doesNotMatch(runtime, /\bnpm\b|\bnpx\b|\byarn\b|\/usr\/local\/lib\/node_modules/);
    assert.ok(runtime.endsWith('CMD ' + JSON.stringify(command) + '\n'));
  }
});

test('default npm start and explicit package manager commands keep npm in the runtime', () => {
  for (const command of [undefined, ['npm','run','serve'], ['npx','serve'], ['sh','-c','npm start']]) {
    const {recipe} = assess(descriptor({command}));
    assert.match(recipe.dockerfile, /^FROM node-base AS runtime$/m);
    assert.ok(recipe.dockerfile.endsWith('CMD ' + JSON.stringify(command || ['npm','start']) + '\n'));
  }
});

test('unsupported and ambiguous inputs stop before generating recipes', () => {
  for (const files of [{},{'package.json':'{}'},{...npm,'requirements.txt':''},
    {'pyproject.toml':''},{'modernize.json':'{'},{'web.msi':''},{'pom.xml':'<project/>'}]) {
    blocked(files);
    assert.equal(assess(files).recipe,undefined);
  }
});

test('Python needs an unambiguous entry point or explicit command', () => {
  const py = {'requirements.txt':'gunicorn','app.py':'','main.py':''};
  blocked(py);
  const r = assess(descriptor({command:['gunicorn','-b','0.0.0.0:8080','app:app']},py));
  assert.match(r.recipe.dockerfile,/venv/);
  assert.match(r.recipe.dockerfile,/CMD \["gunicorn"/);
});

test('ASP.NET maps the actual assembly and rejects legacy targets', () => {
  const xml = '<Project Sdk="Microsoft.NET.Sdk.Web"><TargetFramework>net10.0</TargetFramework><AssemblyName>Orders.Api</AssemblyName></Project>';
  const result = assess({'Web.csproj':xml});
  assert.match(result.recipe.dockerfile,/Orders\.Api\.dll/);
  assert.match(result.recipe.dockerfile,/aspnet:10\.0/);
  blocked({'Web.csproj':xml.replace('net10.0','net48')});
  blocked({'Web.csproj':xml,'Other.csproj':xml});
  blocked({'Web.csproj':xml + '<ProjectReference Include="../Common/Common.csproj"/>'});
});

test('single Spring Boot executable and no Maven reactor', () => {
  const pom = '<java.version>21</java.version><artifactId>spring-boot-maven-plugin</artifactId>';
  assert.match(assess({'pom.xml':pom}).recipe.dockerfile,/mvn --batch-mode verify/);
  blocked({'pom.xml':pom + '<modules>'});
});

test('existing recipes require explicit review and an ignore file', () => {
  const files = {Dockerfile:'FROM example', '.dockerignore':'.git'};
  const r = assess(descriptor({type:'dockerfile'},files));
  assert.equal(r.report.status,'ready');
  assert.equal(r.recipe,null);
  blocked(descriptor({},files));
  blocked({Dockerfile:'FROM example'});
  blocked({...files,Dockerfile:'FROM mcr.microsoft.com/windows/nanoserver'});
});

test('vendor image requires permission and digest, with no repackaging', () => {
  const vendor = {type:'vendor-image',vendorApproved:true,image};
  const r = assess(descriptor(vendor,{}));
  assert.equal(r.report.status,'ready');
  assert.equal(r.recipe,null);
  assert.equal(rec(r.plan).image,image);
  blocked(descriptor({...vendor,image:'example/portal:latest'},{}));
  blocked(descriptor({...vendor,vendorApproved:false},{}));
  blocked(descriptor({type:'installer'},{}));
});

test('invalid path, port, config, UID and platforms fail closed', () => {
  for (const opt of [{name:'../orders'},{name:'bad\nname'},{port:80},{port:'8080'},{port:null},{reviewed:'true'},
    {healthPath:'ready'},{healthPath:'/ok\nbad'},{uid:0},{command:'npm start'},
    {platforms:[]},{platforms:['windows/amd64']},{platforms:['linux/arm64','linux/arm64']},{unexpected:true}])
    blocked(descriptor(opt));
});

test('release and chart use the same digest and a source outside the cluster tree', () => {
  const record = rec();
  const a = release(record,'local');
  const files = chart(record,{'deployment.yaml':'deployment','service.yaml':'service'});
  assert.match(files['values.yaml'],/@sha256:/);
  assert.equal(a.manifest.spec.values.image,record.image);
  assert.equal(a.manifest.spec.chart.spec.chart,'./artifacts/local/orders/chart');
  assert.equal(a.manifest.spec.chart.spec.reconcileStrategy,'Revision');
  assert.equal(a.file,'clusters/local/apps/orders.yaml');
  assert.match(yaml(a.manifest),/kind: "HelmRelease"/);
  assert.equal(a.manifest.spec.targetNamespace,'app-orders');
});

test('cloud promotion rejects stale approval and only changes target configuration', () => {
  const local = rec();
  const r = promoted(local,'orders',digest);
  assert.deepEqual(local,r);
  const spec = release(r,'cloud',{replicas:3,sourceName:'apps',serviceAccountName:'orders-reconciler'}).manifest.spec;
  assert.equal(spec.values.replicas,3);
  assert.equal(spec.values.image,image);
  assert.equal(spec.install.createNamespace,false);
  assert.equal(spec.chart.spec.sourceRef.name,'apps');
  assert.throws(() => promoted(local,'orders','sha256:'+'0'.repeat(64)));
  assert.throws(() => promoted(local,'another-app',digest));
  assert.throws(() => makeRecord(assess(descriptor()).plan,'acme/app:latest','acme/web','0'.repeat(40),'1'.repeat(40)));
});

test('environment overrides reject plaintext and inconsistent resources', () => {
  for (const cfg of [{password:'fake'},{envSecret:'bad/name'},{replicas:0},
    {cpuLimit:'50m'},{memoryLimit:'100MB'},{sourceNamespace:'BAD'}]) assert.throws(() => settings(cfg));
});
