# Operations

## Required Configuration

- `VIKUNJA_BASE_URL`
- `VIKUNJA_API_TOKEN`

## Verification

Run:

```bash
node --test "tests/vikunja-bridge-tool-plugin.test.cjs" "tests/vikunja-bridge-resolvers.test.cjs" "tests/vikunja-bridge-task-query-builder.test.cjs"
```

Expected:

- command contract tests pass
- resolver tests pass
- task query builder tests pass

## Removed Legacy Features

- webhook flow removed
- AdminPanel endpoints removed
- local SQLite state removed
- dispatch/orchestrator integration removed