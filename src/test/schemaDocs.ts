import openapiText from '../../api/openapi.json?raw';

/**
 * A test helper: documents made from the server's schemas
 * (api/openapi.json), so that a key the server gains is in them with no
 * edit of a test. Every property is set to a value that is not its zero;
 * the values are not checked against the schema's limits, since only their
 * way through the form is of interest.
 */

export interface Schema {
  type?: string;
  properties?: Record<string, Schema>;
  additionalProperties?: Schema | boolean;
  items?: Schema;
  enum?: unknown[];
  oneOf?: Schema[];
  allOf?: Schema[];
  $ref?: string;
}
export type Schemas = Record<string, Schema>;

/** The server's schemas, a new copy at each call. */
export const schemas = (): Schemas =>
  (JSON.parse(openapiText) as { components: { schemas: Schemas } }).components.schemas;

const refName = (s: Schema): string | undefined => (s.$ref ?? s.allOf?.[0]?.$ref)?.split('/').at(-1);

/** How many documents a schema needs for each value of its enums and each form of its oneOfs to be in one. */
export const VARIANTS = 6;

/** The schema's document number n: every key set, its enums and oneOfs at their n-th value. */
export function docOf(all: Schemas, name: string, n: number): Record<string, unknown> {
  const pick = <T>(l: readonly T[]) => l[n % l.length] as T;
  const value = (s: Schema, key: string): unknown => {
    const ref = refName(s);
    if (ref !== undefined) return docOf(all, ref, n);
    if (s.oneOf !== undefined) return value(pick(s.oneOf), key);
    if (s.enum !== undefined) return pick(s.enum.filter((v) => v !== ''));
    switch (s.type) {
      case 'string':
        return `${key}-${n}`;
      case 'integer':
        return 2 + n;
      case 'number':
        return 1.5 + n;
      case 'boolean':
        return true;
      case 'array':
        return [value(s.items ?? {}, `${key}-a`), value(s.items ?? {}, `${key}-b`)];
      case 'object':
        if (typeof s.additionalProperties === 'object') return { [`X-${n}`]: value(s.additionalProperties, key) };
        break;
    }
    throw new Error(`schemaDocs: no value for ${key}: teach this helper its schema`);
  };
  const props = all[name]?.properties;
  if (props === undefined) throw new Error(`schemaDocs: no object schema ${name}`);
  return Object.fromEntries(Object.entries(props).map(([k, s]) => [k, value(s, k)]));
}

/** The names of the object schemas that name's documents hold, its own included. */
export function schemasIn(all: Schemas, name: string, out = new Set<string>()): Set<string> {
  if (out.has(name)) return out;
  out.add(name);
  for (const s of Object.values(all[name]?.properties ?? {})) {
    const ref = refName(s.items ?? s);
    if (ref !== undefined) schemasIn(all, ref, out);
  }
  return out;
}
