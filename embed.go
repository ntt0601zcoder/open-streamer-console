// Package console embeds the built web console, site/, for osconsole (R-CN4).
//
// site/ is written by `npm run build`. Before a build it holds only
// site/.gitkeep, which is why the pattern is all:site: the package then
// still compiles. Dot paths (.gitkeep, .vite/) are embedded but never served.
package console

import (
	"embed"
	"io/fs"
)

//go:embed all:site
var embedded embed.FS

// Site is the embedded site/ as its root.
func Site() fs.FS {
	sub, err := fs.Sub(embedded, "site")
	if err != nil {
		panic("console: site: " + err.Error()) // unreachable: "site" is a valid path
	}
	return sub
}
