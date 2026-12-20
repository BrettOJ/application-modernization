# Registry, GitOps and operations

## Configure access once

Use separate GitHub repositories for the toolkit, application and private GitOps state. Start with a GitOps repository that has a default branch and README. The sample callers assume GitHub.com and GitHub-hosted Ubuntu runners. The cluster pulls changes via Flux and never exposes a Kubernetes credential to CI.

| Location | Configuration |
| --- | --- |
| Application repository variables | `DOCKERHUB_NAMESPACE` is the Hub user or organization. `DOCKERHUB_USERNAME` is the login. `GITOPS_REPOSITORY` is `owner/repo`. Keep `AUTO_PUBLISH` unset during the pilot. |
| Application environment `modernization-publish` | Store `DOCKERHUB_TOKEN` with the minimum required repository access. Omit the login and token for public vendor images. Use a read-only credential for private vendor images. |
| Application environment `modernization-gitops` | Set `GITOPS_TOKEN` for the selected GitOps repository only. |
| GitOps environment `modernization-cloud` | Set a separate `GITOPS_TOKEN`. Restrict cloud approvals to platform operators. |

For the starter, a fine-grained GitHub token needs Contents read/write and Pull requests read/write on the GitOps repository. Give it no workflows or administration access. At scale, mint short-lived GitHub App installation tokens. The default [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token) is scoped to the calling repository.

