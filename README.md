# Forge IDE

AI-powered IDE that transforms high-level prompts into complete software implementations through a structured, spec-driven workflow.

## Architecture

Forge is built as a monorepo with the following structure:

- **services/**: Core backend services
  - `orchestrator`: Main coordination service
  - `indexer`: Repository analysis and search
  - `sandbox-runner`: Container orchestration
- **packages/**: Shared libraries
  - `core`: Core types and interfaces
  - `models`: LLM provider adapters
- **extensions/**: IDE integrations
  - `vscode`: VS Code extension

## Development

### Prerequisites

- Node.js 18+
- npm 9+
- Docker (for sandbox execution)

### Setup

```bash
# Install dependencies
npm install

# Build all packages
npm run build

# Run tests
npm run test

# Start development mode
npm run dev
```

### Scripts

- `npm run build` - Build all packages
- `npm run dev` - Start development mode with watch
- `npm run test` - Run all tests
- `npm run lint` - Lint all code
- `npm run type-check` - Type check all TypeScript
- `npm run format` - Format all code with Prettier

## License

MIT
