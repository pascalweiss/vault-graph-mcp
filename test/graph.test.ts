import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { VaultGraphIndex, GraphIndexBuilder, createGraphBuilder } from '../src/graph/index.js';
import { GraphCache } from '../src/graph/cache.js';

const TEST_VAULT_PATH = path.join(process.cwd(), 'test/vault');
const TEST_CACHE_DIR = path.join(process.cwd(), 'test/.test-cache');

describe('VaultGraphIndex', () => {
  describe('basic operations', () => {
    it('should start empty', () => {
      const graph = new VaultGraphIndex();
      expect(graph.nodes.size).toBe(0);
      expect(graph.edges.length).toBe(0);
    });

    it('should clear correctly', () => {
      const graph = new VaultGraphIndex();
      graph.nodes.set('test.md', { id: 'test.md', title: 'test', tags: [], mtime: 0 });
      graph.clear();
      expect(graph.nodes.size).toBe(0);
    });
  });
});

describe('GraphIndexBuilder', () => {
  const defaultOptions = {
    includeGlobs: ['**/*.md'],
    excludeGlobs: ['.obsidian/**', '.trash/**'],
    cacheDir: TEST_CACHE_DIR,
  };

  beforeEach(() => {
    // Clean up test cache before each test
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }
  });

  afterEach(() => {
    // Clean up test cache after each test
    if (fs.existsSync(TEST_CACHE_DIR)) {
      fs.rmSync(TEST_CACHE_DIR, { recursive: true });
    }
  });

  describe('build', () => {
    it('should build graph from test vault', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      // Should have 12 nodes (one per markdown file)
      expect(graph.nodes.size).toBe(12);

      // Check specific nodes exist
      expect(graph.hasNode('index.md')).toBe(true);
      expect(graph.hasNode('DevOps/GitOps.md')).toBe(true);
      expect(graph.hasNode('DevOps/FluxCD.md')).toBe(true);
      expect(graph.hasNode('Orphans/Isolated.md')).toBe(true);
    });

    it('should detect broken links', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      const brokenEdges = graph.getBrokenEdges();
      expect(brokenEdges.length).toBeGreaterThanOrEqual(2);

      const brokenTargets = brokenEdges.map((e) => e.to);
      expect(brokenTargets).toContain('NonExistentNote.md');
      expect(brokenTargets).toContain('Missing/Deep/Path.md');
    });

    it('should calculate correct degrees', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      // index.md should have high out-degree (links to many files)
      const indexOutDegree = graph.getDegree('index.md', 'out');
      expect(indexOutDegree).toBeGreaterThanOrEqual(6);

      // Kubernetes.md should have high in-degree (many files link to it)
      const k8sInDegree = graph.getDegree('DevOps/Kubernetes.md', 'in');
      expect(k8sInDegree).toBeGreaterThanOrEqual(3);

      // Isolated.md should have zero degree
      expect(graph.getDegree('Orphans/Isolated.md', 'both')).toBe(0);
    });

    it('should build neighbor sets correctly', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      // GitOps.md should link to FluxCD, ArgoCD, Kubernetes
      const gitOpsNeighbors = graph.getNeighbors('DevOps/GitOps.md', 'out');
      expect(gitOpsNeighbors.has('DevOps/FluxCD.md')).toBe(true);
      expect(gitOpsNeighbors.has('DevOps/ArgoCD.md')).toBe(true);
      expect(gitOpsNeighbors.has('DevOps/Kubernetes.md')).toBe(true);

      // FluxCD.md should be linked FROM GitOps.md
      const fluxInNeighbors = graph.getNeighbors('DevOps/FluxCD.md', 'in');
      expect(fluxInNeighbors.has('DevOps/GitOps.md')).toBe(true);
    });

    it('should calculate stats correctly', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      expect(graph.stats.nodeCount).toBe(12);
      expect(graph.stats.edgeCount).toBeGreaterThan(0);
      expect(graph.stats.brokenLinkCount).toBeGreaterThanOrEqual(2);
      expect(graph.stats.isolatedNodeCount).toBe(1);
      expect(graph.stats.buildTimeMs).toBeGreaterThanOrEqual(0);
      expect(graph.stats.builtAt).toBeGreaterThan(0);
    });
  });

  describe('getHubs', () => {
    it('should find hub nodes', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      const hubs = graph.getHubs(3, 'in');
      expect(hubs.length).toBe(3);

      // Top hubs should include Kubernetes (highly linked)
      const hubIds = hubs.map((h) => h.id);
      expect(hubIds).toContain('DevOps/Kubernetes.md');
    });

    it('should find hubs by out-degree', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      const hubs = graph.getHubs(3, 'out');
      const hubIds = hubs.map((h) => h.id);

      // index.md should be a top out-degree hub
      expect(hubIds).toContain('index.md');
    });
  });

  describe('getIsolatedNodes', () => {
    it('should find isolated nodes', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      const isolated = graph.getIsolatedNodes();
      expect(isolated.length).toBe(1);
      expect(isolated[0]?.id).toBe('Orphans/Isolated.md');
    });
  });

  describe('node metadata', () => {
    it('should preserve node titles', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      const gitOps = graph.getNode('DevOps/GitOps.md');
      expect(gitOps?.title).toBe('GitOps');

      const k8s = graph.getNode('DevOps/Kubernetes.md');
      expect(k8s?.title).toBe('Kubernetes');
    });

    it('should preserve node tags', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      const gitOps = graph.getNode('DevOps/GitOps.md');
      expect(gitOps?.tags).toContain('devops');
      expect(gitOps?.tags).toContain('gitops');
      expect(gitOps?.tags).toContain('automation');
    });
  });

  describe('edge types', () => {
    it('should track edge types correctly', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, defaultOptions);
      const graph = await builder.build({ force: true });

      // Ideas.md has embeds
      const ideasEdges = graph.getEdgesFrom('Notes/Ideas.md');
      const embedEdges = ideasEdges.filter((e) => e.type === 'embed');
      expect(embedEdges.length).toBeGreaterThanOrEqual(2);

      // TypeScript.md has markdown links
      const tsEdges = graph.getEdgesFrom('Programming/TypeScript.md');
      const mdEdges = tsEdges.filter((e) => e.type === 'markdown');
      expect(mdEdges.length).toBeGreaterThanOrEqual(2);
    });
  });
});

