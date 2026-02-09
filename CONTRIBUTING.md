# Contributing to Vault Graph MCP

Thank you for your interest in contributing! This document provides guidelines and instructions for contributing to the project.

## Development Setup

### Prerequisites

- Node.js ≥18.0.0 (use `.nvmrc` for automatic version management)
- npm or compatible package manager
- Git

### Getting Started

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd vault-graph-mcp
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Run tests to verify setup**
   ```bash
   npm test
   ```

4. **Start development server**
   ```bash
   VAULT_PATH=./test/vault npm run dev
   ```

## Development Workflow

### Project Structure

```
vault-graph-mcp/
├── src/
│   ├── index.ts              # Entry point
│   ├── types.ts              # Type definitions
│   ├── config.ts             # Configuration loader
│   ├── scanner/              # Vault file scanner
│   ├── parser/               # Markdown parser
│   ├── graph/                # Graph index & cache
│   ├── ranking/              # Ranking engine
│   ├── server/               # MCP server & handlers
│   └── logger/               # Logging & metrics
├── test/
│   ├── vault/                # Test vault with sample notes
│   └── *.test.ts             # Test files
└── dist/                     # Compiled output (gitignored)
```

### Available Scripts

- `npm run dev` - Run in development mode with tsx
- `npm run build` - Compile TypeScript to JavaScript
- `npm test` - Run test suite
- `npm run test:watch` - Run tests in watch mode
- `npm run lint` - Check code style
- `npm run lint:fix` - Auto-fix linting issues
- `npm run format` - Format code with Prettier
- `npm run typecheck` - Type check without emitting files

### Making Changes

1. **Create a feature branch**
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. **Make your changes**
   - Write clean, readable code
   - Follow existing code style
   - Add tests for new functionality
   - Update documentation as needed

3. **Run tests and checks**
   ```bash
   npm run typecheck
   npm run lint
   npm test
   ```

4. **Commit your changes**
   - Use conventional commit messages (see below)
   - Keep commits focused and atomic
   - Write clear commit messages

## Code Style

### TypeScript Guidelines

- Use explicit types where they improve clarity
- Prefer `interface` over `type` for object shapes
- Use `const` by default, `let` only when reassignment is needed
- Avoid `any` - use `unknown` if type is truly unknown
- Use optional chaining (`?.`) and nullish coalescing (`??`)

### Testing

- Write tests for all new features
- Maintain or improve code coverage
- Use descriptive test names: `should <expected behavior> when <condition>`
- Test edge cases and error conditions
- Test files mirror source structure: `src/parser/index.ts` → `test/parser.test.ts`

### Code Comments

- Write self-documenting code when possible
- Add comments for complex logic or non-obvious decisions
- Document public APIs with JSDoc comments
- Keep comments up-to-date with code changes

## Commit Message Convention

We use [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<scope>): <subject>

<body>

<footer>
```

### Types

- `feat:` - New feature
- `fix:` - Bug fix
- `docs:` - Documentation changes
- `chore:` - Maintenance tasks (dependencies, build, etc.)
- `test:` - Test additions or modifications
- `refactor:` - Code refactoring without feature changes
- `perf:` - Performance improvements
- `style:` - Code style changes (formatting, etc.)

### Examples

```bash
feat(ranking): add tag overlap weighting

Add configurable weights for tag-based similarity scoring
to improve recommendation quality for tagged notes.

feat(parser): support markdown image embeds

Extend parser to recognize ![]() syntax for embedded images,
treating them as embed-type edges in the graph.

fix(cache): prevent stale cache on file modification

Check file mtimes against cache timestamp to invalidate
when vault files are modified.

docs: add API examples to README

chore: update dependencies to latest versions
```

## Testing Guidelines

### Running Tests

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Run specific test file
npm test -- graph.test.ts
```

### Test Structure

Tests use Vitest. Follow the existing test patterns:

```typescript
describe('ComponentName', () => {
  describe('methodName', () => {
    it('should do something when condition', () => {
      // Arrange
      const input = createTestInput();

      // Act
      const result = component.method(input);

      // Assert
      expect(result).toBe(expected);
    });
  });
});
```

### Test Vault

The `test/vault/` directory contains a carefully structured test vault. See `TEST_VAULT.md` for details on its structure and purpose.

**Important:** Don't modify test vault files without updating the corresponding tests and documentation.

## Pull Request Process

1. **Ensure all checks pass**
   - Tests passing
   - No linting errors
   - Type checking passes
   - No console warnings

2. **Update documentation**
   - Update README if adding features
   - Add JSDoc comments for public APIs
   - Update CHANGELOG if significant changes

3. **Write a clear PR description**
   - What does this PR do?
   - Why is this change needed?
   - How has it been tested?
   - Any breaking changes?

4. **Keep PRs focused**
   - One feature/fix per PR
   - Avoid mixing refactoring with features
   - Split large changes into smaller PRs

## Questions or Issues?

- Check existing issues for similar problems
- Create a new issue with a clear description
- Include error messages, logs, and steps to reproduce
- Mention your environment (Node version, OS, etc.)

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
