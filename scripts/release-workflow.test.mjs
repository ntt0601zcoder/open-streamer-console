// @vitest-environment node
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the workflows' text holds GitHub's ${{ }} expressions.
// The shape of the release workflows (R-RL4, R-RL12): triggers, permissions,
// which job may write, publish's condition and its two modes, pinned
// actions, no tag trigger, and the called CI's concurrency group. The files
// are read as text: no YAML parser is in deps.allow. These tests see only
// this tree; an older commit's tag-triggered release.yml is out of their
// reach (R-RL13).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name) => readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8');
const rel = read('release.yml');
const gate = read('release-gate.yml');
const ci = read('ci.yml');

// job(text, name): the lines of one job, from "  <name>:" to the next line
// that starts with two spaces and a letter. A missing job throws, so no
// assertion on it can pass for want of text.
function job(text, name) {
  const lines = text.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  if (start < 0) throw new Error(`no job ${name}`);
  let end = start + 1;
  while (end < lines.length && !/^ {2}[A-Za-z]/.test(lines[end])) end++;
  return lines.slice(start, end).join('\n');
}

describe('job()', () => {
  it('stops at the next job and throws on a missing one', () => {
    const t = 'jobs:\n  a:\n    x: 1\n  # c\n  b:\n    y: 2\n';
    expect(job(t, 'a')).toBe('  a:\n    x: 1\n  # c');
    expect(job(t, 'b')).toBe('  b:\n    y: 2\n');
    expect(() => job(t, 'c')).toThrow('no job c');
  });
});

describe('release.yml', () => {
  it('runs on a push to release and by hand, never on a tag', () => {
    expect(rel).toMatch(/^on:\n {2}push:\n {4}branches: \[release\]\n {2}workflow_dispatch:\n/m);
    expect(rel).not.toMatch(/^\s+tags:/m);
  });
  it('is read-only except publish', () => {
    expect(rel).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect(rel.match(/contents: write/g)).toHaveLength(1);
    expect(job(rel, 'publish')).toMatch(/permissions:\n {6}contents: write\n/);
  });
  it('never cancels a release', () => {
    expect(rel).toContain(
      "concurrency:\n  group: ${{ github.event_name == 'push' && 'release' || 'rehearsal' }}\n  cancel-in-progress: false\n",
    );
  });
  it('publishes only for a push to release, and checks when plan has nothing to do', () => {
    expect(job(rel, 'publish')).toContain(
      "if: ${{ !cancelled() && github.event_name == 'push' && github.ref == 'refs/heads/release' && needs.plan.result == 'success' && (needs.plan.outputs.todo != 'true' || needs.build.result == 'success') }}",
    );
    expect(job(rel, 'publish')).toContain('RELEASE_TODO: ${{ needs.plan.outputs.todo }}');
    expect(job(rel, 'publish')).toMatch(
      /- if: needs\.plan\.outputs\.todo == 'true'\n\s+uses: actions\/download-artifact@/,
    );
    expect(job(rel, 'rehearse')).toContain("if: github.event_name == 'workflow_dispatch'");
    expect(job(rel, 'rehearse')).toContain('RELEASE_DRY_RUN: "1"');
    expect(job(rel, 'rehearse')).not.toContain('contents: write');
  });
  it('publish builds nothing and runs one script', () => {
    const p = job(rel, 'publish');
    expect(p.match(/^\s+run: /gm)).toHaveLength(1);
    expect(p).toContain('run: sh scripts/release/publish.sh "$RUNNER_TEMP/release"');
    expect(p).toContain('sparse-checkout: scripts/release');
    expect(p).not.toMatch(/setup-go|setup-node|npm |go build/);
  });
  it('never keeps the token in a checkout', () => {
    const checkouts = rel.match(/uses: actions\/checkout@/g).length;
    expect(rel.match(/persist-credentials: false/g)).toHaveLength(checkouts);
  });
  it('skips the build when plan says there is nothing to do', () => {
    expect(job(rel, 'ci')).toContain("if: needs.plan.outputs.todo == 'true'");
    expect(job(rel, 'build')).toContain('needs: [plan, ci]');
    expect(job(rel, 'rehearse')).not.toContain('RELEASE_TODO');
  });
});

