#!/usr/bin/env bash
# Runs the build steps in build/QUEUE.txt through OpenCode, one at a time.
# Start from the repo root on your own machine:   bash build/run.sh
# Stop after the current step:                    touch build/STOP
# Steer the next step:                            write notes into build/STEER.md
set -u

MODEL="${MODEL:-nexus-fireworks/auto}"      # the id OpenCode shows under /models
STEP_TIMEOUT="${STEP_TIMEOUT:-2700}"        # seconds per agent run
QUEUE="build/QUEUE.txt"
PROTECTED="AGENTS.md docs build/README.md build/QUEUE.txt build/run.sh build/WP1-sim-core.md build/WP2-scenario.md build/WP3-search.md build/WP4-server.md build/WP5-client.md build/WP6-deploy.md build/WP7-extras.md"

[ -f "$QUEUE" ] || { echo "run from the repo root"; exit 1; }
mkdir -p build/logs build/.done build/steer-log

if [ ! -d .git ]; then
  git init -q && git add -A && git commit -qm "Planning docs and WP1 step 1 skeleton" || exit 1
fi

agent() {   # $1 = prompt, $2 = log file
  timeout "$STEP_TIMEOUT" opencode run -m "$MODEL" "$1" </dev/null 2>&1 | tee -a "$2"
}

prompt_for() {   # $1 = brief file, $2 = step number
  cat <<EOF
Read AGENTS.md, docs/README.md and build/$1.
Do step $2 of that brief and nothing else.
Read the sections of docs/04-domain-model.md and docs/08-code-controllers.md that the step names before writing code.
Write tests first where the step lists acceptance tests.
Run \`npm run check\` until it is green.
Append an entry to BUILD_LOG.md.
Then stop and report: files changed, tests added, anything in the spec that was unclear.
EOF
}

while read -r brief step <&3; do
  [ -z "${brief:-}" ] && continue
  case "$brief" in \#*) continue ;; esac

  if [ "$brief" = "PAUSE" ]; then
    mark="build/.done/pause-$step"
    [ -e "$mark" ] && continue
    touch "$mark"
    echo "== PAUSE ($step). Review, then run this script again to continue."
    exit 0
  fi

  id="${brief%.md}-step$step"
  [ -e "build/.done/$id" ] && continue
  [ -e build/STOP ] && { echo "== build/STOP found, stopping."; exit 0; }

  # commit anything the humans or the reviewer changed since the last step
  git add -A && git commit -qm "Reviewer and manual changes before $id" 2>/dev/null

  ts="$(date +%Y%m%d-%H%M%S)"
  log="build/logs/$id-$ts.log"
  p="$(prompt_for "$brief" "$step")"
  if [ -s build/STEER.md ]; then
    p="$p

Reviewer notes. Apply these first:
$(cat build/STEER.md)"
    mv build/STEER.md "build/steer-log/$id-$ts.md"
  fi

  echo "== $id started $(date)" | tee -a "$log"
  agent "$p" "$log"

  # the agent may not edit the spec or the briefs
  if [ -n "$(git status --porcelain -- $PROTECTED)" ]; then
    echo "== reverting agent edits to protected files" | tee -a "$log"
    git checkout -- $PROTECTED
  fi

  check="build/logs/$id-$ts.check.log"
  if ! npm run check >"$check" 2>&1; then
    echo "== check failed, one repair attempt" | tee -a "$log"
    fix="npm run check fails after step $step of build/$brief. Fix the code so that it passes.
Do not delete or weaken tests. Do not change docs/ or build/. Do not start the next step.
Last lines of the output:
$(tail -n 80 "$check")"
    agent "$fix" "$log"
    [ -n "$(git status --porcelain -- $PROTECTED)" ] && git checkout -- $PROTECTED
    if ! npm run check >"$check" 2>&1; then
      { echo "# Blocked at $id ($(date))"; echo; echo '```'; tail -n 80 "$check"; echo '```'; } > build/BLOCKED.md
      echo "== BLOCKED at $id. See build/BLOCKED.md"
      exit 1
    fi
  fi

  git add -A && git commit -qm "$brief step $step"
  touch "build/.done/$id"
  rm -f build/BLOCKED.md
  echo "== $id done $(date)" | tee -a "$log"
done 3< "$QUEUE"

echo "== queue finished"
