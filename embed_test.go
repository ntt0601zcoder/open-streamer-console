package console

import (
	"io/fs"
	"testing"
)

func TestSite(t *testing.T) {
	// site/ holds at least .gitkeep, built or not.
	if _, err := fs.ReadDir(Site(), "."); err != nil {
		t.Fatalf("Site: %v", err)
	}
}
