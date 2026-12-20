'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {servicePath,inspect} = require('../lib/inspect.cjs');

const {dockerHubRepository} = require('../bin/modernize.cjs');

test('explicit Hub mapping is independent of release name and limited to one repository', () => {
  const hub = value => dockerHubRepository('sample-orders','acme',value);
  assert.equal(hub(''), 'docker.io/acme/sample-orders');
  assert.equal(hub('demo/sample'), 'docker.io/demo/sample');
  assert.throws(() => dockerHubRepository('sample-orders','',''));
  for (const bad of ['other.io/acme', 'acme/r/x', 'Acme/r', '../root', 'acme/r:tag',
    'acme/r@sha256:123', 'acme/r\nother=value', ' acme/r', 'acme/r ', 'acme/', 'acme/..']) {
    assert.throws(() => hub(bad), /namespace\/repository/);
  }
});

const cli = path.resolve(__dirname,'../bin/modernize.cjs');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'modernization-'));
  t.after(() => fs.rmSync(root,{force:true,recursive:true}));
  const app = path.join(root,'application');
  const gitops = path.join(root,'desired');
  fs.cpSync(path.resolve(__dirname,'../examples/service'),app,{recursive:true});
  fs.cpSync(path.resolve(__dirname,'../examples/gitops'),gitops,{recursive:true});
  return {root,app,gitops};
}

test('the reader blocks traversal, detects dependencies and never reports source values', t => {
  const {root,app} = fixture(t);
  assert.throws(() => servicePath(root,'../outside'));
  assert.throws(() => servicePath(root,'/etc'));
  assert.throws(() => servicePath(root,'app/..'));
  fs.writeFileSync(path.join(app,'deps.py'),'password = "dummy-private-value"\n# localhost sqlite postgres');
  const report = JSON.stringify(inspect(app).report);
  assert.match(report,/Loopback/);
  assert.match(report,/Database/);
  assert.match(report,/Local writes/);
  assert.doesNotMatch(report,/dummy-private-value/);
  fs.writeFileSync(path.join(app,'.env'),'dummy');
  assert.equal(inspect(app).report.status,'review-required');
});

test('assess, prepare, stage and promote use isolated directories and preserve chart bytes', t => {
  const {root,app,gitops} = fixture(t);
  const data = file => fs.readFileSync(path.join(root,file),'utf8');
  const digest = 'sha256:'+'1'.repeat(64);
  const env = {DOCKERHUB_NAMESPACE:'', IMAGE_REPOSITORY:'acme/sample', GITHUB_OUTPUT:path.join(root,'outputs'),
    GITHUB_REPOSITORY:'acme/orders',GITHUB_SHA:'2'.repeat(40),TOOL_SHA:'3'.repeat(40),
    APP_NAME:'sample-orders',EXPECTED_DIGEST:digest,IMAGE:'docker.io/acme/sample@'+digest};
  const run = (...args) => execFileSync(process.execPath,[cli,...args],{cwd:root,
    env:{...process.env,GITHUB_STEP_SUMMARY:'',...env},stdio:'pipe'});
  run('assess',app);
  assert.equal(JSON.parse(data('out/assessment.json')).status,'ready');
  assert.equal(fs.existsSync(path.join(app,'Dockerfile')),false);
  run('prepare',app);
  assert.match(data('application/Dockerfile'),/node:24/);
  assert.match(data('application/Dockerfile.dockerignore'),/\.git/);
  assert.match(data('outputs'),/^repository=docker\.io\/acme\/sample$/m);
  assert.match(data('outputs'),/^platforms=linux\/amd64,linux\/arm64$/m);
  env.PLAN = data('outputs').split('\n').find(line => line.startsWith('plan=')).slice(5);
  run('stage',gitops,'validation');
  run('promote',gitops,'validation');
  assert.match(data('desired/artifacts/local/sample-orders/chart/values.yaml'),/architectures: \["amd64","arm64"\]/);
  const rel = data('desired/clusters/cloud/apps/sample-orders.yaml');
  assert.match(rel,/replicas: 2/);
  assert.match(rel,/sample-orders-runtime/);
  assert.ok(rel.includes(env.IMAGE));
  for (const file of ['record.json','chart/Chart.yaml','chart/values.yaml','chart/templates/deployment.yaml','chart/templates/service.yaml'])
    assert.equal(data('desired/artifacts/local/sample-orders/'+file),data('desired/artifacts/cloud/sample-orders/'+file));
  env.EXPECTED_DIGEST = 'sha256:' + '4'.repeat(64);
  assert.throws(() => run('promote',gitops,'validation'));
  env.GITHUB_REPOSITORY = 'other/orders';
  assert.throws(() => run('stage',gitops,'validation'));
});

test('portfolio isolates unavailable repositories and rejects unsafe catalog input', t => {
  const {inventory} = require('../bin/portfolio.cjs');
  const {app} = fixture(t);
  const list = [{id:'orders', repository:'acme/orders'}, {id:'missing',repository:'acme/missing'}];
  const rows = inventory(list, (repo,read) => {
    if (repo.endsWith('/missing')) throw Error('unavailable');
    return read(app, 'a'.repeat(40));
  });
  assert.equal(rows[0].status,'ready');
  assert.equal(rows[1].status,'unavailable');
  assert.throws(() => inventory([{id:'bad',repository:'-other/anything'}],()=>{}));
  assert.throws(() => inventory([list[0],list[0]],()=>{}));
});
