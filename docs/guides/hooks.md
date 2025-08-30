# Hook Management

Forge supports proactive hooks that react to repository events.

- Create hooks via the VS Code command: "Open Hook Manager".
- Choose a trigger (commit, test failure, file change) and an action (generate tests, update docs, fix types).
- Dry-run a hook to validate behavior before enabling it.

API Endpoints
- GET /api/hooks – list hooks
- POST /api/hooks – create a hook
- POST /api/hooks/{hookId}/test – dry-run

