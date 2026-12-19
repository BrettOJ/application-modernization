'use strict';

// Validate each credential in its own environment. Never log requests, responses or headers.
const {dockerHubRepository} = require('../bin/modernize.cjs');
const {check} = require('../lib/release.cjs');

async function probe(service, env, request = fetch) {
  async function read(url, headers, body) {
    const res = await request(url, {method: body ? 'POST' : 'GET', headers,
      body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(15000)});
    check(res.ok, service + ' returned HTTP ' + res.status + '. Check the repository, token and permissions.');
    return res.json();
  }

  if (service === 'docker') {
    const {DOCKERHUB_USERNAME: identifier, DOCKERHUB_TOKEN: secret, IMAGE_REPOSITORY: image} = env;
    check(identifier && secret && image, 'Set DOCKERHUB_USERNAME, DOCKERHUB_TOKEN and SAMPLE_ORDERS_IMAGE');
    dockerHubRepository('sample-orders', '', image);
    const [namespace, name] = image.split('/');
    const base = 'https://hub.docker.com/v2/';
    const auth = await read(base + 'auth/token', {'Content-Type':'application/json'}, {identifier, secret});
    check(auth.access_token, 'Docker Hub authentication failed');
    const info = await read(base + 'namespaces/' + namespace + '/repositories/' + name,
      {Authorization: 'Bearer ' + auth.access_token});
    check(info.namespace === namespace && info.name === name && info.permissions?.write === true,
      'Expected an existing Docker Hub repository with write permission');
    check(info.is_private === true || info.is_private === false, 'Check the Docker Hub repository visibility');
    return 'Docker Hub reports write access. Repository visibility is ' + (info.is_private ? 'private.' : 'public.');
  }

  check(service === 'gitops', 'Use docker or gitops');
  const {GITOPS_REPOSITORY: repo, GITOPS_TOKEN: token, GITHUB_REPOSITORY_OWNER: owner} = env;
  check(token && owner && repo === owner + '/application-gitops' && /^[a-zA-Z0-9-]+$/.test(owner),
    'Check GITOPS_TOKEN and GITOPS_REPOSITORY for the pilot');
  const base = 'https://api.github.com/repos/' + repo;
  const headers = {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json'};
  const info = await read(base, headers);
  check(info.default_branch === 'main' && !info.archived && info.permissions?.push === true,
    'Check the GitOps default branch and account write access');
  const setting = await read(base + '/contents/settings/local/sample-orders.json?ref=main',
    {...headers, Accept: 'application/vnd.github.raw+json'});
  check(setting.sourceName === 'application-gitops' && setting.sourceNamespace === 'flux-system' &&
    setting.pullSecret === 'registry-read', 'Merge the reviewed Jetson settings in application-gitops first');
  await read(base + '/pulls?per_page=1', headers);
  return 'GitOps account has push access. Local settings and pull requests are readable.';
}

if (require.main === module) {
  probe(process.argv[2], process.env).then(message => console.log(message)).catch(error => {
    // Avoid raw error details from HTTP clients and parsers.
    const safe = /^(Set |Check |Expected |Merge |Docker Hub authentication|(?:docker|gitops) returned HTTP )/;
    console.error(error.constructor === Error && safe.test(error.message) ? error.message :
      'Access check failed. Check repository settings, credentials and network access.');
    process.exitCode = 1;
  });
}

module.exports = {probe};
