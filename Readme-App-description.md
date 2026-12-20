# Application Modernisation Platform

## 1. Overview

The Application Modernisation Platform provides a standardised process for
assessing, containerising, securing and deploying applications to Kubernetes.

It supports internally developed applications and commercial off-the-shelf
(COTS) applications through reusable GitHub Actions workflows, Docker Hub,
Helm and Flux GitOps.

The initial deployment target is a local NVIDIA Jetson ARM64 Kubernetes
cluster, with provision for subsequent cloud Kubernetes deployments.

### Objectives

- Assess existing application repositories.
- Identify containerisation requirements and incompatibilities.
- Automatically generate Dockerfiles for supported applications.
- Support existing Dockerfiles and approved vendor images.
- Build AMD64 and ARM64 container images.
- Scan images for vulnerabilities.
- Publish container images to Docker Hub.
- Automatically generate Helm charts and HelmReleases.
- Deploy applications through Flux GitOps.
- Promote verified releases between environments.
- Maintain an auditable deployment history.

## 2. Platform architecture

```mermaid
flowchart TD
    A["Application catalog"] --> B["Portfolio assessment"]
    B --> C["Assessment reports"]
    C --> D["Application owner review"]

    D --> E["Application repository"]
    E --> F["GitHub Actions"]
    F --> G["Source assessment"]

    G --> H["Generated Dockerfile"]
    G --> I["Existing Dockerfile"]
    G --> J["Approved vendor image"]

    H --> K["Docker Buildx"]
    I --> K
    K --> L["Docker Hub"]

    L --> M["Platform verification and Trivy"]
    J --> M

    M --> N["Helm chart generation"]
    N --> O["HelmRelease generation"]
    O --> P["GitOps pull request"]

    P --> Q["Review and merge"]
    Q --> R["Flux reconciliation"]
    R --> S["Local Kubernetes"]

    S --> T["Approved cloud promotion"]
    T --> U["Cloud GitOps change"]
    U --> V["Cloud Kubernetes"]
```

GitHub Actions handles assessment, packaging and release preparation.
Flux runs inside Kubernetes and retrieves the approved desired state
from GitHub.

GitHub Actions requires no direct access to the Kubernetes API.

## 3. GitHub repositories

