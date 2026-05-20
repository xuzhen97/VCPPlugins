# Architecture

## Units

- `VCPVikunjaBridge.js`: plugin entry and command dispatch
- `lib/vikunjaClient.js`: HTTP transport and response parsing
- `lib/validators.js`: config and input validation
- `lib/resolvers.js`: project and label resolution
- `lib/taskQueryBuilder.js`: semantic-to-native task filter conversion
- `lib/responseNormalizer.js`: stable output envelopes

## Data Flow

1. validate input
2. resolve names if needed
3. build Vikunja request
4. call Vikunja
5. normalize output