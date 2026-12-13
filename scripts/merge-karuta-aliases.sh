#!/usr/bin/env bash
set -euo pipefail

[[ "$GITHUB_ACTIONS" == true && "$GITHUB_REF" == refs/heads/main ]]
[[ "$PR_NUMBER" =~ ^[1-9][0-9]*$ && "$EXPECTED_BASE" =~ ^[a-f0-9]{40}$ && "$EXPECTED_TREE" =~ ^[a-f0-9]{40}$ ]]
repo="repos/$GITHUB_REPOSITORY"
pr="$repo/pulls/$PR_NUMBER"

# Compare Git objects without checking out or executing anything from the PR.
head=$(gh api "$pr" | jq -er --arg repo "$GITHUB_REPOSITORY" --arg base "$EXPECTED_BASE" '
  select(.state == "open" and .draft == false and .base.ref == "main" and .base.sha == $base
    and .head.repo.full_name == $repo and .head.ref == "standards/karuta-aliases"
    and .user.type == "Bot" and .user.login == "github-actions[bot]" and .changed_files == 1)
  | .head.sha')
[[ "$head" =~ ^[a-f0-9]{40}$ ]]
gh api "$pr/files" | jq -e 'length == 1 and .[0].status == "modified" and .[0].filename == "catalog/karuta-aliases.json"'
[[ "$(gh api "$repo/git/commits/$head" --jq '.tree.sha')" == "$EXPECTED_TREE" ]]

gh api --method PUT "$pr/merge" -f sha="$head" -f merge_method=squash | jq -e '.merged == true'
# A GITHUB_TOKEN merge does not fire the Pages push workflow.
gh workflow run pages.yml --ref main
