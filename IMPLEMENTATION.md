# Implementation Plan: Obsidian Vault Graph MCP Server

## Overview

This document outlines the staged implementation plan for the MCP server. Each stage is self-contained with clear deliverables and test criteria.

---

## Stage 1: Project Foundation

### 1.1 Project Setup

**Deliverables:**
- TypeScript project with strict mode
- ESLint + Prettier configuration
- Build scripts (tsc, esbuild for bundling)
- Package.json with MCP SDK dependency

**Files to create:**
```
src/
  index.ts           # Entry point
  types.ts           # Core type definitions
package.json
tsconfig.json
.eslintrc.json
.prettierrc
.gitignore
```

**Dependencies:**
- `@modelcontextprotocol/sdk` - Official MCP SDK
- `glob` - File pattern matching
- `gray-matter` - YAML frontmatter parsing
- `winston` - Logging (Loki-compatible JSON)

### 1.2 Configuration System

**Deliverables:**
- Config loader from environment/file
- Validation for vault path
- Default values for all options

**Config schema:**
```typescript
interface Config {
  vaultPath: string;          // Required
  includeGlobs: string[];     // Default: ["**/*.md"]
  excludeGlobs: string[];     // Default: [".obsidian/**", ".trash/**"]
  cacheDir: string;           // Default: ".mcp-cache"
  logLevel: string;           // Default: "info"
}
```

**Test Criteria:**
- [ ] Project builds without errors
- [ ] Config loads from environment variables
- [ ] Config validates vault path exists

---

## Stage 2: Vault Parser

### 2.1 File Scanner

**Deliverables:**
- Recursive file discovery with glob patterns
- Exclusion filtering
- File metadata extraction (mtime, path)

**Implementation:**
```typescript
class VaultScanner {
  scan(): AsyncGenerator<FileInfo>;
  getFileInfo(path: string): FileInfo | null;
}
```

### 2.2 Markdown Parser

**Deliverables:**
- WikiLink extraction: `[[Note]]`, `[[Note|Alias]]`, `[[Note#Section]]`
- Markdown link extraction: `[text](note.md)`
- Embed extraction: `![[Note]]`
- Code block filtering (ignore links in code)
- Tag extraction from frontmatter and inline

