#!/usr/bin/env bash
# Run the merge gate with a fake gh CLI. No requests or credentials required.
set -euo pipefail
export GITHUB_ACTIONS=true GITHUB_REF=refs/heads/main GITHUB_REPOSITORY=owner/repo
export PR_NUMBER=42 EXPECTED_BASE=$(printf 'a%.0s' {1..40}) EXPECTED_TREE=$(printf 'b%.0s' {1..40})
export head_sha=$(printf 'c%.0s' {1..40})
gh() {
  case "$1 $2" in
    "api repos/owner/repo/pulls/42")
      jq -n --arg user "${author:-github-actions[bot]}" --arg base "${base_sha:-$EXPECTED_BASE}" \
        --arg sha "$head_sha" --arg repo "${source_repo:-owner/repo}" \
        '{state:"open", draft:false, user:{type:"Bot",login:$user}, base:{ref:"main",sha:$base},
          head:{ref:"standards/karuta-aliases",repo:{full_name:$repo},sha:$sha}, changed_files:1}' ;;
    "api repos/owner/repo/pulls/42/files")
      jq -n --arg path "${file:-catalog/karuta-aliases.json}" '[{filename:$path,status:"modified"}]' ;;
    "api repos/owner/repo/git/commits/$head_sha") echo "${tree:-$EXPECTED_TREE}" ;;
    "api --method")
      [[ "$*" == "api --method PUT repos/owner/repo/pulls/42/merge -f sha=$head_sha -f merge_method=squash" ]] || return 1
      echo "merge" >&2
      echo '{"merged":true}' ;;
    "workflow run") echo "$*" >&2 ;;
    *) return 1 ;;
  esac
}
export -f gh
gate=scripts/merge-karuta-aliases.sh
[[ "$(bash "$gate" 2>&1 >/dev/null)" == $'merge\nworkflow run pages.yml --ref main' ]]
for change in author=human source_repo=fork/repo base_sha=stale tree=mismatch file=site/app.js GITHUB_REF=refs/heads/test; do
  if output=$(env "$change" bash "$gate" 2>&1 >/dev/null); then
    echo "Unexpected acceptance of $change"
    exit 1
  fi
  [[ "$output" != *merge* && "$output" != *workflow* ]]
done
echo 'Karuta merge checks passed'
