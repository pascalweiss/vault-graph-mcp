/**
 * MCP Resource Handlers
 *
 * Provides read-only access to graph data.
 */

import type { VaultGraphIndex } from '../graph/index.js';
import type { Edge } from '../types.js';
import { createLogger, metrics, type MetricsSnapshot } from '../logger/index.js';

const log = createLogger('mcp.resources');

// ============================================================================
// Resource Types
// ============================================================================

export interface NodeResource {
  id: string;
  title: string;
  tags: string[];
  mtime: number;
  outDegree: number;
  inDegree: number;
}

export interface GraphResource {
  nodes: NodeResource[];
  edges: Edge[];
  pageInfo: {
    page: number;
    pageSize: number;
    totalNodes: number;
    totalEdges: number;
    hasMore: boolean;
  };
}

export interface StatsResource {
  nodeCount: number;
  edgeCount: number;
  brokenLinkCount: number;
  isolatedNodeCount: number;
  maxInDegree: number;
  maxOutDegree: number;
  averageOutDegree: number;
  averageInDegree: number;
  topHubs: Array<{ id: string; title: string; inDegree: number }>;
  builtAt: string;
}

// ============================================================================
// Resource Handlers
// ============================================================================

export class ResourceHandlers {
  private graph: VaultGraphIndex;

  constructor(graph: VaultGraphIndex) {
    this.graph = graph;
  }

  /**
   * Update graph reference
   */
  updateGraph(graph: VaultGraphIndex): void {
    this.graph = graph;
  }

  /**
   * Get a single node resource
   */
  getNode(nodeId: string): NodeResource | null {
    log.debug('Getting node resource', { event: 'resource_read', resource: 'node', nodeId });

    const node = this.graph.getNode(nodeId);
    if (!node) {
      return null;
    }

    return {
      id: node.id,
      title: node.title,
      tags: node.tags,
      mtime: node.mtime,
      outDegree: this.graph.getDegree(nodeId, 'out'),
      inDegree: this.graph.getDegree(nodeId, 'in'),
    };
  }

  /**
   * Get paginated graph data
   */
  getGraph(page: number = 1, pageSize: number = 100): GraphResource {
    log.debug('Getting graph resource', { event: 'resource_read', resource: 'graph', page, pageSize });

    const allNodeIds = this.graph.getAllNodeIds();
    const totalNodes = allNodeIds.length;
    const totalEdges = this.graph.edges.length;

    // Paginate nodes
    const start = (page - 1) * pageSize;
    const end = start + pageSize;
    const pageNodeIds = allNodeIds.slice(start, end);

    const nodes: NodeResource[] = pageNodeIds.map((id) => {
      const node = this.graph.getNode(id)!;
      return {
        id: node.id,
        title: node.title,
        tags: node.tags,
        mtime: node.mtime,
        outDegree: this.graph.getDegree(id, 'out'),
        inDegree: this.graph.getDegree(id, 'in'),
      };
    });

    // Get edges for these nodes
    const nodeIdSet = new Set(pageNodeIds);
    const edges = this.graph.edges.filter(
      (e) => nodeIdSet.has(e.from) || nodeIdSet.has(e.to)
    );

    return {
      nodes,
      edges,
      pageInfo: {
        page,
        pageSize,
        totalNodes,
        totalEdges,
        hasMore: end < totalNodes,
      },
    };
  }

  /**
   * Get graph statistics
   */
  getStats(): StatsResource {
    log.debug('Getting stats resource', { event: 'resource_read', resource: 'stats' });

    const stats = this.graph.stats;
    const nodeCount = this.graph.nodes.size;

    // Calculate averages
    let totalOutDegree = 0;
    let totalInDegree = 0;
    for (const nodeId of this.graph.getAllNodeIds()) {
      totalOutDegree += this.graph.getDegree(nodeId, 'out');
      totalInDegree += this.graph.getDegree(nodeId, 'in');
    }

    const averageOutDegree = nodeCount > 0 ? Math.round((totalOutDegree / nodeCount) * 100) / 100 : 0;
    const averageInDegree = nodeCount > 0 ? Math.round((totalInDegree / nodeCount) * 100) / 100 : 0;

    // Get top hubs
    const hubs = this.graph.getHubs(5, 'in');
    const topHubs = hubs.map((node) => ({
      id: node.id,
      title: node.title,
      inDegree: this.graph.getDegree(node.id, 'in'),
    }));

    return {
      nodeCount: stats.nodeCount,
      edgeCount: stats.edgeCount,
      brokenLinkCount: stats.brokenLinkCount,
      isolatedNodeCount: stats.isolatedNodeCount,
      maxInDegree: stats.maxInDegree,
      maxOutDegree: stats.maxOutDegree,
      averageOutDegree,
      averageInDegree,
      topHubs,
      builtAt: new Date(stats.builtAt).toISOString(),
    };
  }

  /**
   * List all available node resources
   */
  listNodes(): Array<{ uri: string; name: string; description: string }> {
    return this.graph.getAllNodeIds().map((id) => {
      const node = this.graph.getNode(id);
      return {
        uri: `vault://node/${id}`,
        name: node?.title ?? id,
        description: `Node: ${id} (${node?.tags.join(', ') || 'no tags'})`,
      };
    });
  }

  /**
   * Get server metrics
   */
  getMetrics(): MetricsSnapshot {
    log.debug('Getting metrics resource', { event: 'resource_read', resource: 'metrics' });
    return metrics.getSnapshot();
  }
}

// ============================================================================
// Resource URI Parsing
// ============================================================================

export interface ParsedResourceUri {
  type: 'node' | 'graph' | 'stats' | 'metrics';
  nodeId?: string;
  page?: number;
  pageSize?: number;
}

export function parseResourceUri(uri: string): ParsedResourceUri | null {
  // vault://node/{id}
  const nodeMatch = uri.match(/^vault:\/\/node\/(.+)$/);
  if (nodeMatch) {
    return { type: 'node', nodeId: nodeMatch[1] };
  }

  // vault://graph or vault://graph?page=1&pageSize=100
  if (uri.startsWith('vault://graph')) {
    const urlObj = new URL(uri.replace('vault://', 'http://'));
    const page = parseInt(urlObj.searchParams.get('page') || '1', 10);
    const pageSize = parseInt(urlObj.searchParams.get('pageSize') || '100', 10);
    return { type: 'graph', page, pageSize };
  }

  // vault://stats
  if (uri === 'vault://stats') {
    return { type: 'stats' };
  }

  // vault://metrics
  if (uri === 'vault://metrics') {
    return { type: 'metrics' };
  }

  return null;
}

// ============================================================================
// Resource Templates for MCP
// ============================================================================

export const RESOURCE_TEMPLATES = [
  {
    uriTemplate: 'vault://node/{id}',
    name: 'Vault Node',
    description: 'Get information about a specific node in the vault graph',
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'vault://graph',
    name: 'Vault Graph',
    description: 'Get the full vault graph (paginated)',
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'vault://stats',
    name: 'Vault Statistics',
    description: 'Get statistics about the vault graph',
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'vault://metrics',
    name: 'Server Metrics',
    description: 'Get server performance metrics (Loki-compatible)',
    mimeType: 'application/json',
  },
];
