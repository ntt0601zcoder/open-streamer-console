// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..');

/** Each file of src/assets/logo and its original under docs/logo. */
const ORIGINALS = {
  'apple-touch-icon.png': 'app-icon/apple-touch-icon.png',
  'favicon.ico': 'favicon/favicon.ico',
  'favicon.svg': 'favicon/favicon.svg',
  'mark-animated-dark-96.webp': 'animated/mark-animated-dark-96.webp',
  'mark-animated-light-96.webp': 'animated/mark-animated-light-96.webp',
  'mark-small-dark.svg': 'favicon/mark-small-dark.svg',
  'mark-small-light.svg': 'favicon/mark-small-light.svg',
};

describe("the logo's files", () => {
  it('src/assets/logo holds the files the site uses, and no other', () => {
    expect(readdirSync(join(root, 'src/assets/logo')).sort()).toEqual(Object.keys(ORIGINALS));
  });

  it.each(Object.entries(ORIGINALS))('%s is docs/logo/%s', (copy, original) => {
    const same = readFileSync(join(root, 'src/assets/logo', copy)).equals(
      readFileSync(join(root, 'docs/logo', original)),
    );
    expect(same).toBe(true);
  });

  // The same build is served at / and at /console/, and a data: URL would put an image in the page.
  it("index.html links the tab's icons with relative paths", () => {
    const links = readFileSync(join(root, 'index.html'), 'utf8').match(/<link\b[^>]*>/g) ?? [];
    const icons = links.filter((l) => /\brel="(icon|apple-touch-icon)"/.test(l));
    expect(icons.map((l) => /\bhref="([^"]*)"/.exec(l)?.[1])).toEqual([
      './src/assets/logo/favicon.ico',
      './src/assets/logo/favicon.svg',
      './src/assets/logo/apple-touch-icon.png',
    ]);
  });
});
