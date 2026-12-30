/**
 * Core type definitions for the Vault Graph MCP Server
 */

// ============================================================================
// Node & Edge Types
// ============================================================================

export interface Node {
  /** Relative path from vault root (e.g., "DevOps/GitOps.md") */
  id: string;
  /** Filename without extension */
  title: string;
  /** Tags from frontmatter and inline */
  tags: string[];
  /** File modification time (unix timestamp) */
  mtime: number;
}

export type EdgeType = 'wikilink' | 'embed' | 'markdown';

export interface Edge {
  /** Source node ID */
  from: string;
  /** Target node ID */
  to: string;
  /** Type of link */
  type: EdgeType;
  /** Whether the target exists */
  broken?: boolean;
}

// ============================================================================
// Graph Index Types
// ============================================================================

export interface GraphStats {
  nodeCount: number;
  edgeCount: number;
  brokenLinkCount: number;
  maxInDegree: number;
  maxOutDegree: number;
  isolatedNodeCount: number;
  buildTimeMs: number;
  builtAt: number;
}

export interface GraphIndex {
  nodes: Map<string, Node>;
  edges: Edge[];
  outNeighbors: Map<string, Set<string>>;
  inNeighbors: Map<string, Set<string>>;
  outDegree: Map<string, number>;
  inDegree: Map<string, number>;
  maxDegree: number;
  stats: GraphStats;
}

// ============================================================================
// Ranking Types
// ============================================================================

export interface RankingWeights {
  commonNeighbors: number;
  degree: number;
  tagOverlap: number;
}

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  commonNeighbors: 0.55,
  degree: 0.35,
  tagOverlap: 0.1,
};

export interface ScoredNode {
  id: string;
  title: string;
  score: number;
  reasons: string[];
}

// ============================================================================
// Parser Types
// ============================================================================

export interface ParsedLink {
  target: string;
  type: EdgeType;
  alias?: string;
  section?: string;
}

export interface ParsedFile {
  id: string;
  title: string;
  tags: string[];
  mtime: number;
  links: ParsedLink[];
  content: string;
}

// ============================================================================
// Cache Types
// ============================================================================

export interface CacheFile {
  version: number;
  builtAt: number;
  vaultPath: string;
  nodes: Node[];
  edges: Edge[];
}

export const CACHE_VERSION = 1;

// ============================================================================
// Direction Types
// ============================================================================

export type Direction = 'in' | 'out' | 'both';
