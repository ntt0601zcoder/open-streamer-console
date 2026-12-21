/**
 * A test helper: the leaf paths of components.schemas.Stream, read from the
 * text of src/api/schema.ts (openapi-typescript's output), in the notation
 * of config/sections.ts' FIELD_PATHS. It is a small brace-depth scanner, so
 * no TypeScript parser is needed:
 *
 * - a field whose type is `components["schemas"]["X"]` recurses into X, and
 *   `components["schemas"]["X"][]` does so with `[]` added to the key;
 * - any other type is one leaf: a primitive, a union of literals, an array
 *   of primitives, or an inline object such as an index-signature map.
 */

/** text without its comments, which may hold braces of their own. */
const uncomment = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

/** The body between the brace at text[open] and its match. */
function bodyAt(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return text.slice(open + 1, i);
    }
  }
  throw new Error('schemaPaths: an unclosed brace');
}

/** The fields of an object type's body: each key and its type's text, in order. */
function fields(body: string): [string, string][] {
  const out: [string, string][] = [];
  const key = /\s*([A-Za-z_$][\w$]*|"[^"]+")\??:\s*/y;
  let i = 0;
  while (i < body.length) {
    if (/\s/.test(body[i] ?? '')) {
      i++;
      continue;
    }
    key.lastIndex = i;
    const m = key.exec(body);
    if (m === null) throw new Error(`schemaPaths: cannot read a field at …${body.slice(i, i + 40)}`);
    let j = key.lastIndex;
    let depth = 0;
    for (; j < body.length; j++) {
      const c = body[j];
      if (c === '{' || c === '(' || c === '[') depth++;
      else if (c === '}' || c === ')' || c === ']') depth--;
      else if (c === ';' && depth === 0) break;
    }
    out.push([(m[1] ?? '').replace(/"/g, ''), body.slice(key.lastIndex, j).trim()]);
    i = j + 1;
  }
  return out;
}

const REF = /^components\["schemas"\]\["(\w+)"\](\[\])?$/;

/** The sorted leaf paths of components.schemas.Stream in schemaText. */
export function streamSchemaPaths(schemaText: string): string[] {
  const text = uncomment(schemaText);
  const at = text.indexOf('schemas: {');
  if (at < 0) throw new Error('schemaPaths: no schemas block');
  const schemas = new Map(fields(bodyAt(text, at + 'schemas: '.length)));

  const walk = (name: string, prefix: string, out: string[]) => {
    const t = schemas.get(name);
    if (t === undefined || !t.startsWith('{')) throw new Error(`schemaPaths: no object schema ${name}`);
    for (const [k, v] of fields(bodyAt(t, 0))) {
      const ref = REF.exec(v);
      const path = prefix === '' ? k : `${prefix}.${k}`;
      if (ref === null) out.push(path);
      else walk(ref[1] ?? '', ref[2] === undefined ? path : `${path}[]`, out);
    }
    return out;
  };
  return walk('Stream', '', []).sort();
}

/**
 * The FIELD_PATHS entries (config/sections.ts) that the server v2.0.1 plans
 * add and that schema.ts has not got yet. Tasks 11, 13 and 14 append to
 * it; Task 16 regenerates schema.ts and deletes it.
 */
export const PENDING_SERVER_PATHS: readonly string[] = [
  'transcode.renditions[].codec',
  'transcode.renditions[].width',
  'transcode.renditions[].resize_mode',
  'transcode.renditions[].framerate',
  'transcode.renditions[].profile',
  'transcode.renditions[].level',
  'transcode.video.deinterlace',
  'transcode.video.keyframe_interval_sec',
  'playback_policy',
];
