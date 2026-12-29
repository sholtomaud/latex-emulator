# Trusted timestamps

- **To:** `timestamp.sigstore.dev`.
- **When:** when the user clicks "Timestamp this version", or saves a version
  after ticking "Timestamp every version I save".
- **Sends:** the SHA-256 of the version's `.tex` and a random number. Then it
  asks for the authority's certificates, sending nothing. No referrer.
- **Why it is allowed:** ADR 0060.
