/** The npm packages in the modules ids (absolute paths) of the project at root, by name, with the installed directory. */
export function bundledPackages(ids: Iterable<string>, root: string): Map<string, string | undefined>;
/** The licence notices of packages as one text; texts holds <name>.txt for a package that ships none. */
export function noticesText(packages: ReadonlyMap<string, string | undefined>, texts: string): string;
