package signage

import (
	"encoding/hex"

	signagedb "github.com/Basmatireis/Makerspace-Core/backend/internal/signage/db"
)

// manifestAsset describes a file of the media library as a publication lists it.
func manifestAsset(row signagedb.ListSignageAssetsByIDsRow) ManifestAsset {
	return ManifestAsset{
		ID: row.ID, Kind: AssetKind(row.Kind), Name: row.Name, ContentType: row.ContentType,
		SHA256: hex.EncodeToString(row.Sha256), SizeBytes: row.SizeBytes, Width: intPointer(row.Width),
		Height: intPointer(row.Height), DurationMs: intPointer(row.DurationMs),
	}
}
