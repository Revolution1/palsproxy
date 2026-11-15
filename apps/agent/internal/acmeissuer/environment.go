package acmeissuer

const ProductionDirectory = "https://acme-v02.api.letsencrypt.org/directory"

// DirectoryForEnvironment is deliberately closed: operator input cannot turn
// an account key into credentials for an arbitrary ACME endpoint.
func DirectoryForEnvironment(environment string) (string, error) {
	switch environment {
	case "staging":
		return StagingDirectory, nil
	case "production":
		return ProductionDirectory, nil
	default:
		return "", ErrInput
	}
}
