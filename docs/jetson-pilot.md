# First run on a Jetson cluster

The public [sample-orders service](../examples/service) serves `/ready` on port 8080. Its release name stays `sample-orders` even when the Docker Hub repository has a different name. The [manual workflow](../.github/workflows/sample-orders.yml) uses the copy of the reusable workflow at the same commit.

## 1. Review the build and the GitOps settings

Merge the reviewed toolkit and [application-gitops](https://github.com/BrettOJ/application-gitops) preparation changes. Check the toolkit test log for both `Ready on linux/amd64` and `Ready on linux/arm64`. The ARM64 test uses QEMU. Check **Scan both local sample images before publication** for passing Trivy results on both platforms. These tests never push images. The sample uses CPU only. Test GPU workloads separately on the device. Select **Actions → Sample orders pilot → Run workflow → main → preview**. Inspect the generated Dockerfile, ignore file, Helm chart and HelmRelease in `sample-orders-preview`. The placeholder image must never be deployed.

## 2. Configure access in application-modernization

Check [Actions variables](https://github.com/BrettOJ/application-modernization/settings/variables/actions). Pre-create the intended Docker Hub repository and verify its visibility. A public image and release PR expose the built sample, repository name and digest. Use this pilot only with the public example. Keep internal code, inventories and deployment state private.

| Repository variable | Meaning |
| --- | --- |
| `SAMPLE_ORDERS_IMAGE` | Exact Docker Hub `namespace/repository`, no registry, tag or digest |
| `DOCKERHUB_USERNAME` | Docker Hub login with write access, which can differ from the namespace |
| `GITOPS_REPOSITORY` | `BrettOJ/application-gitops` |

In [Environments](https://github.com/BrettOJ/application-modernization/settings/environments), check or create the following environments. For each choose **Selected branches and tags**, add just one **Branch** rule for `main` and remove no existing protections. Resolve conflicting rules with the repository owner. Protect main and require a reviewer for publishing where appropriate. The preflight and release jobs may each require approval. Store each secret only in its named environment. Both `check-access` and `publish` use the same reusable workflow call, which passes the two secret names explicitly. The preview call passes none.

| Environment | Secret | Minimum access |
| --- | --- | --- |
| `modernization-publish` | `DOCKERHUB_TOKEN` | [Docker Hub token](https://app.docker.com/settings/personal-access-tokens) with Read and Write for publishing. Omit Delete. |
| `modernization-gitops` | `GITOPS_TOKEN` | [Fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) for `application-gitops` only, Contents and Pull requests read/write. Omit workflow and admin access. |

Set each secret in its environment or run the following from a reviewed checkout in an authenticated PowerShell terminal with GitHub CLI. The first command creates missing environments with a main-only branch rule and checks both. Omit `-CreateEnvironments` to inspect existing settings without changes. Existing environments with conflicting or unverifiable restrictions stop the script before any tokens are entered. The second command prompts privately for both values and sets or replaces them. Never pass tokens on the command line or in chat.

```powershell
./scripts/configure-pilot.ps1 -CreateEnvironments
./scripts/configure-pilot.ps1 -SetSecrets
```

The public pilot uses read-only `contents: read` for its own checkout. For a real inventory, first make the [catalog](https://github.com/BrettOJ/application-catalog) private, protect its main branch and review the repository list. Run `./scripts/configure-pilot.ps1 -Inventory -SetSecrets` for its `INVENTORY_READ_TOKEN` repository secret. Select only approved application repositories, with Contents read-only. Use **Assess portfolio → catalog** and check for unavailable entries. Keep this token separate from both publishing credentials and the cluster's read-only Git token.

## 3. Verify access and connect Flux

Run **Sample orders pilot → main → check-access**. Both jobs must pass. The publishing job checks repository visibility and reported write permission, then signs in with the same Docker login action used to publish. The other verifies GitHub account access, the main branch settings and pull request reads. Neither writes to the target repositories. Actual token write scopes and branch rules are exercised on the first publish.

Follow the [Jetson connection guide](https://github.com/BrettOJ/application-gitops/blob/main/docs/jetson.md) from the machine with the Jetson context. Leave the local application Kustomization suspended. Never upload a kubeconfig to GitHub Actions.

If a previous run failed with `Password required` after a successful access check, start a **new** `check-access` run on the updated `main`. Re-running a failed job uses the original workflow revision. Confirm **Test Docker login without pushing an image** and the GitOps check both pass, then start a new `publish` run. Keep any internal source and images out of public repositories.

## 4. Publish only when ready

Select **Sample orders pilot → main → publish** once. This pushes a single multi-platform image tagged `sha-<commit>`, verifies both platforms, scans each and then proposes a local GitOps PR using the image index digest. A failed scan leaves the rejected candidate in Docker Hub and blocks GitOps. After a fix merges, start a fresh `publish` run on the updated `main`. Verify the new tag and index digest in the proposed PR and leave the rejected digest out of GitOps. No workflow merges the PR, resumes Flux or promotes to cloud.

Inspect the digest, both architectures, chart, `registry-read` pull secret reference and local HelmRelease in the proposed PR. Follow the Jetson guide to roll out and test only after review. Keep `AUTO_PUBLISH` unset. Other callers can use the optional `image_repository` input or keep `DOCKERHUB_NAMESPACE/<app-name>`.