Protect all deployment environments and allow the default branch only. Store secrets in those environments. The [reusable workflow caller](../examples/application-workflow.yml) must also pass `DOCKERHUB_TOKEN` and `GITOPS_TOKEN` by name, even when the secrets exist only in those environments. Keep preview calls free of secrets. See [GitHub's reusable workflow guidance](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows). Require code-owner approval on workflow and GitOps changes, stale-review dismissal and passing application tests. Prevent direct pushes and bypasses on the GitOps default branch. Tokens that can write a repository can propose changes across its paths. Separate trust domains into different repositories or use a central broker when that is unacceptable.

Create a **private** Docker Hub repository named `<namespace>/<name>` before the first build. Check that policy permits uploading this app and that a mistyped name cannot create a public repository. Use a dedicated push identity scoped to the allowed repositories. Keep registry pull credentials separate and read-only. Exclude secrets and proprietary artifacts from the build context. Retain previous digests for rollback.

## Connect Flux

The default assumes one independent cluster per target, each running Flux with a `helm.toolkit.fluxcd.io/v2` HelmRelease CRD. A `GitRepository` named `flux-system` in namespace `flux-system` must read the complete GitOps repository default branch. Its artifact must include `artifacts/`. Do not point a Kustomization at the repository root.

| Target | Path watched by Flux | Generated chart and immutable record |
| --- | --- | --- |
| Local | `./clusters/local` | `artifacts/local/<name>/` |
| Cloud | `./clusters/cloud` | `artifacts/cloud/<name>/` |

For a fresh Flux bootstrap, select the corresponding cluster path. For existing Flux or Azure Arc, configure the equivalent Git source and Kustomization on each cluster, using read-only Git access. Check the actual names and namespace using the following commands against each context.

```bash
kubectl get gitrepositories.source.toolkit.fluxcd.io -A
kubectl get kustomizations.kustomize.toolkit.fluxcd.io -A
kubectl get crd helmreleases.helm.toolkit.fluxcd.io
```

If the source has a different name, set `sourceName` and `sourceNamespace` in the target settings. Ensure no Kustomization namespace override moves the HelmRelease away from its source. Place generated releases under `clusters/<target>/apps/`. Flux can auto-discover YAML under a sync path that has no root kustomization.yaml. If you maintain an explicit kustomization.yaml, add each generated release to its resources list, or use a dedicated Flux Kustomization watching the apps directory with auto-discovery. The sample [Flux sync definition](../examples/gitops/sync-local.yaml) is for a pre-existing source. Install it from your existing bootstrap path only when no other Kustomization already manages these releases. For cloud change its name and path. A missing directory is expected until the first release is committed.

By default Helm installs into `app-<name>`. For least privilege, pre-create the target namespace, a reconciling service account in the source namespace and scoped role bindings for Helm storage and managed resources. Set `serviceAccountName` in the settings to enable impersonation and disable namespace creation. Pre-create any registry or application secrets in the target namespace. Use a secret controller or an approved out-of-band process. Never commit secret values.

Settings live in `settings/local/<name>.json` and `settings/cloud/<name>.json`. See the [cloud example](../examples/gitops/settings/cloud/sample-orders.json). Only copy settings you need. The default has one replica and no secret references. Resource overrides use millicores and Mi. Settings are read at generation time, so rerun the relevant workflow after a change. The default service is internal. Add your Gateway API or Istio routes, TLS, NetworkPolicy, monitoring and autoscaling separately.

**Restricted clusters** need an approved pull path. If direct access to Docker Hub is blocked, use an approved pull-through mirror or implement a verified registry-copy step to ACR with target digest validation and update the generated image reference before use. The starter does not implement ACR mirroring. Test both node architectures and registry reachability.

## Release and observe

1. Run **Application modernization** on the application default branch with publishing selected. For automatic releases after merges, set the application repository variable `AUTO_PUBLISH=true`. Keep the default branch protected.
2. Source builds publish `docker.io/<namespace>/<name>:sha-<commit>` using Buildx with SBOM and provenance. Each requested architecture is pulled and scanned by digest for fixable high and critical vulnerabilities. A failure can leave the image in Docker Hub but stops the GitOps proposal. Quarantine or remove rejected candidates under the registry retention policy. The build tag is informational. Deployment always uses an immutable digest.
3. Review the GitOps pull request. Check the source revision, image digest, resources, architecture and chart diff. Close superseded proposals. Merge the intended version. Flux reads the Git-hosted chart with `reconcileStrategy: Revision`. It can repackage charts on other repository commits, so partition large fleets at appropriate boundaries.
4. Check the rollout on local. Replace the example name and port as needed.

```bash
flux get helmreleases -A
kubectl -n flux-system describe helmrelease app-sample-orders
kubectl -n app-sample-orders rollout status deployment/sample-orders --timeout=20m
kubectl -n app-sample-orders get deployment sample-orders -o jsonpath='{.spec.template.spec.containers[0].image}'
kubectl -n app-sample-orders port-forward service/sample-orders 8080:8080
```

In another terminal run `curl --fail http://127.0.0.1:8080/ready`. Test a real transaction, dependency connectivity and shutdown. Use the digest from the deployment's image reference. A multi-architecture registry index can differ from the child image ID shown by a node.

## Promote and roll back

Copy [cloud-workflow.yml](../examples/cloud-workflow.yml) to `.github/workflows/promote.yml` in the GitOps repository and pin the toolkit commit. Run **Promote a verified application to cloud** on its default branch. Enter the application name and the complete `sha256:…` digest from local. The workflow requires that digest to match the current local record. It copies the chart snapshot without a rebuild, reads cloud settings and opens a cloud pull request.

Review the record's source commit and chart as well as the digest. Promotion checks Git state only. The operator confirms the health of the running local deployment. Do not hand-edit generated snapshots. Rerun the source workflow for chart changes. Reconcile and verify cloud in the same way as local.

For rollback, revert the affected GitOps merge by pull request, including the release, record and chart together. Confirm the previous image remains available and the database schema is compatible. Reverting an initial install can uninstall the service when pruning is enabled. Helm remediation can roll back a failed upgrade, but Git must also return to the intended state.

## References

[GitHub deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments) · [Trivy image scanning](https://trivy.dev/docs/latest/references/configuration/cli/trivy_image/) · [Flux Kustomizations](https://fluxcd.io/flux/components/kustomize/kustomizations/) · [Flux HelmRelease permissions](https://fluxcd.io/flux/components/helm/helmreleases/#service-account-reference)
