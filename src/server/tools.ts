/**
 * MCP Tool Handlers
 *
 * Implements the graph navigation and ranking tools.
 */

import type { VaultGraphIndex } from '../graph/index.js';
import type { GraphIndexBuilder } from '../graph/index.js';
import type { RankingEngine } from '../ranking/index.js';
import type { Direction, ScoredNode, Node } from '../types.js';
import { createLogger } from '../logger/index.js';

const log = createLogger('mcp.tools');

// ============================================================================
// Tool Input Types
// ============================================================================

export interface BuildIndexInput {
  force?: boolean;
}

export interface GetNeighborsInput {
  node: string;
  direction?: Direction;
}

export interface GetNeighborsRankedInput {
  node: string;
  direction?: Direction;
  limit?: number;
  weights?: {
    commonNeighbors?: number;
    degree?: number;
    tagOverlap?: number;
  };
}

export interface GetRelatedInput {
  node: string;
  limit?: number;
  direction?: Direction;
}

export interface GetHubsInput {
  limit?: number;
  mode?: Direction;
}

export interface SearchInput {
  query: string;
  limit?: number;
  searchIn?: ('title' | 'tags')[];
}

export interface GetNodeInput {
  node: string;
}

// ============================================================================
// Tool Result Types
// ============================================================================

export interface BuildIndexResult {
  success: boolean;
  stats: {
    nodeCount: number;
    edgeCount: number;
    brokenLinkCount: number;
    buildTimeMs: number;
  };
}

export interface NeighborsResult {
  node: string;
  direction: Direction;
  neighbors: string[];
  count: number;
}

export interface RankedNeighborsResult {
  node: string;
  direction: Direction;
  results: ScoredNode[];
  count: number;
}

export interface NodeResult {
  node: Node;
  outDegree: number;
  inDegree: number;
  outNeighbors: string[];
  inNeighbors: string[];
}

export interface SearchResult {
  query: string;
  results: Array<{
    id: string;
    title: string;
    tags: string[];
    matchedIn: string[];
  }>;
  count: number;
}

export interface IsolatedNodesResult {
  nodes: Array<{
    id: string;
    title: string;
    tags: string[];
  }>;
  count: number;
}

// ============================================================================
// Tool Handlers
// ============================================================================

export class ToolHandlers {
  private graph: VaultGraphIndex;
  private builder: GraphIndexBuilder;
  private ranking: RankingEngine;

  constructor(
    graph: VaultGraphIndex,
    builder: GraphIndexBuilder,
    ranking: RankingEngine
  ) {
    this.graph = graph;
    this.builder = builder;
    this.ranking = ranking;
  }

  /**
   * Update references after graph rebuild
   */
  updateGraph(graph: VaultGraphIndex, ranking: RankingEngine): void {
    this.graph = graph;
    this.ranking = ranking;
  }

  /**
   * Build or rebuild the graph index
   */
  async buildIndex(input: BuildIndexInput): Promise<BuildIndexResult> {
    log.info('Building index', { event: 'tool_call', tool: 'build_index', force: input.force });

    const newGraph = await this.builder.build({ force: input.force ?? false });

    return {
      success: true,
      stats: {
        nodeCount: newGraph.stats.nodeCount,
        edgeCount: newGraph.stats.edgeCount,
        brokenLinkCount: newGraph.stats.brokenLinkCount,
        buildTimeMs: newGraph.stats.buildTimeMs,
      },
    };
  }

  /**
   * Get raw neighbors for a node
   */
  getNeighbors(input: GetNeighborsInput): NeighborsResult {
    const { node, direction = 'out' } = input;

    log.debug('Getting neighbors', { event: 'tool_call', tool: 'get_neighbors', node, direction });

    if (!this.graph.hasNode(node)) {
      throw new Error(`Node not found: ${node}`);
    }

    const neighbors = this.graph.getNeighbors(node, direction);
    const neighborList = Array.from(neighbors);

    return {
      node,
      direction,
      neighbors: neighborList,
      count: neighborList.length,
    };
  }

  /**
   * Get ranked neighbors for a node
   */
  getNeighborsRanked(input: GetNeighborsRankedInput): RankedNeighborsResult {
    const { node, direction = 'out', limit = 20, weights } = input;

    log.debug('Getting ranked neighbors', {
      event: 'tool_call',
      tool: 'get_neighbors_ranked',
      node,
      direction,
      limit,
    });

    if (!this.graph.hasNode(node)) {
      throw new Error(`Node not found: ${node}`);
    }

    const results = this.ranking.rankNeighbors(node, {
      direction,
      limit,
      weights,
    });

    return {
      node,
      direction,
      results,
      count: results.length,
    };
  }

  /**
   * Find related nodes (2-hop)
   */
  getRelated(input: GetRelatedInput): RankedNeighborsResult {
    const { node, limit = 10, direction = 'out' } = input;

    log.debug('Getting related nodes', {
      event: 'tool_call',
      tool: 'get_related',
      node,
      limit,
      direction,
    });

    if (!this.graph.hasNode(node)) {
      throw new Error(`Node not found: ${node}`);
    }

    const results = this.ranking.findRelated(node, { limit, direction });

    return {
      node,
      direction,
      results,
      count: results.length,
    };
  }

  /**
   * Find hub nodes
   */
  getHubs(input: GetHubsInput): ScoredNode[] {
    const { limit = 20, mode = 'in' } = input;

    log.debug('Getting hubs', { event: 'tool_call', tool: 'get_hubs', limit, mode });

    const sortBy = mode === 'in' ? 'inDegree' : mode === 'out' ? 'outDegree' : 'degree';
    return this.ranking.rankAll({ limit, sortBy });
  }

