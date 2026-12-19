# Application modernization with GitHub Actions and Flux

Start with an inventory. Pick one stateless service, review its generated Dockerfile and test it on a local cluster. Promote the same image digest and Helm chart to cloud after the smoke test passes.

This repository holds reusable GitHub.com workflows and templates. Keep application code, the portfolio catalog and actual deployment state in their own repositories. All example data is synthetic. No cluster credentials belong in GitHub Actions.

Use the [Jetson pilot guide](docs/jetson-pilot.md) to test the [sample service](examples/service) on AMD64 and ARM64, check credentials and request a reviewed local release.

## What runs where

| Repository | Trigger | Result |
| --- | --- | --- |
| Private catalog | Run **Assess portfolio** | A Markdown summary and JSON report across selected repositories |
| Application | Pull request or manual preview | A static assessment and, for supported inputs, a Dockerfile or reviewed image plan, Helm chart and Flux HelmRelease preview |
| Application | Approved manual release or opted-in default-branch push | Docker Hub push for source builds, image verification and a pull request against the local GitOps path |
| Private GitOps | Merge the local change | Local Flux reconciles the release |
| Private GitOps | Run **Promote a verified application to cloud** | A second pull request copies the selected digest and chart, applying cloud settings |
| Private GitOps | Merge the cloud change | Cloud Flux reconciles that release |

### First dry run

With Node.js 24, run from the repository root. The CLI uses built-in modules only.

```powershell
node --test test/core.test.cjs test/integration.test.cjs
node bin/modernize.cjs assess examples/service . out
Get-Content out/assessment.md
Get-Content out/Dockerfile
Get-Content out/preview/clusters/local/apps/sample-orders.yaml
```

The sample is a tiny HTTP server listening on port 8080. The preview uses a placeholder digest for source builds. Never sync the preview directory. On Linux with Bash, Helm, Docker Buildx and ARM64 emulation installed, run `bash scripts/smoke.sh` to build, render and check `/ready` without a registry push. The test workflow runs that check and calls the reusable preview workflow.

### Pick a workload path

| Input | Automation | What the owner checks |
| --- | --- | --- |
| ASP.NET Core | Single Web SDK project targeting net8.0 or net10.0 | Target support, assembly name and project references |
| Node.js | npm lockfile, start script or explicit command, optional build | Version, start command, dependencies and bind address |
| Python | Python 3.12, requirements.txt and explicit command or one entry file | Production server, native libraries and bind address |
| Java | Single Spring Boot executable JAR, Maven, Java 17 or 21 | Packaging, startup, JVM memory and test dependencies |
| Existing Dockerfile | Preserve the recipe and require an ignore file | Linux compatibility, approved base images, non-root UID and build context |
| Vendor image | Require vendor approval and immutable digest, then verify directly | License, vendor support, registry access, ports, UID and CPU architecture |
| Installer only or unsupported | Flag for manual engineering review | Supported packaging, unattended installation, licensing, OS and persistence |

The chart targets a single stateless Linux service with an internal ClusterIP and one unprivileged TCP port. Databases, shared disks, scheduled jobs, desktop applications, host-bound licenses and Windows services need a different deployment plan. Keep a vendor-supported VM option available. Use an official chart or operator where the product requires one.

## Set up the automation

1. Put this toolkit in a GitHub repository. Review the test workflow before merging. Pin references in the example callers to the full 40-character commit SHA of a reviewed version. Replace `BrettOJ/application-modernization` if hosted elsewhere.
2. Start with the private [portfolio and application guide](docs/onboarding.md). No Docker Hub account is needed for inventory or preview.
3. Configure [the registry, GitOps repository and Flux](docs/operations.md) before requesting a release. Protect the default branches, workflows and deployment environments.
4. Pilot one local app, check its behavior, then promote it. Repeat with one approved vendor image. Introduce automatic publishing by application after those checks.

The public toolkit checkout uses [the reusable job's own repository and SHA](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#job-context). GitHub Enterprise Server needs a checkout adaptation. A private toolkit in a different repository also needs separate read access for the platform checkout.

## Boundaries

Assessment uses bounded file inspection, regular expressions and manifest checks. It cannot establish runtime compatibility, legal rights, data durability or security. Source services still need their own tests and required branch checks. A successful deployment proposal confirms that the chart rendered and that the selected image passed the configured scanner. Verify the running workload in the target cluster after merge.

Build recipes pin runtime lines. For reproducible enterprise builds, maintain approved base image digests and locked dependencies. The generated CI workflow uses full action SHAs. Review dependency updates regularly.

[Reusable workflows](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows) · [Docker build attestations](https://docs.docker.com/build/ci/github-actions/attestations/) · [Flux HelmRelease](https://fluxcd.io/flux/components/helm/helmreleases/) · [Flux Git chart revisions](https://fluxcd.io/flux/components/source/helmcharts/#reconcile-strategy)
