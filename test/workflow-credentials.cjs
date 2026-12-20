'use strict';

// The hosted Ubuntu runner includes yq. Inspect workflow definitions, never live credentials.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const read = path => JSON.parse(execFileSync('yq', ['-o=json', '.', path], {encoding: 'utf8'}));
const pilot = read('.github/workflows/sample-orders.yml').jobs;
const template = read('examples/application-workflow.yml').jobs;
const reusable = read('.github/workflows/modernize.yml');
const {access, package: build, gitops} = reusable.jobs;
const mappings = {
  DOCKERHUB_TOKEN: '${{ secrets.DOCKERHUB_TOKEN }}',
  GITOPS_TOKEN: '${{ secrets.GITOPS_TOKEN }}'
};

for (const caller of [pilot.release, template.modernize]) {
  assert.deepEqual(caller.secrets, mappings, 'Pass both credentials by name only on the release call');
}
for (const preview of [pilot.preview, template.preview, read('.github/workflows/test.yml').jobs.preview]) {
  assert.equal(preview.secrets, undefined, 'Preview must not forward secrets');
}
for (const key of Object.keys(mappings)) {
  assert.equal(reusable.on.workflow_call.secrets[key].required, false, 'Allow credential-free previews');
}

assert.equal(pilot.release.with.check_pilot_access, true);
assert.equal(pilot.release.with.publish, "${{ inputs.mode == 'publish' }}");
assert.equal(build.environment, 'modernization-publish');
assert.equal(gitops.environment, 'modernization-gitops');
assert.deepEqual(access.strategy.matrix.environment, [build.environment, gitops.environment]);
assert.equal(access.environment, '${{ matrix.environment }}');
assert.ok(build.needs.includes('access'));
assert.match(build.if, /inputs\.publish/);
assert.match(build.if, /needs\.access\.result == 'success'/);
assert.equal(gitops.needs, 'package');

const login = job => job.steps.find(step => step.uses?.startsWith('docker/login-action@'));
assert.equal(login(access).uses, login(build).uses);
assert.deepEqual(login(access).with, login(build).with);
assert.equal(login(build).with.password, mappings.DOCKERHUB_TOKEN);
assert.equal(access.steps.some(step => step.with?.push), false);
assert.ok(access.steps.some(step => step.env?.GITOPS_TOKEN === mappings.GITOPS_TOKEN));
assert.ok(gitops.steps.some(step => step.env?.GH_TOKEN === mappings.GITOPS_TOKEN));