  /**
   * Search nodes by title or tags
   */
  search(input: SearchInput): SearchResult {
    const { query, limit = 20, searchIn = ['title', 'tags'] } = input;

    log.debug('Searching nodes', { event: 'tool_call', tool: 'search', query, limit });

    const queryLower = query.toLowerCase();
    const results: SearchResult['results'] = [];

    for (const [id, node] of this.graph.nodes) {
      const matchedIn: string[] = [];

      // Search in title
      if (searchIn.includes('title') && node.title.toLowerCase().includes(queryLower)) {
        matchedIn.push('title');
      }

      // Search in tags
      if (searchIn.includes('tags')) {
        const matchingTags = node.tags.filter((tag) => tag.toLowerCase().includes(queryLower));
        if (matchingTags.length > 0) {
          matchedIn.push('tags');
        }
      }

      if (matchedIn.length > 0) {
        results.push({
          id,
          title: node.title,
          tags: node.tags,
          matchedIn,
        });
      }

      if (results.length >= limit) {
        break;
      }
    }

    return {
      query,
      results,
      count: results.length,
    };
  }

  /**
   * Get detailed info for a single node
   */
  getNode(input: GetNodeInput): NodeResult {
    const { node } = input;

    log.debug('Getting node', { event: 'tool_call', tool: 'get_node', node });

    const nodeData = this.graph.getNode(node);
    if (!nodeData) {
      throw new Error(`Node not found: ${node}`);
    }

    return {
      node: nodeData,
      outDegree: this.graph.getDegree(node, 'out'),
      inDegree: this.graph.getDegree(node, 'in'),
      outNeighbors: Array.from(this.graph.getNeighbors(node, 'out')),
      inNeighbors: Array.from(this.graph.getNeighbors(node, 'in')),
    };
  }

  /**
   * Get isolated (orphan) nodes with no connections
   */
  getIsolatedNodes(): IsolatedNodesResult {
    log.debug('Getting isolated nodes', { event: 'tool_call', tool: 'get_isolated_nodes' });

    const isolatedNodes = this.graph.getIsolatedNodes();

    return {
      nodes: isolatedNodes.map((node) => ({
        id: node.id,
        title: node.title,
        tags: node.tags,
      })),
      count: isolatedNodes.length,
    };
  }
}

// ============================================================================
// Tool Definitions for MCP
// ============================================================================

export const TOOL_DEFINITIONS = [
  {
    name: 'graph_build_index',
    description: 'Build or rebuild the vault graph index. Use force=true to rebuild even if cache is valid.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        force: {
          type: 'boolean',
          description: 'Force rebuild even if cache is valid',
          default: false,
        },
      },
    },
  },
  {
    name: 'graph_get_neighbors',
    description: 'Get all neighbors (linked notes) for a given node. Returns raw, unranked results.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        node: {
          type: 'string',
          description: 'The node ID (file path relative to vault root, e.g., "DevOps/GitOps.md")',
        },
        direction: {
          type: 'string',
          enum: ['in', 'out', 'both'],
          description: 'Direction of links: "out" for outgoing, "in" for incoming, "both" for all',
          default: 'out',
        },
      },
      required: ['node'],
    },
  },
  {
    name: 'graph_get_neighbors_ranked',
    description: 'Get neighbors ranked by relevance. Returns scored results with explanations.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        node: {
          type: 'string',
          description: 'The node ID (file path relative to vault root)',
        },
        direction: {
          type: 'string',
          enum: ['in', 'out', 'both'],
          description: 'Direction of links',
          default: 'out',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
          default: 20,
        },
        weights: {
          type: 'object',
          description: 'Custom ranking weights (optional)',
          properties: {
            commonNeighbors: { type: 'number' },
            degree: { type: 'number' },
            tagOverlap: { type: 'number' },
          },
        },
      },
      required: ['node'],
    },
  },
  {
    name: 'graph_related',
    description: 'Find related notes that are 2 hops away (not directly linked). Useful for discovering new connections.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        node: {
          type: 'string',
          description: 'The node ID to find related notes for',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
          default: 10,
        },
        direction: {
          type: 'string',
          enum: ['in', 'out', 'both'],
          description: 'Direction to traverse',
          default: 'out',
        },
      },
      required: ['node'],
    },
  },
  {
    name: 'graph_hubs',
    description: 'Find the most connected notes (hubs) in the vault. These are central concepts.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of results',
          default: 20,
        },
        mode: {
          type: 'string',
          enum: ['in', 'out', 'both'],
          description: '"in" for most referenced, "out" for most linking, "both" for total connections',
          default: 'in',
        },
      },
    },
  },
  {
    name: 'graph_search',
    description: 'Search for notes by title or tags.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        query: {
          type: 'string',
          description: 'Search query (case-insensitive substring match)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
          default: 20,
        },
        searchIn: {
          type: 'array',
          items: { type: 'string', enum: ['title', 'tags'] },
          description: 'Where to search',
          default: ['title', 'tags'],
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'graph_get_node',
    description: 'Get detailed information about a specific node including its connections.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        node: {
          type: 'string',
          description: 'The node ID (file path relative to vault root)',
        },
      },
      required: ['node'],
    },
  },
  {
    name: 'graph_isolated_nodes',
    description: 'Find all isolated (orphan) nodes that have no incoming or outgoing connections. Useful for finding unlinked notes that should be connected to the vault graph.',
    inputSchema: {
      type: 'object' as const,
      properties: {},
    },
  },
];