// Beyond the plan's rows: the wiring between the jobs and the scripts.
describe('release.yml wiring', () => {
  it('plan reads the whole history and runs plan.sh in the mode of the event', () => {
    const p = job(rel, 'plan');
    expect(p).toContain('fetch-depth: 0');
    expect(p).toContain("MODE: ${{ github.event_name == 'push' && 'release' || 'rehearse' }}");
    expect(p).toContain(
      'if [ "$MODE" = release ]; then\n            sh scripts/release/plan.sh >> "$GITHUB_OUTPUT"\n          else\n            sh scripts/release/plan.sh --rehearse >> "$GITHUB_OUTPUT"\n',
    );
    expect(p).toContain('tag: ${{ steps.plan.outputs.tag }}');
    expect(p).toContain('todo: ${{ steps.plan.outputs.todo }}');
  });
  it('build packs the site ci uploaded and uploads release, which publish and rehearse download', () => {
    const b = job(rel, 'build');
    expect(ci).toMatch(/uses: actions\/upload-artifact@\S+ # \S+\n\s+with:\n\s+name: site\n\s+path: site\/\n/);
    expect(b).toMatch(/uses: actions\/download-artifact@\S+ # \S+\n\s+with:\n\s+name: site\n\s+path: site\/\n/);
    expect(b).toContain('TAG: ${{ needs.plan.outputs.tag }}');
    expect(b).toContain('run: sh scripts/release/build.sh "$TAG" "$RUNNER_TEMP/release"');
    expect(b).toMatch(/name: release\n\s+path: \$\{\{ runner\.temp \}\}\/release\n\s+if-no-files-found: error\n/);
    for (const name of ['publish', 'rehearse']) {
      const j = job(rel, name);
      expect(j).toContain('needs: [plan, build]');
      expect(j).toMatch(/uses: actions\/download-artifact@\S+ # \S+\n\s+with:\n\s+name: release\n/);
      expect(j).toContain('path: ${{ runner.temp }}/release');
      expect(j).toContain('TAG: ${{ needs.plan.outputs.tag }}');
      expect(j).toContain('GH_REPO: ${{ github.repository }}');
      expect(j).toContain('run: sh scripts/release/publish.sh "$RUNNER_TEMP/release"');
    }
  });
  it('gives the token only to the two steps that call gh, never as a secret', () => {
    expect(rel.match(/GH_TOKEN: \$\{\{ github\.token \}\}/g)).toHaveLength(2);
    expect(rel.match(/GH_TOKEN/g)).toHaveLength(2);
    expect(job(rel, 'publish')).toContain('GH_TOKEN: ${{ github.token }}');
    expect(job(rel, 'rehearse')).toContain('GH_TOKEN: ${{ github.token }}');
    expect(rel + gate).not.toMatch(/secrets\.|GITHUB_TOKEN|set -x/);
  });
  it('has no expression inside a run script', () => {
    // A run block is the "run:" line and the lines indented deeper than it.
    for (const text of [rel, gate]) {
      const lines = text.split('\n');
      lines.forEach((l, i) => {
        const m = /^(\s+)(- )?run:/.exec(l);
        if (!m) return;
        const indent = m[1].length + (m[2] ? 2 : 0);
        expect(l).not.toContain('${{');
        for (let k = i + 1; k < lines.length && (lines[k] === '' || /^\s*/.exec(lines[k])[0].length > indent); k++) {
          expect(lines[k]).not.toContain('${{');
        }
      });
    }
  });
});

describe('release-gate.yml', () => {
  it('runs plan.sh --pr on the whole history', () => {
    const g = job(gate, 'release-gate');
    expect(g).toContain('fetch-depth: 0');
    expect(g).toContain('persist-credentials: false');
    expect(g).toContain('RELEASE_PR_HEAD_REPO: ${{ github.event.pull_request.head.repo.full_name }}');
    expect(g).toContain('run: sh scripts/release/plan.sh --pr');
    expect(gate).toMatch(/^permissions:\n {2}contents: read\n/m);
    expect(gate).not.toMatch(/contents: write|GH_TOKEN|pull_request_target/);
  });
  it('runs on pull requests into release only, as release-gate', () => {
    expect(gate).toMatch(/^on:\n {2}pull_request:\n {4}branches: \[release\]\n/m);
    expect(gate).toMatch(/^ {2}release-gate:\n/m);
  });
  it('passes the source through env, never inside a script', () => {
    expect(gate).toContain('RELEASE_PR_HEAD_REF: ${{ github.head_ref }}');
    expect(
      gate
        .split('\n')
        .filter((l) => /^\s+run:/.test(l))
        .join('\n'),
    ).not.toContain('${{');
  });
});

describe('both', () => {
  it('pin every action by commit', () => {
    for (const m of (rel + gate).matchAll(/uses: (\S+)/g)) {
      if (!m[1].startsWith('./')) expect(m[1]).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40}$/);
    }
  });
  it('know no release candidate', () => {
    expect(rel + gate).not.toMatch(/-rc|prerelease=|check-tag|ref_name/);
  });
});

describe('ci.yml', () => {
  it('has a group of its own per caller and event', () => {
    expect(ci).toContain(
      'concurrency:\n  group: ci-${{ github.workflow }}-${{ github.event_name }}-${{ github.ref }}\n  cancel-in-progress: true\n',
    );
  });
  it('is no longer described as called on a tag', () => {
    expect(ci).not.toMatch(/on a tag/);
  });
});
