# Assess the portfolio and onboard a service

## 1. Run the inventory in a private repository

Copy [catalog.json](../examples/catalog.json) into the root of a private repository. Each row is one independently deployable service. Use multiple rows for a monorepo. Use a small descriptor-only directory for a vendor product. No vendor binaries are needed.

Copy [portfolio-workflow.yml](../examples/portfolio-workflow.yml) to `.github/workflows/portfolio.yml` in that private repository. Replace the placeholder with the toolkit's reviewed commit SHA. Create the `modernization-inventory` environment and restrict it to the default branch. Set `INVENTORY_READ_TOKEN` to a token with Contents read access only to the repositories in scope. Keep the catalog and report private.

Run **Assess portfolio** from the default branch. The workflow shallow-clones up to 100 catalog entries sequentially per batch and retains the reports for seven days. It records the source revision and finding categories. It does not execute source code. Split large catalogs if the run approaches the 60-minute timeout.

| Result | Decision |
| --- | --- |
| `ready` | The descriptor and recipe checks pass. Confirm application tests and operational requirements. |
| `preview` | A candidate can be generated. Review the command, port and deployment model. |
| `review-required` | Resolve the listed blockers or move to an approved custom deployment path. |
| `unavailable` | Correct access or the service path. The workflow reports the other entries and fails the inventory run. |

The scanner checks supported source and configuration file types, skips common build directories and stops recursive sampling at configured limits of 1,000 files, 8 MiB or 12 levels. Large files and skipped subtrees can hide dependencies. It reports signals such as loopback bindings, state, background tasks, credential-like settings and Windows APIs. It never sends source to a model. Treat all findings as leads for the application owner.

## 2. Preview in the application repository

Copy [application-workflow.yml](../examples/application-workflow.yml) to `.github/workflows/modernize.yml` in the application repository. Pin the same toolkit revision and adjust `main` if needed. Set `directory` to the build context, for example `src/orders`. Run **Application modernization** with publishing off, or open an application pull request.

The report appears in the run summary. Download the assessment artifact for generated files. Existing Dockerfiles stay in their source repository and are never overwritten. A release generates the recipe again in a clean runner checkout at the selected application commit. Keep `out` outside the application build context when using the CLI locally.

For monorepos, give each matrix job a unique artifact name.

```yaml
jobs:
  modernize:
    strategy:
      fail-fast: false
      matrix:
        include:
          - { directory: src/orders, name: orders }
          - { directory: src/catalog, name: catalog }
    uses: BrettOJ/application-modernization/.github/workflows/modernize.yml@REPLACE_WITH_PLATFORM_COMMIT_SHA
    with:
      directory: ${{ matrix.directory }}
      artifact: ${{ matrix.name }}
      publish: false
```

## 3. Establish the application contract

Place `modernize.json` at the root of each build context. Start with `reviewed` set to false.

```json
{
  "name": "orders-api",
  "type": "source",
  "reviewed": false,
  "port": 8080,
  "healthPath": "/ready",
  "platforms": ["linux/amd64", "linux/arm64"]
}
```

Select only architectures you build and test. For a local ARM64 cluster and x86 cloud nodes, keep both. Release names must be unique across the fleet and match the lowercase DNS rules in the assessor. Ports must range from 1024 to 65535. Set `healthPath` for an HTTP readiness endpoint or omit it for TCP. A TCP startup probe gives the service five minutes to listen.

For a Node.js service that starts directly, set `"command": ["node", "server.cjs"]` or use `/usr/local/bin/node` as the executable. The builder uses npm to install, build and prune. The Debian runtime contains Node and the application with its production dependencies, without the global npm or Yarn installation. Use this path only when the service does not invoke package managers at runtime. If it needs start scripts, omit the command to keep `npm start`. Other explicit launchers retain the Node base image. Verify native dependencies on every target architecture.

For generated recipes, an optional `command` is a JSON argument array, for example `["gunicorn","--bind","0.0.0.0:8080","app:app"]`. Install the server as a dependency. Shell expansions are not performed. Never include credentials in the command, descriptors, Dockerfiles or Git. The generated UID and group are 10001. A reviewed Dockerfile or vendor image may specify a different positive `uid` used for both.

Use `"type": "dockerfile"` with a root Dockerfile and reviewed .dockerignore for unsupported builds. Dockerfile-specific ignores take precedence. Review all ignore files, build scripts, native libraries and private dependency handling. The generator appends conservative exclusions for source builds. Use a separate approved workflow for private feeds that require build secrets.

For COTS, start with the [vendor descriptor](../examples/vendor/modernize.json). Replace the example image with a real repository and digest. Obtain vendor approval for use and scanning before setting `vendorApproved` and `reviewed` to true. Prefer a dedicated descriptor repository to avoid including licensed files. The vendor path never builds or republishes the image. Public vendor registries and authenticated Docker Hub are the supported paths. Other private registries require a scoped login step.

The [installer example](../examples/installer/modernize.json) intentionally stops. Review vendor support, unattended installation, license binding, OS requirements, upgrade and rollback. If container packaging is authorized and tested, supply a reviewed Dockerfile and verify redistribution rights before uploading to a registry.

## 4. Release checklist

- Verify production command, CPU architecture, external bind address, emptyDir usage, graceful shutdown and resource sizing.
- Identify database migrations, file writes, scheduled work and process-local sessions. Test two replicas and a rolling update before scaling.
- Confirm DNS, certificates, proxies, downstream endpoints, identity and secrets. Ensure readiness reflects ability to serve traffic.
- Check the Docker build context for sensitive material and run repository secret scanning. A matching pattern is advisory unless marked as a blocker.
- Require application tests and review before allowing publishing from the default branch. Only then set `reviewed` to true and follow [operations](operations.md).