describe('GraphCache', () => {
  const cacheDir = TEST_CACHE_DIR;

  beforeEach(() => {
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true });
    }
  });

  afterEach(() => {
    if (fs.existsSync(cacheDir)) {
      fs.rmSync(cacheDir, { recursive: true });
    }
  });

  describe('save and load', () => {
    it('should save and load graph correctly', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: [],
        cacheDir,
      });

      // Build and save
      const original = await builder.build({ force: true });

      // Load from cache
      const cache = new GraphCache(TEST_VAULT_PATH, cacheDir);
      const loaded = cache.load();

      expect(loaded).not.toBeNull();
      expect(loaded?.nodes.size).toBe(original.nodes.size);
      expect(loaded?.edges.length).toBe(original.edges.length);
    });

    it('should preserve node data through cache', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: [],
        cacheDir,
      });

      await builder.build({ force: true });

      const cache = new GraphCache(TEST_VAULT_PATH, cacheDir);
      const loaded = cache.load();

      const gitOps = loaded?.getNode('DevOps/GitOps.md');
      expect(gitOps?.title).toBe('GitOps');
      expect(gitOps?.tags).toContain('devops');
    });

    it('should rebuild neighbor sets from cache', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: [],
        cacheDir,
      });

      await builder.build({ force: true });

      const cache = new GraphCache(TEST_VAULT_PATH, cacheDir);
      const loaded = cache.load();

      const neighbors = loaded?.getNeighbors('DevOps/GitOps.md', 'out');
      expect(neighbors?.has('DevOps/FluxCD.md')).toBe(true);
    });
  });

  describe('cache invalidation', () => {
    it('should use cache on second build', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: [],
        cacheDir,
      });

      // First build (creates cache)
      const first = await builder.build({ force: true });

      // Second build (should use cache)
      const second = await builder.build({ force: false });

      expect(second.nodes.size).toBe(first.nodes.size);
      // Second build should be faster (cache hit)
      // Note: buildTimeMs is 0 for cached loads
      expect(second.stats.buildTimeMs).toBe(0);
    });

    it('should rebuild when force=true', async () => {
      const builder = createGraphBuilder(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: [],
        cacheDir,
      });

      await builder.build({ force: true });
      const second = await builder.build({ force: true });

      // Force rebuild should have non-zero build time
      expect(second.stats.buildTimeMs).toBeGreaterThan(0);
    });
  });

  describe('clear', () => {
    it('should clear cache', async () => {
      const cache = new GraphCache(TEST_VAULT_PATH, cacheDir);

      // Create cache directory and file
      if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
      }
      fs.writeFileSync(cache.getCachePath(), '{}', 'utf-8');

      expect(cache.exists()).toBe(true);

      cache.clear();

      expect(cache.exists()).toBe(false);
    });
  });
});