**Link regex patterns:**
```typescript
const WIKILINK = /(?<!!)\[\[([^\]|#]+)(?:#[^\]|]*)?(|\|[^\]]+)?\]\]/g;
const EMBED = /!\[\[([^\]|#]+)(?:#[^\]|]*)?(|\|[^\]]+)?\]\]/g;
const MD_LINK = /\[([^\]]+)\]\(([^)]+\.md)\)/g;
const CODE_BLOCK = /```[\s\S]*?```|`[^`]+`/g;
```

**Test Criteria:**
- [ ] Extracts WikiLinks correctly
- [ ] Extracts embeds as separate type
- [ ] Ignores links inside code blocks
- [ ] Handles aliases and headings
- [ ] Extracts tags from frontmatter

---

## Stage 3: Graph Index

### 3.1 Graph Data Structure

**Deliverables:**
- Node and Edge types
- In-memory graph representation
- Neighbor lookup (O(1))
- Degree calculation

**Data structures:**
```typescript
interface Node {
  id: string;        // Relative path from vault root
  title: string;     // Filename without extension
  tags: string[];
  mtime: number;
}

interface Edge {
  from: string;
  to: string;
  type: 'wikilink' | 'embed' | 'markdown';
}

class GraphIndex {
  nodes: Map<string, Node>;
  edges: Edge[];
  outNeighbors: Map<string, Set<string>>;
  inNeighbors: Map<string, Set<string>>;
  outDegree: Map<string, number>;
  inDegree: Map<string, number>;
  maxDegree: number;
}
```

### 3.2 Index Builder

**Deliverables:**
- Build index from parsed files
- Detect broken links (target doesn't exist)
- Cache to disk (JSON)
- Incremental update (mtime check)

**Cache format:**
```typescript
interface CacheFile {
  version: number;
  builtAt: number;
  nodes: Node[];
  edges: Edge[];
}
```

**Test Criteria:**
- [ ] Graph builds from test vault
- [ ] Broken links detected and marked
- [ ] Cache saves and loads correctly
- [ ] Incremental update works

---

## Stage 4: Ranking Engine

### 4.1 Score Computation

**Deliverables:**
- Common neighbors calculation
- Degree normalization
- Tag Jaccard similarity
- Combined score formula

**Algorithm:**
```typescript
function computeScore(source: string, target: string): ScoredNode {
  const commonNeighbors = intersection(
    outNeighbors.get(source),
    outNeighbors.get(target)
  ).size;

  const commonNeighborsNorm = commonNeighbors / maxPossibleNeighbors;
  const degreeNorm = (inDegree.get(target) || 0) / maxDegree;
  const tagJaccard = jaccard(
    nodes.get(source)?.tags || [],
    nodes.get(target)?.tags || []
  );

  const score =
    0.55 * commonNeighborsNorm +
    0.35 * degreeNorm +
    0.10 * tagJaccard;

  return { id: target, score, reasons: [...] };
}
```

### 4.2 Reason Generation

**Deliverables:**
- Human-readable explanation per score
- Structured reason array
- Threshold-based reason filtering

**Reason templates:**
```typescript
const reasons: string[] = [];
if (commonNeighbors > 0) {
  reasons.push(`${commonNeighbors} shared neighbors`);
}
if (degreeNorm > 0.5) {
  reasons.push(`high in-degree (${inDegree.get(target)})`);
}
if (tagJaccard > 0) {
  const overlap = intersectTags(source, target);
  reasons.push(`tag overlap: ${overlap.join(', ')}`);
}
```

**Test Criteria:**
- [ ] Scores normalized to [0, 1]
- [ ] Reasons generated for each component
- [ ] Results sorted by score descending
- [ ] Custom weights work correctly

---

## Stage 5: MCP Server Core

### 5.1 Server Setup

**Deliverables:**
- MCP Server instance with stdio transport
- Tool registration
- Resource registration
- Error handling

**Structure:**
```typescript
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const server = new Server({
  name: 'vault-graph-mcp',
  version: '1.0.0'
}, {
  capabilities: {
    tools: {},
    resources: {}
  }
});
```

### 5.2 Tools Implementation

**Required tools:**

| Tool | Description |
|------|-------------|
| `graph.build_index` | Rebuild the graph index |
| `graph.get_neighbors` | Get raw neighbors |
| `graph.get_neighbors_ranked` | Get ranked neighbors with scores |
| `graph.related` | Find related notes (2-hop) |
| `graph.hubs` | Find central nodes |
| `graph.search` | Search nodes by title/tag |

**Test Criteria:**
- [ ] All tools respond correctly
- [ ] Input validation works
- [ ] Errors return proper MCP error responses

### 5.3 Resources Implementation

**Required resources:**

| Resource URI | Description |
|--------------|-------------|
| `vault://node/{id}` | Single node data |
| `vault://graph` | Full graph (paged) |
| `vault://stats` | Index statistics |

---

## Stage 6: Logging & Observability

### 6.1 Structured Logger

**Deliverables:**
- Winston logger with JSON format
- Component-based logging
- Loki-compatible output

**Log format:**
```typescript
{
  timestamp: '2024-01-01T00:00:00.000Z',
  level: 'info',
  component: 'graph.indexer',
  event: 'build_index',
  vault: '/path/to/vault',
  files_parsed: 842,
  duration_ms: 312
}
```

### 6.2 Metrics

**Track:**
- Index build time
- Files parsed count
- Query response times
- Error counts

**Test Criteria:**
- [ ] Logs output valid JSON
- [ ] All operations logged
- [ ] No note content in logs

---

## Stage 7: Integration & Polish

### 7.1 End-to-End Testing

- Full workflow from vault scan to ranked query
- Error case coverage
- Performance validation

### 7.2 Documentation

- README with usage instructions
- MCP tool/resource documentation
- Configuration reference

### 7.3 Performance Optimization

**Targets:**
| Operation | Target |
|-----------|--------|
| Full index (1k files) | < 1s |
| Ranked neighbors | < 50 ms |
| Related (2-hop) | < 150 ms |

---

## File Structure

```
vault-graph-mcp/
├── src/
│   ├── index.ts              # Entry point
│   ├── types.ts              # Type definitions
│   ├── config.ts             # Configuration loader
│   ├── scanner/
│   │   └── index.ts          # File scanner
│   ├── parser/
│   │   └── index.ts          # Markdown parser
│   ├── graph/
│   │   ├── index.ts          # Graph index
│   │   └── cache.ts          # Cache management
│   ├── ranking/
│   │   └── index.ts          # Ranking engine
│   ├── server/
│   │   ├── index.ts          # MCP server setup
│   │   ├── tools.ts          # Tool handlers
│   │   └── resources.ts      # Resource handlers
│   └── logger/
│       └── index.ts          # Structured logger
├── test/
│   ├── vault/                # Test vault (see TEST_VAULT.md)
│   ├── scanner.test.ts
│   ├── parser.test.ts
│   ├── graph.test.ts
│   ├── ranking.test.ts
│   └── server.test.ts
├── package.json
├── tsconfig.json
├── PLAN.md
├── IMPLEMENTATION.md
└── TEST_VAULT.md
```

---

## Implementation Order

1. **Stage 1** - Foundation (Day 1)
2. **Stage 2** - Parser (Day 1-2)
3. **Stage 3** - Graph Index (Day 2)
4. **Stage 4** - Ranking (Day 2-3)
5. **Stage 5** - MCP Server (Day 3)
6. **Stage 6** - Logging (Day 3-4)
7. **Stage 7** - Integration (Day 4)

Each stage should be completed and tested before moving to the next.
