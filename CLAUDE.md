# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

OpenCode is an open-source AI coding agent (similar to Claude Code). It consists of:
- **Core CLI/Server** (`packages/opencode`): Business logic, agent orchestration, and API server
- **TUI** (`packages/opencode/src/cli/cmd/tui/`): Terminal UI built with SolidJS and opentui
- **Web App** (`packages/app`): SolidJS web interface
- **Desktop App** (`packages/desktop`): Native Tauri application wrapping the web UI
- **Console** (`packages/console`): Web dashboard for enterprise/self-hosted

## Common Commands

### Development
```bash
bun install                    # Install dependencies
bun dev                        # Run OpenCode in dev mode (TUI)
bun dev <directory>           # Run against specific directory
bun dev serve                  # Run headless API server (port 4096)
bun dev serve --port 8080     # Custom port
bun dev web                    # Run server + web interface
bun dev spawn                  # Debug: run server in separate process
```

### Building
```bash
./packages/opencode/script/build.ts --single    # Build standalone executable
./packages/opencode/dist/opencode-<platform>/bin/opencode  # Run built binary
```

### Desktop/Web Development
```bash
bun run --cwd packages/desktop tauri dev       # Desktop app with native window
bun run --cwd packages/desktop dev              # Web dev server only
bun run --cwd packages/desktop tauri build      # Build desktop app
bun run --cwd packages/app dev                 # Web app only
```

### Testing
```bash
bun test                              # Run all tests in packages/opencode
bun test <test-file>                 # Run specific test file
bun run test:e2e:local              # Run e2e tests (requires server)
```

### Type Checking & Code Generation
```bash
bun turbo typecheck                  # Type check all packages
./script/generate.ts                # Regenerate SDK and OpenAPI spec (after API changes)
```

## Architecture

### Key Directories in `packages/opencode/src/`
- `agent/` - Agent logic and orchestration
- `server/` - API server (Hono-based)
- `cli/` - CLI commands and TUI
- `session/` - Session management and state
- `provider/` - LLM provider integrations (OpenAI, Anthropic, Google, etc.)
- `lsp/` - Language Server Protocol support
- `mcp/` - Model Context Protocol support
- `tool/` - Tools available to agents (bash, read, edit, grep, etc.)
- `config/` - Configuration loading
- `project/` - Project-level operations

### Stack
- **Runtime**: Bun
- **UI**: SolidJS
- **TUI**: opentui
- **Server**: Hono
- **Desktop**: Tauri
- **Monorepo**: Turbo

## Style Guidelines

Follow the rules in `AGENTS.md`:
- Keep functions in one place unless composable
- Avoid `try`/`catch` when possible
- Use Bun APIs like `Bun.file()`
- Prefer single-word variable names
- Avoid unnecessary destructuring
- Use early returns instead of `else`
- Use functional array methods (flatMap, filter, map)
- Use snake_case for database field names in Drizzle schemas
- Test actual implementation, avoid mocks

## Important Notes

- Default branch is `dev` (not `main`)
- The JS SDK is built from `./packages/sdk/js/script/build.ts`
- After modifying server APIs, run `./script/generate.ts` to regenerate SDK and OpenAPI spec
- Use `packages/opencode/src/index.ts` as entry point
- Desktop app wraps the web app via Tauri
