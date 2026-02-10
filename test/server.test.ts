import { describe, it, expect, beforeAll } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { createGraphBuilder, VaultGraphIndex } from '../src/graph/index.js';
import { createRankingEngine, RankingEngine } from '../src/ranking/index.js';
import { ToolHandlers, TOOL_DEFINITIONS } from '../src/server/tools.js';
import {
  ResourceHandlers,
  RESOURCE_TEMPLATES,
  parseResourceUri,
} from '../src/server/resources.js';

const TEST_VAULT_PATH = path.join(process.cwd(), 'test/vault');
const TEST_CACHE_DIR = path.join(process.cwd(), 'test/.test-cache-server');

describe('ToolHandlers', () => {
  let graph: VaultGraphIndex;
  let ranking: RankingEngine;
  let tools: ToolHandlers;

  beforeAll(async () => {
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }

    const builder = createGraphBuilder(TEST_VAULT_PATH, {
      includeGlobs: ['**/*.md'],
      excludeGlobs: [],
      cacheDir: TEST_CACHE_DIR,
    });
    graph = await builder.build({ force: true });
    ranking = createRankingEngine(graph);
    tools = new ToolHandlers(graph, builder, ranking);

    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }
  });

  describe('getNeighbors', () => {
    it('should return neighbors for a node', () => {
      const result = tools.getNeighbors({ node: 'DevOps/GitOps.md' });

      expect(result.node).toBe('DevOps/GitOps.md');
      expect(result.direction).toBe('out');
      expect(result.neighbors.length).toBeGreaterThan(0);
      expect(result.count).toBe(result.neighbors.length);
    });

    it('should throw for non-existent node', () => {
      expect(() => tools.getNeighbors({ node: 'NonExistent.md' })).toThrow('Node not found');
    });

    it('should support direction option', () => {
      const inResult = tools.getNeighbors({ node: 'DevOps/Kubernetes.md', direction: 'in' });
      expect(inResult.direction).toBe('in');
      expect(inResult.neighbors.length).toBeGreaterThan(0);
    });
  });

  describe('getNeighborsRanked', () => {
    it('should return ranked neighbors', () => {
      const result = tools.getNeighborsRanked({ node: 'DevOps/GitOps.md' });

      expect(result.node).toBe('DevOps/GitOps.md');
      expect(result.results.length).toBeGreaterThan(0);
      expect(result.results[0]).toHaveProperty('score');
      expect(result.results[0]).toHaveProperty('reasons');
    });

    it('should respect limit option', () => {
      const result = tools.getNeighborsRanked({ node: 'index.md', limit: 2 });
      expect(result.results.length).toBeLessThanOrEqual(2);
    });
  });

  describe('getRelated', () => {
    it('should return related 2-hop nodes', () => {
      const result = tools.getRelated({ node: 'DevOps/GitOps.md' });

      expect(result.node).toBe('DevOps/GitOps.md');
      expect(Array.isArray(result.results)).toBe(true);
    });
  });

  describe('getHubs', () => {
    it('should return hub nodes', () => {
      const result = tools.getHubs({ limit: 5 });

      expect(result.length).toBe(5);
      expect(result[0]).toHaveProperty('score');
      expect(result[0]).toHaveProperty('reasons');
    });

    it('should support mode option', () => {
      const outResult = tools.getHubs({ limit: 3, mode: 'out' });
      expect(outResult.length).toBe(3);
    });
  });

  describe('search', () => {
    it('should search by title', () => {
      const result = tools.search({ query: 'git' });

      expect(result.query).toBe('git');
      expect(result.results.some((r) => r.id.includes('GitOps'))).toBe(true);
    });

    it('should search by tags', () => {
      const result = tools.search({ query: 'devops' });

      expect(result.results.length).toBeGreaterThan(0);
      expect(result.results.some((r) => r.matchedIn.includes('tags'))).toBe(true);
    });

    it('should respect limit', () => {
      const result = tools.search({ query: 'a', limit: 3 });
      expect(result.results.length).toBeLessThanOrEqual(3);
    });
  });

  describe('getNode', () => {
    it('should return node details', () => {
      const result = tools.getNode({ node: 'DevOps/GitOps.md' });

      expect(result.node.id).toBe('DevOps/GitOps.md');
      expect(result.node.title).toBe('GitOps');
      expect(result.outDegree).toBeGreaterThan(0);
      expect(result.inDegree).toBeGreaterThanOrEqual(0);
      expect(Array.isArray(result.outNeighbors)).toBe(true);
      expect(Array.isArray(result.inNeighbors)).toBe(true);
    });

    it('should throw for non-existent node', () => {
      expect(() => tools.getNode({ node: 'NonExistent.md' })).toThrow('Node not found');
    });
  });
});