| Repository | Responsibility |
| --- | --- |
| [application-modernization](https://github.com/BrettOJ/application-modernization) | Central automation toolkit, reusable workflows, image recipes, Helm templates and testing |
| [application-catalog](https://github.com/BrettOJ/application-catalog) | Application inventory and portfolio assessment |
| [application-gitops](https://github.com/BrettOJ/application-gitops) | Kubernetes desired state, Helm charts, HelmReleases and environment configuration |

Application source code should remain in its respective application
repository.

The three platform repositories currently contain public demonstration
material. Internal inventories, confidential deployment configuration and
proprietary application code should use approved private repositories.

## 4. Application catalog

The application catalog maintains the list of applications selected for
modernisation.

### Configuration

The inventory is defined in `catalog.json`.

```json
[
  {
    "id": "sample-orders",
    "repository": "BrettOJ/application-modernization",
    "directory": "examples/service"
  },
  {
    "id": "vendor-portal",
    "repository": "BrettOJ/application-modernization",
    "directory": "examples/vendor"
  },
  {
    "id": "legacy-erp",
    "repository": "BrettOJ/application-modernization",
    "directory": "examples/installer"
  }
]
```

| Property | Description |
| --- | --- |
| `id` | Unique application identifier |
| `repository` | GitHub owner and repository |
| `directory` | Relative service directory within the repository |

A single repository can contain multiple services, each with a separate
catalog entry.

The current implementation supports up to 100 entries per inventory run.

### Assessment workflow

[Assess portfolio](https://github.com/BrettOJ/application-catalog/actions/workflows/portfolio.yml)

The workflow supports two modes.

| Mode | Behaviour |
| --- | --- |
| `sample` | Assesses the three predefined public examples |
| `catalog` | Reads the private application catalog using authorised GitHub access |

The catalog mode requires a private repository.

### Assessment outputs

- `portfolio.md`
- `portfolio.json`

Both files are available through the `portfolio` GitHub Actions artifact,
retained for seven days.

The assessment records the source commit, detected runtime, blockers,
recommendations and assessment status.

## 5. Application assessment engine

The assessment engine performs static inspection without executing
application code or installing dependencies.

### Components

| Component | Responsibility |
| --- | --- |
| `bin/portfolio.cjs` | Portfolio inventory and repository cloning |
| `bin/modernize.cjs` | Individual application assessment and release commands |
| `lib/inspect.cjs` | Source inspection and dependency detection |
| `lib/assess.cjs` | Application classification and eligibility rules |
| `lib/recipes.cjs` | Dockerfile generation |
| `lib/release.cjs` | Release records, Helm charts and HelmRelease generation |

### Assessment checks

- Application runtime and framework.
- Runtime version and dependency manifests.
- Existing Dockerfiles.
- Windows-specific dependencies.
- Local filesystem dependencies.
- Persistent data requirements.
- Database, messaging and cache dependencies.
- Localhost and network bindings.
- Background tasks and scheduled jobs.
- In-memory sessions.
- Potential credential files.
- Application startup commands.
- Container user identity.
- Supported CPU architectures.

The inspector samples up to 1,000 ordinary source files within an
8 MiB reading budget and a maximum directory depth of 12.

An assessment should be supplemented with application testing, secret
scanning and architecture review.

### Assessment results

| Status | Meaning |
| --- | --- |
| `ready` | Application satisfies the current packaging requirements |
| `preview` | A proposed configuration can be generated, pending review |
| `review-required` | One or more blockers require intervention |
| `unavailable` | Repository access or inspection failed |

A successful assessment does not automatically initiate publication.

## 6. Supported application types

| Type | Description | Current capability |
| --- | --- | --- |
| `source` | Internally developed source code | Automatic Dockerfile generation |
| `dockerfile` | Application with its own Dockerfile | Existing Dockerfile retained |
| `vendor-image` | Vendor-provided container image | Approved image digest verification |
| `installer` | Traditional installer-based application | Manual assessment required |

### Supported runtime recipes

| Runtime | Supported configuration |
| --- | --- |
| Node.js | Node 22 and 24 with npm lockfile |
| Python | Python 3.12 with requirements.txt |
| ASP.NET Core | Single Linux-compatible .NET 8 or .NET 10 web project |
| Java | Spring Boot Maven application using Java 17 or 21 |

Complex multi-project builds, Windows applications, traditional installers
and unsupported frameworks require a reviewed packaging solution.

### COTS applications

Before containerising commercial software, establish the following.

- Vendor permission to run the software in containers.
- Licensing and redistribution restrictions.
- Supported operating systems and architectures.
- Vendor-provided container availability.
- Unattended installation capability.
- Persistent storage requirements.
- Vendor support for Kubernetes.
- Permission to perform vulnerability scanning.

Approved vendor images are referenced directly by immutable digest.
The platform does not redistribute or rebuild vendor images automatically.

## 7. Application configuration

Each onboarded application should contain a `modernize.json` file in its
selected service directory.

### Example configuration

```json
{
  "name": "sample-orders",
  "type": "source",
  "reviewed": true,
  "port": 8080,
  "healthPath": "/ready",
  "command": ["node", "server.cjs"],
  "platforms": [
    "linux/amd64",
    "linux/arm64"
  ]
}
```

### Configuration properties

| Property | Description |
| --- | --- |
| `name` | Unique Kubernetes-compatible application name |
| `type` | Packaging classification |
| `reviewed` | Confirms that the application owner has reviewed the configuration |
| `port` | Container TCP port between 1024 and 65535 |
| `healthPath` | Optional HTTP readiness endpoint |
| `command` | Explicit source application startup command |
| `platforms` | Required container architectures |
| `uid` | Numeric non-root user identity |
| `image` | Immutable vendor image reference |
| `vendorApproved` | Confirms approval to use and scan the vendor image |

Generated source images use UID 10001.

The default architecture is `linux/amd64`. Applications targeting Jetson
must explicitly include `linux/arm64`.

## 8. Sample applications

All sample applications are located in the
[examples directory](https://github.com/BrettOJ/application-modernization/tree/main/examples).

| Application | Location | Expected assessment |
| --- | --- | --- |
| sample-orders | [examples/service](https://github.com/BrettOJ/application-modernization/tree/main/examples/service) | Ready |
| vendor-portal | [examples/vendor](https://github.com/BrettOJ/application-modernization/tree/main/examples/vendor) | Review required |
| legacy-erp | [examples/installer](https://github.com/BrettOJ/application-modernization/tree/main/examples/installer) | Review required |

### Sample orders

A lightweight Node.js HTTP service used to demonstrate the complete
containerisation process.

| Setting | Value |
| --- | --- |
| Runtime | Node.js 24 |
| Port | 8080 |
| Health endpoint | `/ready` |
| Architectures | AMD64 and ARM64 |
| Container UID | 10001 |
| Database | None |
| GPU requirement | None |

Expected health response.

```json
{
  "ready": true
}
```

The vendor and installer samples demonstrate assessment blockers and
contain no proprietary software.

## 9. GitHub Actions workflows

### Application modernisation repository

| Workflow | Purpose |
| --- | --- |
| `test.yml` | Toolkit validation, tests and multi-architecture smoke tests |
| `sample-orders.yml` | Manual pilot workflow |
| `modernize.yml` | Reusable assessment, packaging and release workflow |
| `portfolio.yml` | Reusable private inventory workflow |
| `promote.yml` | Reusable cloud promotion workflow |

### Application catalog repository

| Workflow | Purpose |
| --- | --- |
| `portfolio.yml` | Manual portfolio assessment |

### Application GitOps repository

| Workflow | Purpose |
| --- | --- |
| `preview.yml` | Validate local and cloud release generation without deployment |

### Pilot workflow modes

[Sample orders pilot](https://github.com/BrettOJ/application-modernization/actions/workflows/sample-orders.yml)

| Mode | Behaviour |
| --- | --- |
| `preview` | Generate assessment and proposed deployment files |
| `check-access` | Validate Docker Hub and GitOps credentials without publishing |
| `publish` | Build, publish, verify and propose a GitOps release |

The pilot workflow is manually initiated from the default branch for
credential checks and publication.

### Reusable workflow jobs

```mermaid
flowchart TD
    A["Assess application"] --> B{"Eligible for publication"}
    B -->|No| C["Assessment report"]
    B -->|Yes| D["Required access checks"]
    D --> E["Package application"]
    E --> F["Build and push image"]
    F --> G["Verify every architecture"]
    G --> H{"Security checks passed"}
    H -->|No| I["Block release"]
    H -->|Yes| J["Generate GitOps files"]
    J --> K["Validate Helm chart"]
    K --> L["Open release pull request"]
```

Approved vendor images bypass image building and proceed directly to
verification.

## 10. Dockerfile generation

The recipe engine creates multi-stage Dockerfiles for supported source
applications.

Generated Dockerfiles incorporate the following controls.

- Separate build and runtime stages.
- Non-root execution.
- Explicit startup commands.
- Production dependency installation.
- Architecture-compatible base images.
- Environment-based port configuration.
- Docker build context exclusions.

For the sample Node.js application, npm is used during the build stage
and the final runtime contains the Node binary and application dependencies
without global npm, npx or Yarn.

Existing Dockerfiles are retained and require a reviewed `.dockerignore`.

Generated Dockerfiles are produced in a disposable build checkout.
The process does not automatically commit them to application repositories.

## 11. Container image building and publishing

### Components

| Component | Purpose |
| --- | --- |
| Docker Buildx | Multi-platform container builds |
| QEMU | ARM64 emulation on AMD64 runners |
| Docker Hub | Container image storage |
| Trivy | Vulnerability scanning |
| SBOM | Software component inventory |
| Build provenance | Build origin and metadata |

### Pilot Docker Hub configuration

| Setting | Value |
| --- | --- |
| Registry | docker.io |
| Namespace | bojewell |
| Repository | sample |
| Image | docker.io/bojewell/sample |

### Image tagging

Generated images use a source commit tag.

```text
docker.io/bojewell/sample:sha-<git-commit>
```

Deployments use immutable image digests.

```text
docker.io/bojewell/sample@sha256:<digest>
```

The multi-architecture index references the architecture-specific images.

```mermaid
flowchart TD
    A["Docker image index"] --> B["Linux AMD64 manifest"]
    A --> C["Linux ARM64 manifest"]
    B --> D["AMD64 Kubernetes nodes"]
    C --> E["Jetson ARM64 nodes"]
```

The Kubernetes container runtime selects the appropriate image variant.

## 12. Security and vulnerability scanning

### Image verification

| Script | Responsibility |
| --- | --- |
| `scripts/check-pilot.cjs` | Validate registry and GitOps access |
| `scripts/verify-image.sh` | Verify image digest and requested architectures |
| `scripts/scan-image.sh` | Apply Trivy vulnerability policy |

The current Trivy policy blocks fixable HIGH and CRITICAL vulnerabilities.

```bash
trivy image \
  --scanners vuln \
  --severity HIGH,CRITICAL \
  --ignore-unfixed \
  --exit-code 1 \
  --timeout 10m \
  "$IMAGE"
```

Each requested architecture must pass verification.

Registry publication occurs before the final remote verification.
An image can therefore exist in Docker Hub while remaining ineligible
for deployment.

When verification fails, the GitOps release job is blocked.

## 13. GitHub permissions and credentials

### Repository variables

| Variable | Pilot value |
| --- | --- |
| `DOCKERHUB_USERNAME` | `bojewell` |
| `SAMPLE_ORDERS_IMAGE` | `bojewell/sample` |
| `GITOPS_REPOSITORY` | `BrettOJ/application-gitops` |
| `DOCKERHUB_NAMESPACE` | Namespace for generic application builds |
| `AUTO_PUBLISH` | Leave unset during initial onboarding |

### GitHub Actions environments

| Environment | Secret | Required access |
| --- | --- | --- |
| `modernization-publish` | `DOCKERHUB_TOKEN` | Docker Hub Read and Write |
| `modernization-gitops` | `GITOPS_TOKEN` | GitOps Contents and Pull requests read/write |
| `modernization-cloud` | Separate `GITOPS_TOKEN` | Approved cloud release proposals |

The installed private catalog workflow uses a repository secret named
`INVENTORY_READ_TOKEN` with read-only Contents access to selected
application repositories.

The optional reusable inventory workflow uses the
`modernization-inventory` environment.

### Security principles

- Restrict release environments to the default branch.
- Protect GitHub default branches independently.
- Require pull request reviews.
- Use separate publishing and image-pulling credentials.
- Scope GitHub tokens to the required repositories.
- Avoid administrative and workflow-write permissions.
- Never commit credentials to Git.
- Never store Kubernetes credentials in GitHub Actions.
- Rotate credentials periodically.

### Configuration helper

From the application-modernization repository, use PowerShell and an
authenticated GitHub CLI session.

Inspect the existing pilot configuration.

```powershell
./scripts/configure-pilot.ps1
```

Create missing pilot environments.

```powershell
./scripts/configure-pilot.ps1 -CreateEnvironments
```

Interactively set or replace the pilot secrets.

```powershell
./scripts/configure-pilot.ps1 -SetSecrets
```

Configure inventory credentials after making the catalog private.

```powershell
./scripts/configure-pilot.ps1 -Inventory -SetSecrets
```

## 14. Helm chart generation

The platform generates an application-specific Helm chart following
successful image verification.

### Source templates

| Template | Purpose |
| --- | --- |
| `chart/templates/deployment.yaml` | Kubernetes Deployment |
| `chart/templates/service.yaml` | Kubernetes ClusterIP Service |

### Generated files

| File | Purpose |
| --- | --- |
| `Chart.yaml` | Chart metadata and application version |
| `values.yaml` | Default application configuration |
| `templates/deployment.yaml` | Container workload configuration |
| `templates/service.yaml` | Internal network service |
| `record.json` | Release provenance and immutable image reference |

### Deployment defaults

| Setting | Default |
| --- | --- |
| Replicas | 1 |
| CPU request | 100m |
| CPU limit | 1000m |
| Memory request | 128Mi |
| Memory limit | 512Mi |
| Maximum unavailable | 0 |
| Maximum surge | 1 |
| Minimum ready seconds | 30 |
| Progress deadline | 900 seconds |
| Termination grace period | 60 seconds |
| Temporary storage | 256Mi |
| Run as non-root | Enabled |
| Privilege escalation | Disabled |
| Service account token mounting | Disabled |
| Linux capabilities | Drop all |
| Seccomp profile | RuntimeDefault |

The generated chart includes TCP startup probes and HTTP or TCP
readiness probes.

Node affinity restricts scheduling to the supported CPU architectures.

The default chart supports stateless services. Persistent storage,
external ingress, autoscaling, network policies and GPU configuration
require additional reviewed configuration.

## 15. GitOps repository structure

[Application GitOps repository](https://github.com/BrettOJ/application-gitops)

| Directory | Purpose |
| --- | --- |
| `bootstrap/` | Flux source and Kustomization definitions |
| `settings/local/` | Local Kubernetes configuration |
| `settings/cloud/` | Cloud Kubernetes configuration |
| `artifacts/local/` | Generated local charts and release records |
| `artifacts/cloud/` | Promoted cloud charts and release records |
| `clusters/local/apps/` | Local HelmReleases |
| `clusters/cloud/apps/` | Cloud HelmReleases |
| `scripts/` | Cluster preparation utilities |
| `tests/` | Offline Jetson preparation tests |

### Generated local release

The sample application produces the following paths after a successful
release proposal.

```text
artifacts/local/sample-orders/record.json
artifacts/local/sample-orders/chart/Chart.yaml
artifacts/local/sample-orders/chart/values.yaml
artifacts/local/sample-orders/chart/templates/deployment.yaml
artifacts/local/sample-orders/chart/templates/service.yaml
clusters/local/apps/sample-orders.yaml
```

The release proposal script creates a branch using the following naming
convention.

```text
modernize/<target>/<application>/<run-id>-<attempt>
```

The workflow opens a pull request for review.

An unchanged release produces no additional pull request.

## 16. Environment configuration

Environment-specific configuration is maintained independently of
application source code.

### Local environment

`settings/local/sample-orders.json`

```json
{
  "sourceName": "application-gitops",
  "sourceNamespace": "flux-system",
  "replicas": 1,
  "pullSecret": "registry-read"
}
```

### Cloud environment

`settings/cloud/sample-orders.json`

```json
{
  "sourceName": "application-gitops",
  "sourceNamespace": "flux-system",
  "replicas": 2
}
```

### Supported overrides

| Property | Purpose |
| --- | --- |
| `replicas` | Number of application replicas |
| `pullSecret` | Container registry pull secret |
| `envSecret` | Runtime application environment secret |
| `sourceName` | Flux GitRepository |
| `sourceNamespace` | Flux source namespace |
| `serviceAccountName` | Helm reconciliation identity |
| `cpuRequest` | Minimum CPU allocation |
| `cpuLimit` | Maximum CPU allocation |
| `memoryRequest` | Minimum memory allocation |
| `memoryLimit` | Maximum memory allocation |

Settings changes are incorporated when the release is generated again.

## 17. Flux GitOps

Flux continuously reconciles Kubernetes with the approved state held
in the GitOps repository.

### Flux components

| Component | Responsibility |
| --- | --- |
| source-controller | Retrieve Git revisions and package Helm charts |
| kustomize-controller | Reconcile Kubernetes manifests from the watched directory |
| helm-controller | Install and upgrade Helm releases |
| GitRepository | Define the Git source |
| Kustomization | Define the target directory and reconciliation behaviour |
| HelmChart | Represent the packaged chart artifact |
| HelmRelease | Define the required Helm deployment |

### Flux architecture

```mermaid
flowchart TD
    A["GitOps repository"] --> B["Source controller"]
    B --> C["GitRepository artifact"]
    C --> D["Kustomize controller"]
    D --> E["HelmRelease"]
    E --> F["Helm controller"]
    C --> G["HelmChart artifact"]
    G --> F
    F --> H["Deployment"]
    F --> I["Service"]
    H --> J["Application pods"]
    K["Docker Hub"] --> J
```

### Flux configuration

| Setting | Local | Cloud |
| --- | --- | --- |
| GitRepository | application-gitops | application-gitops |
| Namespace | flux-system | flux-system |
| Kustomization | application-releases-local | application-releases-cloud |
| Branch | main | main |
| Watched path | ./clusters/local/apps | ./clusters/cloud/apps |
| Reconciliation interval | 5 minutes | 5 minutes |
| Pruning | Enabled | Enabled |
| Initial state | Suspended | Suspended |

Both environments require separate cluster configuration.

### HelmRelease configuration

| Setting | Sample value |
| --- | --- |
| Resource name | app-sample-orders |
| Resource namespace | flux-system |
| Helm release name | sample-orders |
| Target namespace | app-sample-orders |
| Reconciliation interval | 10 minutes |
| Timeout | 20 minutes |
| Remediation retries | 2 |
| Chart reconciliation strategy | Revision |

Revision-based reconciliation permits chart changes to be detected
while the generated chart version remains unchanged.

## 18. Jetson Kubernetes deployment

### Prerequisites

- Existing Kubernetes cluster.
- At least one schedulable Linux ARM64 node.
- Existing Flux installation.
- Python 3.9 or later.
- kubectl and Flux CLI.
- GitHub connectivity.
- Docker Hub connectivity.
- Docker Hub read-only credentials.

### Step 1 — Verify the cluster

From the application-gitops repository, use the correct Jetson context.

```bash
kubectl config get-contexts

CTX='replace-with-jetson-context'

kubectl --context "$CTX" cluster-info

kubectl --context "$CTX" get nodes \
  -L kubernetes.io/arch
```

### Step 2 — Run the read-only preflight

```bash
python3 scripts/prepare-jetson.py \
  --context "$CTX"
```

The helper validates ARM64 node availability, Flux controllers,
required APIs and conflicting resources.

### Step 3 — Connect Flux

For the public GitOps repository, run the following after reviewing
the preflight results.

```bash
python3 scripts/prepare-jetson.py \
  --context "$CTX" \
  --connect \
  --public \
  --docker-user bojewell
```

This step creates missing resources and can prompt for a read-only
Docker Hub token.

For a private Git repository, replace `--public` with
`--github-user <github-login>`.

The helper leaves application reconciliation suspended.

### Step 4 — Verify the connection

```bash
kubectl --context "$CTX" -n flux-system \
  get gitrepository application-gitops

kubectl --context "$CTX" -n flux-system \
  get kustomization application-releases-local
```

Confirm that the source is Ready and application reconciliation
remains suspended.

### Step 5 — Approve the release

Before enabling reconciliation, confirm the following.

- Both container architectures passed verification.
- The GitOps release pull request was reviewed and merged.
- The image digest matches the verified image.
- The target namespace is correct.
- The registry pull secret exists.
- All manifests in the watched directory are approved.

### Step 6 — Enable reconciliation

Refresh the source and confirm the expected Git revision.

```bash
flux --context "$CTX" reconcile source git \
  application-gitops \
  -n flux-system
```

The following command activates a standalone pilot Kustomization
and starts deployment.

```bash
flux --context "$CTX" resume kustomization \
  application-releases-local \
  -n flux-system
```

If another GitOps configuration manages this Kustomization, update
its suspension setting through that configuration instead.

### Step 7 — Verify deployment

```bash
flux --context "$CTX" get helmreleases \
  -n flux-system

kubectl --context "$CTX" \
  -n app-sample-orders \
  rollout status deployment/sample-orders \
  --timeout=15m

kubectl --context "$CTX" \
  -n app-sample-orders \
  get pods -o wide
```

### Step 8 — Test the application

```bash
kubectl --context "$CTX" \
  -n app-sample-orders \
  port-forward svc/sample-orders 18080:8080
```

From another terminal, run the health check.

```bash
curl --fail http://127.0.0.1:18080/ready
```

Expected response.

```json
{"ready":true}
```

## 19. Cloud promotion

Cloud promotion reuses the verified local image digest and chart.

The promotion process follows these steps.

1. Successfully deploy and test the application locally.
2. Retrieve the approved image digest from the local release record.
3. Prepare cloud-specific settings and credentials.
4. Initiate the promotion workflow.
5. Validate the requested digest against the current local record.
6. Copy the existing chart and release record.
7. Apply cloud-specific environment settings.
8. Generate the cloud HelmRelease.
9. Open a cloud GitOps pull request.
10. Review, merge and reconcile the cloud deployment.

Cloud promotion does not rebuild the application image.

The cloud workflow template is available in
`examples/cloud-workflow.yml`.

A live cloud promotion requires installation of the caller workflow,
a reviewed toolkit commit reference, explicit secret configuration,
a separate cloud cluster and the appropriate Flux bootstrap.

## 20. Onboarding a new application

### Step 1 — Register the application

Add the application to the private catalog.

### Step 2 — Perform an assessment

Run the portfolio assessment and review all reported blockers.

### Step 3 — Configure the application

Add a reviewed `modernize.json` file to the service directory.

### Step 4 — Install the reusable workflow caller

Copy the following template into the application repository.

```text
examples/application-workflow.yml
```

Place it in the application's `.github/workflows/` directory.

Replace the toolkit commit placeholder with a reviewed full Git commit
SHA.

### Step 5 — Configure credentials

Configure Docker Hub access, GitOps permissions and protected GitHub
Actions environments.

### Step 6 — Configure target environments

Create the appropriate settings files.

```text
settings/local/<application>.json
settings/cloud/<application>.json
```

### Step 7 — Preview and test

Review the generated Dockerfile, Helm chart and HelmRelease.

Complete application-specific functional and integration testing.

### Step 8 — Publish and deploy

Run the approved publishing workflow, verify the security results,
review the generated GitOps pull request and validate the deployment.

## 21. Testing and validation

| Test component | Purpose |
| --- | --- |
| `test/core.test.cjs` | Assessment and generation rules |
| `test/integration.test.cjs` | End-to-end file generation and promotion |
| `test/pilot.test.cjs` | Registry and GitOps preflight checks |
| `test/configure-pilot.ps1` | GitHub environment configuration |
| `test/workflow-credentials.cjs` | Reusable workflow credential mappings |
| `test/verify-image.sh` | Image verification failure handling |
| `scripts/smoke.sh` | Multi-architecture container execution |
| `scripts/validate-chart.sh` | Helm linting and rendering |
| `tests/test_jetson.py` | Offline Kubernetes connection testing |

### Toolkit tests

```bash
node --test test/*.test.cjs

bash test/verify-image.sh

bash scripts/smoke.sh
```

The smoke test requires a configured Linux Docker environment,
Buildx, QEMU and Helm.

### GitOps helper tests

```bash
python3 -m unittest discover -s tests -v
```

### Local application assessment

From the application-modernization repository, run the following.

```bash
node bin/modernize.cjs assess examples/service . out
```

The output directory contains the assessment and proposed deployment
files.

Preview images use placeholder references and must never be deployed.

## 22. Troubleshooting

| Error | Recommended action |
| --- | --- |
| Password required | Check DOCKERHUB_TOKEN, environment access and reusable workflow secret mappings |
| Repository access denied | Check repository selection, token permissions and expiry |
| Cannot overwrite digest | Investigate sequential multi-platform pulls using the same index reference |
| Trivy vulnerability failure | Update the affected dependency or base image and rebuild |
| ImagePullBackOff | Check registry credentials, image digest and architecture |
| Exec format error | Verify the container supports the node architecture |
| HelmRelease not created | Check GitOps merge status, watched directory and Flux suspension |
| HelmRelease not Ready | Inspect the chart source, permissions, values and reconciliation events |
| Pod remains Pending | Review node affinity, taints and available resources |
| Readiness probe failure | Verify application binding, port, dependencies and health endpoint |
| Cloud digest mismatch | Revalidate the latest approved local release record |

### Inspect a multi-architecture image

```bash
docker buildx imagetools inspect \
  docker.io/bojewell/sample@sha256:<digest>
```

Confirm the presence of both Linux AMD64 and Linux ARM64 image
manifests.

For sequential pull conflicts, the recommended verifier improvement
is to use isolated runners or resolve and pull each architecture's
child manifest by digest.

Both security scans must remain mandatory.

### Flux diagnostics

```bash
flux get sources git -A

flux get kustomizations -A

flux get helmreleases -A
```

### Kubernetes diagnostics

```bash
kubectl -n app-sample-orders get pods -o wide

kubectl -n app-sample-orders get events \
  --sort-by=.metadata.creationTimestamp

kubectl -n app-sample-orders logs \
  deployment/sample-orders --tail=100
```

Confirm the active Kubernetes context before running diagnostic commands.

## 23. Rollback and recovery

The preferred rollback method is to revert the complete release change
in the GitOps repository.

1. Identify the last successful release.
2. Confirm the previous image digest is available.
3. Verify database and schema compatibility.
4. Revert the chart, release record and HelmRelease together.
5. Review and merge the rollback pull request.
6. Monitor Flux reconciliation.
7. Verify application health.

Suspending a Flux Kustomization leaves existing workloads in place.

Reverting the initial deployment can uninstall the application because
Flux pruning is enabled.

Local and cloud environments can be rolled back independently.

## 24. Platform maintenance

The application catalog and GitOps preview workflows reference specific
toolkit revisions.

| Consumer | Reviewed toolkit revision |
| --- | --- |
| Application modernisation pilot | 2cc78e4d |
| Application catalog | 218ea7d0 |
| GitOps preview | bc341131 |

When upgrading the toolkit, review and update the pinned references
in dependent repositories.

Re-run inventory, application preview, Helm validation and security
tests before adopting the updated version.

The reusable inventory and cloud workflow templates also require
explicit credential declarations and caller mappings before live use.

## 25. Future enhancements

The following capabilities are candidates for subsequent development.

- Additional runtime assessment and Dockerfile recipes.
- GitHub App authentication using short-lived credentials.
- Private registry support, including Azure Container Registry.
- Automated container signing and signature verification.
- Software bill of materials policy enforcement.
- Automated dependency remediation.
- Persistent storage configuration.
- Database migration workflows.
- Kubernetes Gateway API and Istio integration.
- Horizontal Pod Autoscaling.
- External Secrets integration.
- Prometheus and Grafana monitoring.
- Automated application regression testing.
- Progressive and canary deployment strategies.
- Application portfolio reporting dashboards.
- Native ARM64 build runners.
- GPU-enabled Jetson workload support.

## 26. References

### Project repositories

- https://github.com/BrettOJ/application-modernization
- https://github.com/BrettOJ/application-catalog
- https://github.com/BrettOJ/application-gitops

### Project documentation

- [Onboarding](https://github.com/BrettOJ/application-modernization/blob/main/docs/onboarding.md)
- [Operations](https://github.com/BrettOJ/application-modernization/blob/main/docs/operations.md)
- [Jetson pilot](https://github.com/BrettOJ/application-modernization/blob/main/docs/jetson-pilot.md)
- [Jetson cluster preparation](https://github.com/BrettOJ/application-gitops/blob/main/docs/jetson.md)

### Technology documentation

- [GitHub Actions](https://docs.github.com/en/actions)
- [Docker](https://docs.docker.com/)
- [Kubernetes](https://kubernetes.io/docs/)
- [Helm](https://helm.sh/docs/)
- [Flux](https://fluxcd.io/flux/)
- [Trivy](https://trivy.dev/)