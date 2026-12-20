'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {inspect, servicePath} = require('../lib/inspect.cjs');
const {appPattern} = require('../lib/assess.cjs');
const {check, chart, release, makeRecord, promoted, json, yaml} = require('../lib/release.cjs');
const env = process.env;
const read = p => fs.readFileSync(p,'utf8');
const parse = p => JSON.parse(read(p));
const out = (key,value) => {
  check(!/[\n\r]/.test(String(value)), 'Invalid multiline output');
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, key + '=' + value + '\n');
};

function save(file,content,exclusive = false) {
  fs.mkdirSync(path.dirname(file), {recursive:true});
  fs.writeFileSync(file,content, {flag:exclusive ? 'wx' : 'w'});
}

function templates() {
  return Object.fromEntries(['deployment.yaml','service.yaml'].map(f =>
    [f,read(path.join(__dirname,'../chart/templates',f))]));
}

function appName(name) {
  check(typeof name === 'string' && appPattern.test(name),'Invalid application name');
  return name;
}

function render(root,record,target,chartFiles,validation) {
  const name = appName(record.name);
  const settingFile = path.join(root,'settings',target,name + '.json');
  const cfg = fs.existsSync(settingFile) ? parse(settingFile) : {};
  const {path:dir,file,manifest} = release(record,target,cfg);
  const previous = path.join(root,dir,'record.json');
  check(!fs.existsSync(path.join(root,file)) || fs.existsSync(previous),'Existing release has no ownership record');
  if (fs.existsSync(previous)) check(parse(previous).repository === record.repository, 'Application name already belongs to another repository');
  for (const [rel,content] of Object.entries(chartFiles)) save(path.join(root,dir,'chart',rel),content);
  save(previous,json(record));
  save(path.join(root,file),yaml(manifest));
  save(path.join(validation,'overrides.json'),json(manifest.spec.values));
  out('chart',dir + '/chart');
  out('release',file);
  out('name',name);
  out('image',record.image);
}

function dockerHubRepository(name, namespace, override) {
  if (override) {
    check(override.length <= 255 && /^[a-z0-9][a-z0-9_-]{1,63}\/[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(override),
      'Set image_repository to a Docker Hub namespace/repository without a registry, tag or digest');
    return 'docker.io/' + override;
  }
  check(/^[a-z0-9][a-z0-9_-]{1,63}$/.test(namespace || ''),'Set DOCKERHUB_NAMESPACE');
  return 'docker.io/' + namespace + '/' + appName(name);
}

function evaluate(base,dir,output,forBuild) {
  const root = servicePath(base,dir);
  const {report,plan,recipe} = inspect(root);
  const summary = ['## Modernization assessment', '',
    '**' + report.status + '** · ' + report.runtime + (report.version ? ' ' + report.version : ''),
    '', 'Files sampled — ' + report.filesRead, '',
    ...report.blockers.map(s => '- **Blocked** — ' + s), ...report.notes.map(s => '- ' + s),''].join('\n');
  save(path.join(output,'assessment.json'),json(report));
  save(path.join(output,'assessment.md'),summary);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY,summary);
  console.log(summary);
  out('status',report.status);
  if (forBuild) check(report.status === 'ready','Release requires a reviewed, supported service.');
  if (!plan) return;
  if (recipe) {
    // Dockerfile-specific ignores take precedence. Retain user exclusions first.
    const custom = path.join(root,'.dockerignore');
    const ignore = (fs.existsSync(custom) ? read(custom) + '\n' : '') + recipe.ignore;
    save(path.join(output,'Dockerfile'),recipe.dockerfile);
    save(path.join(output,'Dockerfile.dockerignore'),ignore);
    if (forBuild) {
      save(path.join(root,'Dockerfile'),recipe.dockerfile,true);
      save(path.join(root,'Dockerfile.dockerignore'),ignore,true);
    }
  }
  const fake = '0'.repeat(40);
  const preview = makeRecord(plan,plan.image || 'example.invalid/preview/' + plan.name + '@sha256:' + '0'.repeat(64),
    'example/preview',fake,fake);
  render(path.join(output,'preview'),preview,'local',chart(preview,templates()),output);
  out('plan',JSON.stringify(plan));
  out('type',plan.type);
  out('platforms',plan.platforms.join(','));
  out('context',root);
  if (forBuild && plan.type !== 'vendor-image') {
    out('repository',dockerHubRepository(plan.name,env.DOCKERHUB_NAMESPACE,env.IMAGE_REPOSITORY));
  }
}

function stage(root,validation) {
  const plan = JSON.parse(env.PLAN);
  const record = makeRecord(plan,env.IMAGE,env.GITHUB_REPOSITORY,env.GITHUB_SHA,env.TOOL_SHA);
  render(root,record,'local',chart(record,templates()),validation);
}

function promote(root,validation) {
  const name = appName(env.APP_NAME);
  const local = path.join(root,'artifacts','local',name);
  const record = promoted(parse(path.join(local,'record.json')),name,env.EXPECTED_DIGEST);
  const files = {};
  for (const f of ['Chart.yaml','values.yaml','templates/deployment.yaml','templates/service.yaml'])
    files[f] = read(path.join(local,'chart',f));
  check(files['values.yaml'].includes('image: ' + JSON.stringify(record.image) + '\n'),'Local chart does not match release record');
  render(root,record,'cloud',files,validation);
}

// Refuse symlinks anywhere in managed paths before writing to the GitOps tree.
function checkTree(dir) {
  if (!fs.existsSync(dir)) return;
  for (const ent of fs.readdirSync(dir,{withFileTypes:true})) {
    check(!ent.isSymbolicLink(),'GitOps checkout contains a symlink');
    if (ent.isDirectory() && ent.name !== '.git') checkTree(path.join(dir,ent.name));
  }
}

function main([action,base,dir = '.',output = 'out']) {
  check(base,'Specify the application or GitOps repository root.');
  const root = path.resolve(base);
  if (['assess','prepare'].includes(action)) {
    evaluate(root,dir,output,action === 'prepare');
  } else if (['stage','promote'].includes(action)) {
    checkTree(root);
    (action === 'stage' ? stage : promote)(root,dir);
  } else throw new Error('Use assess, prepare, stage or promote.');
}

if (require.main === module) main(process.argv.slice(2));
module.exports = {main, dockerHubRepository};
