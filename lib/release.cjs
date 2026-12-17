'use strict';

const {appPattern, imagePattern, safePath, isObject} = require('./assess.cjs');
const digestPattern = /^sha256:[a-f0-9]{64}$/;
const shaPattern = /^[a-f0-9]{40}$/;
const sourcePattern = /^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9_.-]+$/;
const idPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const check = (condition, reason) => { if (!condition) throw new Error(reason); };
const json = obj => JSON.stringify(obj, null, 2) + '\n';

// Only fixed keys are emitted. Strings and arrays are JSON-quoted YAML scalars/flows.
function yaml(data, pad = '') {
  return Object.entries(data).map(([key,value]) =>
    pad + key + ':' + (isObject(value) ? '\n' + yaml(value, pad + '  ')
      : ' ' + JSON.stringify(value) + '\n')).join('');
}

function makeRecord(plan,image,repository,commit,tooling) {
  check(isObject(plan) && typeof plan.name === 'string' && appPattern.test(plan.name), 'Invalid app ID');
  check(typeof image === 'string' && imagePattern.test(image), 'An immutable image reference is required');
  check(sourcePattern.test(repository) && shaPattern.test(commit) && shaPattern.test(tooling), 'Missing source or tooling provenance');
  check(Number.isInteger(plan.port) && plan.port >= 1024 && plan.port <= 65535 &&
    Number.isInteger(plan.uid) && plan.uid > 0 && plan.uid <= 2147483647, 'Check port and uid');
  check(plan.healthPath === null || safePath(plan.healthPath), 'Invalid health path');
  check(Array.isArray(plan.platforms) && plan.platforms.length && plan.platforms.every(p => ['linux/arm64','linux/amd64'].includes(p)), 'Invalid platforms');
  check(['source','dockerfile','vendor-image'].includes(plan.type), 'Review-only runtime');
  if (plan.type === 'vendor-image') check(plan.image === image, 'Vendor digest changed');
  return {name:plan.name, type:plan.type, image, port:plan.port, uid:plan.uid, healthPath:plan.healthPath,
    platforms: plan.platforms, repository, commit, tooling};
}

function promoted(record,name,expectedDigest) {
  check(record.name === name && appPattern.test(name), 'Application mismatch');
  check(digestPattern.test(expectedDigest) && record.image.split('@')[1] === expectedDigest, 'Local image has changed. Recheck the digest.');
  return makeRecord(record, record.image, record.repository, record.commit, record.tooling);
}

function settings(obj = {}) {
  const names = ['pullSecret','envSecret','sourceName','sourceNamespace','serviceAccountName'];
  const sizes = ['cpuRequest','cpuLimit','memoryRequest','memoryLimit'];
  check(isObject(obj) && Object.keys(obj).every(k => [...names,...sizes,'replicas'].includes(k)), 'Unknown environment setting');
  for (const k of names) if (k in obj) check(typeof obj[k] === 'string' && idPattern.test(obj[k]), 'Invalid ' + k);
  if ('replicas' in obj) check(Number.isInteger(obj.replicas) && obj.replicas >= 1 && obj.replicas <= 100, 'Invalid replica count');
  for (const k of sizes) if (k in obj) check(typeof obj[k] === 'string' &&
    (k.startsWith('cpu') ? /^[1-9]\d*m$/ : /^[1-9]\d*Mi$/).test(obj[k]), 'Use millicores and Mi for resources');
  const out = {replicas:1, pullSecret:'', envSecret:'', sourceName:'flux-system', sourceNamespace:'flux-system',
    cpuRequest:'100m',cpuLimit:'1000m',memoryRequest:'128Mi',memoryLimit:'512Mi',...obj};
  for (const k of ['cpu','memory']) check(parseInt(out[k + 'Request'],10) <= parseInt(out[k + 'Limit'],10), 'Request exceeds limit');
  return out;
}

function chart(record,templates) {
  return {
    'Chart.yaml': yaml({apiVersion:'v2', name:record.name, description:'Stateless TCP or HTTP service',
      type:'application',version:'0.1.0',appVersion:record.commit.slice(0,12)}),
    'values.yaml': yaml({image:record.image, port:record.port, healthPath:record.healthPath || '',
      uid:record.uid, architectures:record.platforms.map(p => p.split('/')[1]),
      replicas:1, pullSecret:'', envSecret:'',
      resources:{requests:{cpu:'100m',memory:'128Mi'},limits:{cpu:'1000m',memory:'512Mi'}}}),
    'templates/deployment.yaml':templates['deployment.yaml'],
    'templates/service.yaml':templates['service.yaml']
  };
}

function release(record,target,overrides = {}) {
  check(['local','cloud'].includes(target),'Unknown environment');
  const cfg = settings(overrides);
  const name = record.name;
  const path = 'artifacts/' + target + '/' + name;
  const values = {image:record.image, replicas:cfg.replicas, pullSecret:cfg.pullSecret, envSecret:cfg.envSecret,
    resources:{requests:{cpu:cfg.cpuRequest,memory:cfg.memoryRequest},limits:{cpu:cfg.cpuLimit,memory:cfg.memoryLimit}}};
  const manifest = {
    apiVersion:'helm.toolkit.fluxcd.io/v2', kind:'HelmRelease',
    metadata:{name:'app-' + name, namespace:cfg.sourceNamespace,
      annotations:{'app.kubernetes.io/managed-by':'application-modernization',
        'modernization.example/source':record.repository,'modernization.example/revision':record.commit}},
    spec:{
      interval:'10m', timeout:'20m', releaseName:name, targetNamespace:'app-' + name,
      ...(cfg.serviceAccountName ? {serviceAccountName:cfg.serviceAccountName} : {}),
      chart:{spec:{chart:'./' + path + '/chart', sourceRef:{kind:'GitRepository',name:cfg.sourceName},
        reconcileStrategy:'Revision', interval:'5m'}},
      install:{createNamespace:!cfg.serviceAccountName,remediation:{retries:2}},
      upgrade:{cleanupOnFail:true,remediation:{retries:2,strategy:'rollback'}},
      values
    }
  };
  return {path, file:'clusters/' + target + '/apps/' + name + '.yaml', manifest};
}

module.exports = {chart, release, makeRecord, promoted, settings, json, yaml, check, digestPattern};
