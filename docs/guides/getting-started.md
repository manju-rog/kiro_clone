# Getting Started

This guide shows how to set up and use Forge IDE locally.

1. Prerequisites
- Node.js 18+
- Docker (for sandbox/test execution)
- Yarn or pnpm (recommended for workspaces)

2. Install
```
corepack enable
yarn install
yarn build
```

3. Start Orchestrator
```
node services/orchestrator/dist/index.js
```

4. Launch VS Code Extension
- Open `extensions/vscode` in VS Code and run the extension.
- Use commands: "Open Forge Chat", "Create New Spec", "Open Diff Viewer".

5. Configure Models
- Set `forge.models.defaultProvider` and model in VS Code settings.
- Provide API keys via environment if using cloud models.

