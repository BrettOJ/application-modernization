'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {probe} = require('../scripts/check-pilot.cjs');
const response = data => ({ok:true, json:async () => data});
const docker = {IMAGE_REPOSITORY:'demo/sample', DOCKERHUB_USERNAME:'builder', DOCKERHUB_TOKEN:'fixture'};
const gitops = {GITHUB_REPOSITORY_OWNER:'demo', GITOPS_REPOSITORY:'demo/application-gitops', GITOPS_TOKEN:'fixture'};

test('Hub probe authenticates only to Hub and checks write access without pushing', async () => {
  const calls = [];
  const info = {namespace:'demo',name:'sample',permissions:{write:true},is_private:true};
  const request = async (url, options) => {
    calls.push([url,options.method]);
    assert.equal(options.redirect,'error');
    if (url.endsWith('/auth/token')) {
      assert.deepEqual(JSON.parse(options.body), {identifier:'builder',secret:'fixture'});
      return response({access_token:'short-lived'});
    }
    assert.equal(options.headers.Authorization,'Bearer short-lived');
    return response(info);
  };
  assert.match(await probe('docker',docker,request), /private/);
  assert.deepEqual(calls, [['https://hub.docker.com/v2/auth/token','POST'],
    ['https://hub.docker.com/v2/namespaces/demo/repositories/sample','GET']]);
  info.permissions.write = false;
  await assert.rejects(probe('docker',docker,request), /write permission/);
  await assert.rejects(probe('docker',docker,async () => ({ok:false,status:404})), /HTTP 404/);
});

test('missing credentials and malformed targets fail before a request', async () => {
  const request = () => assert.fail('unexpected request');
  await assert.rejects(probe('docker',{...docker,DOCKERHUB_TOKEN:''},request), /Set DOCKERHUB/);
  await assert.rejects(probe('docker',{...docker,IMAGE_REPOSITORY:'foo/s:latest'},request), /namespace/);
  await assert.rejects(probe('gitops',{...gitops,GITOPS_REPOSITORY:'demo/other'},request), /GITOPS_TOKEN/);
  await assert.rejects(probe('gitops',{...gitops,GITOPS_TOKEN:''},request), /GITOPS_TOKEN/);
});

test('GitOps probe checks the account, sample settings and PR endpoint with GET only', async () => {
  const info = {default_branch:'main',permissions:{push:true}};
  const cfg = {sourceName:'application-gitops',sourceNamespace:'flux-system',pullSecret:'registry-read'};
  const calls = [];
  const request = async (url,opts) => {
    assert.equal(opts.method,'GET');
    assert.equal(opts.headers.Authorization,'Bearer fixture');
    assert.equal(opts.redirect,'error');
    assert.ok(url.startsWith('https://api.github.com/repos/demo/application-gitops'));
    calls.push(url);
    return response(url.includes('/contents/') ? cfg : url.includes('/pulls?') ? [] : info);
  };
  assert.match(await probe('gitops',gitops,request), /readable/);
  assert.equal(calls.length,3);
  cfg.pullSecret = '';
  await assert.rejects(probe('gitops',gitops,request), /Merge/);
  info.permissions.push = false;
  await assert.rejects(probe('gitops',gitops,request), /account write/);
});
