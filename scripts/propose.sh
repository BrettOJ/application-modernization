#!/usr/bin/env bash
# Run from a fresh checkout of the protected GitOps default branch.
set -euo pipefail
: "$APP_NAME" "$TARGET" "$IMAGE" "$GITOPS_REPOSITORY" "$GH_TOKEN"
[[ "$APP_NAME" =~ ^[a-z][a-z0-9-]{0,39}$ && "$TARGET" =~ ^(local|cloud)$ ]]
[[ "$IMAGE" =~ @sha256:[a-f0-9]{64}$ ]]
[[ "$GITOPS_REPOSITORY" =~ ^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$ ]]
base=$(git branch --show-current)
test -n "$base"
branch="modernize/$TARGET/$APP_NAME/$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
git switch -c "$branch"
git add -- "artifacts/$TARGET/$APP_NAME" "clusters/$TARGET/apps/$APP_NAME.yaml"
if git diff --cached --quiet; then
  echo "The GitOps repository already contains this release." >> "$GITHUB_STEP_SUMMARY"
  exit 0
fi
git diff --cached --check
title="Deploy $APP_NAME to $TARGET"
git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit -m "$title" -m "$IMAGE"
gh auth setup-git --hostname github.com
git push origin "HEAD:refs/heads/$branch"
url=$(gh pr create --repo "$GITOPS_REPOSITORY" --base "$base" --head "$branch" \
  --title "$title" --body "Image: $IMAGE

Run: $GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID

Confirm the source, target, platform and digest. Check for newer pending releases before merging. Flux reconciles after merge.")
printf 'GitOps pull request — %s\n' "$url" >> "$GITHUB_STEP_SUMMARY"
echo "$url"