describe('ResourceHandlers', () => {
  let graph: VaultGraphIndex;
  let resources: ResourceHandlers;

  beforeAll(async () => {
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }

    const builder = createGraphBuilder(TEST_VAULT_PATH, {
      includeGlobs: ['**/*.md'],
      excludeGlobs: [],
      cacheDir: TEST_CACHE_DIR,
    });
    graph = await builder.build({ force: true });
    resources = new ResourceHandlers(graph);

    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }
  });

  describe('getNode', () => {
    it('should return node resource', () => {
      const result = resources.getNode('DevOps/GitOps.md');

      expect(result).not.toBeNull();
      expect(result?.id).toBe('DevOps/GitOps.md');
      expect(result?.title).toBe('GitOps');
      expect(result?.outDegree).toBeGreaterThan(0);
    });

    it('should return null for non-existent node', () => {
      const result = resources.getNode('NonExistent.md');
      expect(result).toBeNull();
    });
  });

  describe('getGraph', () => {
    it('should return paginated graph', () => {
      const result = resources.getGraph(1, 5);

      expect(result.nodes.length).toBe(5);
      expect(result.pageInfo.page).toBe(1);
      expect(result.pageInfo.pageSize).toBe(5);
      expect(result.pageInfo.totalNodes).toBe(12);
      expect(result.pageInfo.hasMore).toBe(true);
    });

    it('should return last page correctly', () => {
      const result = resources.getGraph(3, 5);

      expect(result.nodes.length).toBe(2); // 12 total, 5*2=10, 2 remaining
      expect(result.pageInfo.hasMore).toBe(false);
    });
  });

  describe('getStats', () => {
    it('should return stats', () => {
      const result = resources.getStats();

      expect(result.nodeCount).toBe(12);
      expect(result.edgeCount).toBeGreaterThan(0);
      expect(result.brokenLinkCount).toBeGreaterThanOrEqual(2);
      expect(result.isolatedNodeCount).toBe(1);
      expect(result.topHubs.length).toBeGreaterThan(0);
      expect(result.builtAt).toBeDefined();
    });
  });

  describe('listNodes', () => {
    it('should list all node resources', () => {
      const result = resources.listNodes();

      expect(result.length).toBe(12);
      expect(result[0]).toHaveProperty('uri');
      expect(result[0]).toHaveProperty('name');
      expect(result[0]).toHaveProperty('description');
    });
  });

  describe('getMetrics', () => {
    it('should return metrics snapshot', () => {
      const result = resources.getMetrics();

      expect(result).toHaveProperty('uptime_ms');
      expect(result).toHaveProperty('operations');
      expect(result).toHaveProperty('counters');
      expect(result.uptime_ms).toBeGreaterThanOrEqual(0);
    });
  });
});

describe('parseResourceUri', () => {
  it('should parse node URIs', () => {
    const result = parseResourceUri('vault://node/DevOps/GitOps.md');

    expect(result?.type).toBe('node');
    expect(result?.nodeId).toBe('DevOps/GitOps.md');
  });

  it('should parse graph URIs', () => {
    const result = parseResourceUri('vault://graph');

    expect(result?.type).toBe('graph');
    expect(result?.page).toBe(1);
    expect(result?.pageSize).toBe(100);
  });

  it('should parse graph URIs with pagination', () => {
    const result = parseResourceUri('vault://graph?page=2&pageSize=50');

    expect(result?.type).toBe('graph');
    expect(result?.page).toBe(2);
    expect(result?.pageSize).toBe(50);
  });

  it('should parse stats URI', () => {
    const result = parseResourceUri('vault://stats');

    expect(result?.type).toBe('stats');
  });

  it('should parse metrics URI', () => {
    const result = parseResourceUri('vault://metrics');

    expect(result?.type).toBe('metrics');
  });

  it('should return null for invalid URIs', () => {
    expect(parseResourceUri('invalid://uri')).toBeNull();
    expect(parseResourceUri('vault://unknown')).toBeNull();
  });
});

describe('Tool and Resource Definitions', () => {
  it('should have correct tool definitions', () => {
    expect(TOOL_DEFINITIONS.length).toBe(8);

    const toolNames = TOOL_DEFINITIONS.map((t) => t.name);
    expect(toolNames).toContain('graph_build_index');
    expect(toolNames).toContain('graph_get_neighbors');
    expect(toolNames).toContain('graph_get_neighbors_ranked');
    expect(toolNames).toContain('graph_related');
    expect(toolNames).toContain('graph_hubs');
    expect(toolNames).toContain('graph_search');
    expect(toolNames).toContain('graph_get_node');
    expect(toolNames).toContain('graph_isolated_nodes');
  });

  it('should have correct resource templates', () => {
    expect(RESOURCE_TEMPLATES.length).toBe(4);

    const uris = RESOURCE_TEMPLATES.map((t) => t.uriTemplate);
    expect(uris).toContain('vault://node/{id}');
    expect(uris).toContain('vault://graph');
    expect(uris).toContain('vault://stats');
    expect(uris).toContain('vault://metrics');
  });
});
