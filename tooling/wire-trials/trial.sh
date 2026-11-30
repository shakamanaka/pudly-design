#!/bin/zsh
# usage: trial.sh <arm-dir> <n>  — runs one production-equivalent Claude Haiku trial; writes <arm-dir>/stream-<n>.jsonl
A=$1; n=$2; W=$(mktemp -d)
cd $W && claude -p --output-format stream-json --verbose --include-partial-messages --json-schema "$(cat $A/schema.json)" --model ${MODEL:-claude-haiku-5-5} --effort ${EFFORT:-low} --no-session-persistence --tools '' --disallowedTools 'mcp__*' --permission-prompts none --safe-mode --restricted < $A/prompt.txt > $A/stream-$n.jsonl 2> $A/err-$n.txt
echo "$(date +%T) $A trial $n exit=$?" >> $A/done.txt
rm -rf $W
