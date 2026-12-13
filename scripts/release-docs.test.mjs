// @vitest-environment node
// README "Releasing" and the changelog against the release scripts (R-RL15):
// every message the README quotes is one the scripts print, word for word,
// so a changed message fails here until the README follows it. The texts
// are read whitespace-collapsed, as Markdown renders them.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const readme = read('README.md');

// section(text, heading): from "## heading" to the next "## " heading.
function section(text, heading) {
  const start = text.indexOf(`\n## ${heading}\n`);
  if (start < 0) throw new Error(`no section ${heading}`);
  const end = text.indexOf('\n## ', start + 1);
  return text.slice(start, end < 0 ? text.length : end);
}

const releasing = flat(section(readme, 'Releasing'));
const ci = flat(readme.slice(readme.indexOf('\n### CI\n'), readme.indexOf('\n## Releasing\n')));

// Each message as the script writes it; the README writes the same text with
// vX.Y.Z for the version, vA.B.C for the highest tag and nnn for the status.
const MESSAGES = [
  ['publish.sh', 'GitHub refused the release (HTTP $status): nothing is published'],
  [
    'publish.sh',
    '$tag is tagged at this commit but has no release: it was withdrawn or tagged by hand; release the next PATCH',
  ],
  ['publish.sh', 'release has moved on from this commit: nothing is published'],
  ['publish.sh', 'a draft of $tag could not be deleted: nothing is published'],
  ['publish.sh', '$tag is already public: nothing to do'],
  ['publish.sh', '$tag was tagged when the run began and is not now: re-run all jobs'],
  ['plan.sh', '$v is already tagged at this commit: nothing to do'],
  ['plan.sh', 'the head of release is not a merge commit of main: merge the pull request with "Create a merge commit"'],
  ['plan.sh', "the pull request's source is not this repository's main"],
  ['plan.sh', 'the merged branch is not main'],
  ['plan.sh', 'release holds content that main does not'],
  ['plan.sh', '$v is already tagged: bump the version on main'],
  ['plan.sh', '$v is not above $top, the highest version tagged'],
  ['repo.sh', 'CHANGELOG.md has no section \\"## $1 (YYYY-MM-DD)\\"'],
  ['notes.sh', 'make console-sync VERSION=$tag SHA256='],
];

const asDoc = (msg) =>
  msg
    .replaceAll('\\"', '"')
    .replaceAll('$status', 'nnn')
    .replaceAll('$top', 'vA.B.C')
    .replace(/\$(tag|v|1)\b/g, 'vX.Y.Z');

describe('README "Releasing"', () => {
  it.each(MESSAGES)('quotes %s: %s', (script, msg) => {
    expect(read(`scripts/release/${script}`)).toContain(msg);
    // Quoted whole: the backtick opens the quote, with or without "release: ".
    const doc = asDoc(msg);
    expect([`\`${doc}`, `\`release: ${doc}`].some((q) => releasing.includes(q))).toBe(true);
  });

  it('gives the steps in order', () => {
    const steps = [
      'npm version X.Y.Z --no-git-tag-version',
      'rename `## Unreleased` to `## vX.Y.Z (YYYY-MM-DD)`',
      'OSV2_SERVER_DIR=../open-streamer npm run e2e:local',
      'from `main` into `release`, titled `Release vX.Y.Z`',
      '"Create a merge commit"',
      'as a pre-release with six files',
      'clear "Set as a pre-release", tick "Set as the latest release"',
      'make console-sync VERSION=vX.Y.Z SHA256=',
    ];
    const at = steps.map((s) => releasing.indexOf(s));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('says what never to do', () => {
    for (const s of [
      'Never push a `v*` tag by hand.',
      "`git tag -l 'v*'` against `git ls-remote --tags origin`",
      'Never click "Update branch"',
      'Do not draft a release by hand',
      'Never pass `--cleanup-tag`',
      '`[skip ci]`',
      'Do not re-run an old release run while another is queued',
    ]) {
      expect(releasing).toContain(s);
    }
  });

  it('names the jobs and the rehearsal', () => {
    for (const s of ['`plan`', '`ci`', '`build`', '`publish`', '`rehearse`', 'Actions → Release → Run workflow']) {
      expect(releasing).toContain(s);
    }
    expect(releasing).toContain('a rehearsal: it publishes nothing');
  });

  it('mentions -rc only to say there is none', () => {
    expect(flat(readme).match(/-rc/g)).toHaveLength(1);
    expect(releasing).toContain('There are no release candidates (no `-rc.N`)');
  });
});

describe('README "CI"', () => {
  it('names the release checks', () => {
    expect(ci).toContain('`npm run release:check`');
    expect(ci).toContain('`scripts/release/build.sh`');
    expect(ci).toContain('A pull request into `release` runs `release-gate` alone');
  });
});

describe('CHANGELOG.md', () => {
  it('describes releasing through release', () => {
    const log = flat(read('CHANGELOG.md'));
    expect(log).toContain(
      '**Releases.** A release is cut by merging `main` into `release`; it is a pre-release until promoted. Release candidates (`-rc.N`) are gone.',
    );
    expect(log).not.toContain('A release tag must name a commit on `main`');
  });
});
