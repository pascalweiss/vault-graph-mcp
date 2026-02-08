Perfect. Below is a clear, opinionated implementation plan in English, written as Markdown, with explicit requirements and explanations.
Focus: MCP server for Obsidian vault graph navigation, including ranking, with Loki-based logging.

⸻

MCP Server Plan: Obsidian Vault Graph & Ranking

1. Purpose & Scope

Goal

Build a Model Context Protocol (MCP) server that:
	•	Parses an Obsidian Markdown vault
	•	Builds an explicit link graph (nodes + edges)
	•	Exposes graph navigation and ranking tools for AI agents
	•	Provides explainable, deterministic ranking
	•	Uses Grafana Loki for structured logs and observability

Non-Goals (for v1)
	•	No embeddings / vector search
	•	No ML-based recommendations
	•	No Obsidian internal API usage
	•	No UI (agent-first, headless server)

⸻

2. High-Level Architecture

┌────────────┐
│ Obsidian   │
│ Vault (.md)│
└─────┬──────┘
      │
      ▼
┌──────────────────────────┐
│ Vault Scanner & Parser   │
│ - Markdown parsing       │
│ - WikiLink resolution    │
└─────────┬────────────────┘
          ▼
┌──────────────────────────┐
│ Graph Index              │
│ - Nodes / Edges          │
│ - Degrees                │
│ - Neighbor sets          │
│ - Cached on disk         │
└─────────┬────────────────┘
          ▼
┌──────────────────────────┐
│ Ranking Engine           │
│ - Deterministic scores   │
│ - Explainable reasons    │
└─────────┬────────────────┘
          ▼
┌──────────────────────────┐
│ MCP Server               │
│ - Tools                  │
│ - Resources              │
│ - stdio / HTTP transport │
└─────────┬────────────────┘
          ▼
┌──────────────────────────┐
│ Logging                  │
│ - Structured JSON logs   │
│ - Shipped to Loki        │
└──────────────────────────┘


⸻

3. Core Requirements

3.1 MCP Protocol Requirements

Must
	•	Use official MCP SDK (Python or TypeScript)
	•	Support stdio transport (default)
	•	Implement:
	•	MCP Tools (active queries)
	•	MCP Resources (read-only graph context)

Optional
	•	HTTP transport (for remote agents)
	•	Read-only mode flag

⸻

4. Vault Parsing Requirements

4.1 Input Configuration

vault_path: /path/to/vault
include_globs:
  - "**/*.md"
exclude_globs:
  - ".obsidian/**"
  - "**/.trash/**"
cache_dir: .mcp-cache

4.2 Markdown Link Types (Must Support)

Type	Example	Notes
WikiLink	[[Note]]	Obsidian standard
WikiLink alias	[[Note|Alias]]	Alias ignored for graph
WikiLink heading	[[Note#Section]]	Section stored as metadata
Markdown link	[text](note.md)	Relative paths
Embed	![[Note]]	Separate edge type

Parsing Rules
	•	Ignore links inside:
	•	Code blocks
	•	Inline code
	•	Normalize paths (case-insensitive on macOS)
	•	Detect and mark broken links

⸻

5. Graph Data Model

5.1 Node

{
  "id": "DevOps/GitOps.md",
  "title": "GitOps",
  "tags": ["devops", "kubernetes"],
  "mtime": 1700000000
}

5.2 Edge

{
  "from": "GitOps.md",
  "to": "FluxCD.md",
  "type": "wikilink"
}

5.3 Precomputed Index Data (Required)
	•	out_neighbors[node_id] -> Set[node_id]
	•	in_neighbors[node_id] -> Set[node_id]
	•	out_degree[node_id]
	•	in_degree[node_id]
	•	max_degree (global, for normalization)

Reason:
Ranking must be O(1) or O(k) per query. No on-the-fly graph scans.

⸻

6. Ranking: Concept & Requirements

6.1 Definition

Ranking = deterministic prioritization of nodes, not ML.

Purpose:
	•	Reduce agent decision space
	•	Avoid random graph traversal
	•	Enable explainable navigation

⸻

6.2 Ranking Features (v1)

Feature	Meaning
Common Neighbors	Thematic similarity
Degree	Concept importance
Tag Overlap	Semantic hint


⸻

6.3 Score Formula (Default)

score =
  0.55 * common_neighbors_norm +
  0.35 * degree_norm +
  0.10 * tag_jaccard

All components must be normalized to [0..1].

⸻

6.4 Explainability Requirement (Hard Rule)

Every ranked result must include reasons.

Example:

{
  "id": "FluxCD.md",
  "score": 0.82,
  "reasons": [
    "3 shared neighbors",
    "high in-degree (12)",
    "tag overlap: devops"
  ]
}

Reason:
Agents reason better with structured explanations than raw scores.

⸻

7. MCP Tool API (Required)

7.1 Indexing

graph.build_index(force=false)

	•	Parses vault
	•	Builds or updates cache
	•	Emits timing + stats logs

⸻

7.2 Graph Navigation

graph.get_neighbors(node, direction=out|in|both)

Raw, unranked neighbors.

⸻

7.3 Ranked Navigation (Core Feature)

graph.get_neighbors_ranked(
  node,
  direction=out,
  limit=20,
  weights?
)

Returns:
	•	Sorted neighbors
	•	Scores
	•	Reasons

⸻

7.4 Related Notes (2-Hop)

graph.related(
  node,
  top_k=10,
  scope=2
)

Used for:
	•	“What else should I read?”
	•	Knowledge expansion

⸻

7.5 Hubs

graph.hubs(top_k=20, mode=in|out|both)

Finds central concepts.

⸻

8. MCP Resources (Read-Only Context)

Resource	Description
resource://vault/node/{id}	Node JSON
resource://vault/graph	Full graph (paged)
resource://vault/stats	Metrics & counts


⸻

9. Logging & Observability (Loki)

9.1 Logging Requirements

Must
	•	Structured JSON logs
	•	One log line per event
	•	No raw note content in logs

9.2 Log Fields (Required)

{
  "timestamp": "...",
  "level": "info",
  "component": "graph.indexer",
  "event": "build_index",
  "vault": "/vault",
  "files_parsed": 842,
  "duration_ms": 312
}

9.3 Loki Integration
	•	Logs written to stdout or
	•	Shipped via:
	•	Promtail
	•	Docker logging driver
	•	Labels:
	•	app=mcp-obsidian-graph
	•	component=parser|ranking|mcp

Reason:
Graph bugs are data bugs. Loki makes them debuggable.

⸻

10. Security & Safety
	•	Enforce vault path sandboxing
	•	Reject absolute paths outside vault
	•	Optional read-only flag
	•	Never execute embedded code

⸻

11. Performance Targets

Operation	Target
Full index (1k files)	< 1s
Ranked neighbors	< 50 ms
Related (2-hop)	< 150 ms


⸻

12. Future Extensions (Out of Scope for v1)
	•	PageRank
	•	Time-based decay
	•	Embeddings / hybrid search
	•	Canvas / Excalidraw parsing

⸻

13. Design Principle (Key)

Everything that reduces agent ambiguity belongs in the MCP server.

Ranking is not a luxury.
It is infrastructure for reasoning.

⸻

If you want, next we can:
	•	turn this into a repository skeleton
	•	define exact MCP tool schemas
	•	or implement the ranking engine first (recommended)
