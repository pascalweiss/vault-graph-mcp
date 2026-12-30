/**
 * MCP Server
 *
 * Main server setup and request handling.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ReadResourceRequestSchema,
  ErrorCode,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';

import { fileURLToPath } from 'node:url';
import { validateVaultPath, type Config, type PartialConfig } from '../config.js';
import { createGraphBuilder, VaultGraphIndex } from '../graph/index.js';
import { createRankingEngine, RankingEngine } from '../ranking/index.js';
import { ToolHandlers, TOOL_DEFINITIONS } from './tools.js';
import { ResourceHandlers, RESOURCE_TEMPLATES, parseResourceUri } from './resources.js';
import { createLogger, metrics, MetricNames } from '../logger/index.js';

const log = createLogger('mcp.server');

// ============================================================================
// Server Class
// ============================================================================

export class VaultGraphServer {
  private server: Server;
  private config: PartialConfig;
  private graph!: VaultGraphIndex;
  private ranking!: RankingEngine;
  private toolHandlers!: ToolHandlers;
  private resourceHandlers!: ResourceHandlers;
  private graphReady: Promise<void>;
  private resolveGraphReady!: () => void;
  private rejectGraphReady!: (error: Error) => void;

  constructor(config: PartialConfig) {
    this.config = config;

    this.graphReady = new Promise<void>((resolve, reject) => {
      this.resolveGraphReady = resolve;
      this.rejectGraphReady = reject;
    });

    this.server = new Server(
      {
        name: 'vault-graph-mcp',
        version: '1.0.0',
        title: 'Vault Graph MCP',
        description:
          'MCP server for navigating and analyzing an Obsidian vault as a graph. ' +
          'Indexes markdown files and their [[wiki-links]] to build a knowledge graph, ' +
          'then exposes tools for neighbor lookup, relevance ranking, hub detection, ' +
          'and search.',
        websiteUrl: 'https://github.com/pascalweiss/vault-graph-mcp',
      },
      {
        capabilities: {
          tools: {},
          resources: {},
        },
        instructions:
          'This server indexes an Obsidian vault and exposes its link structure as a graph. ' +
          'Nodes are markdown files identified by their relative path (e.g. "DevOps/GitOps.md"). ' +
          'Edges are [[wiki-links]] between files.\n\n' +
          'Recommended workflow:\n' +
          '1. The index is built automatically on startup. Use graph_build_index only if you suspect the vault has changed.\n' +
          '2. Use graph_search to find notes by title or tags when you don\'t know the exact path.\n' +
          '3. Use graph_get_node to inspect a specific note and its connections.\n' +
          '4. Use graph_get_neighbors or graph_get_neighbors_ranked to explore direct links from a note.\n' +
          '5. Use graph_related to discover indirect (2-hop) connections.\n' +
          '6. Use graph_hubs to find the most central notes in the vault.\n' +
          '7. Use graph_isolated_nodes to find orphaned notes that need linking.',
      }
    );

    this.setupHandlers();
  }

  /**
   * Connect transport, resolve vault path, build graph, then mark ready
   */
  async start(): Promise<void> {
    // Connect transport first so MCP handshake can proceed
    const transport = new StdioServerTransport();

    this.server.oninitialized = async () => {
      try {
        const vaultPath = await this.resolveVaultPath();
        this.config = { ...this.config, vaultPath } as Config;

        log.info('Initializing vault graph', {
          event: 'init_start',
          vault: vaultPath,
        });

        const builder = createGraphBuilder(vaultPath, {
          includeGlobs: this.config.includeGlobs,
          excludeGlobs: this.config.excludeGlobs,
          cacheDir: this.config.cacheDir,
        });

        this.graph = await builder.build();
        this.ranking = createRankingEngine(this.graph);
        this.toolHandlers = new ToolHandlers(this.graph, builder, this.ranking);
        this.resourceHandlers = new ResourceHandlers(this.graph);

        log.info('Graph initialized', {
          event: 'init_complete',
          nodeCount: this.graph.stats.nodeCount,
          edgeCount: this.graph.stats.edgeCount,
        });

        this.resolveGraphReady();
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        log.error('Failed to initialize graph', { event: 'init_error', error: err.message });
        this.rejectGraphReady(err);
      }
    };

    await this.server.connect(transport);
    log.info('MCP server connected, waiting for initialization', { event: 'server_connected' });

    await this.graphReady;
    log.info('MCP server ready', { event: 'server_ready' });
  }

  /**
   * Resolve vault path from config or MCP client roots
   */
  private async resolveVaultPath(): Promise<string> {
    // Explicit config takes priority
    if (this.config.vaultPath) {
      return this.config.vaultPath;
    }

    // Check if client supports roots
    const capabilities = this.server.getClientCapabilities();
    if (!capabilities?.roots) {
      throw new Error(
        'No VAULT_PATH configured and the MCP client does not support roots.\n' +
        'Either set the VAULT_PATH environment variable or use an MCP client that provides roots.'
      );
    }

    const { roots } = await this.server.listRoots();

    if (roots.length === 0) {
      throw new Error(
        'No VAULT_PATH configured and the MCP client reported no roots.\n' +
        'Set the VAULT_PATH environment variable to your Obsidian vault path.'
      );
    }

    // Find the first file:// root
    const fileRoot = roots.find((r) => r.uri.startsWith('file://'));
    if (!fileRoot) {
      throw new Error(
        'No VAULT_PATH configured and no file:// roots found from the MCP client.\n' +
        'Set the VAULT_PATH environment variable to your Obsidian vault path.'
      );
    }

    const rootPath = fileURLToPath(fileRoot.uri);
    log.info('Auto-detected vault path from MCP roots', {
      event: 'vault_auto_detect',
      uri: fileRoot.uri,
      path: rootPath,
      rootName: fileRoot.name,
    });

    return validateVaultPath(rootPath);
  }

  /**
   * Setup request handlers
   */
  private setupHandlers(): void {
    // List tools
    this.server.setRequestHandler(ListToolsRequestSchema, () => {
      return { tools: TOOL_DEFINITIONS };
    });

    // Call tool
    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      await this.graphReady;
      const { name, arguments: args } = request.params;

      try {
        const result = await this.handleToolCall(name, args ?? {});
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error('Tool call failed', { event: 'tool_error', tool: name, error: message });

        throw new McpError(ErrorCode.InternalError, message);
      }
    });

    // List resource templates
    this.server.setRequestHandler(ListResourceTemplatesRequestSchema, () => {
      return { resourceTemplates: RESOURCE_TEMPLATES };
    });

    // List resources
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => {
      await this.graphReady;
      const nodes = this.resourceHandlers.listNodes();
      return {
        resources: [
          {
            uri: 'vault://stats',
            name: 'Vault Statistics',
            description: 'Statistics about the vault graph',
            mimeType: 'application/json',
          },
          {
            uri: 'vault://graph',
            name: 'Vault Graph',
            description: 'Full vault graph (paginated)',
            mimeType: 'application/json',
          },
          {
            uri: 'vault://metrics',
            name: 'Server Metrics',
            description: 'Server performance metrics',
            mimeType: 'application/json',
          },
          ...nodes,
        ],
      };
    });

    // Read resource
    this.server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      await this.graphReady;
      const { uri } = request.params;

      try {
        const result = this.handleResourceRead(uri);
        return {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.error('Resource read failed', { event: 'resource_error', uri, error: message });

        throw new McpError(ErrorCode.InvalidRequest, message);
      }
    });
  }

  /**
   * Handle tool calls with metrics tracking
   */
  private async handleToolCall(name: string, args: Record<string, unknown>): Promise<unknown> {
    const start = performance.now();
    metrics.increment(MetricNames.TOOL_CALLS);

    try {
      const result = await this.executeToolCall(name, args);
      const duration = Math.round(performance.now() - start);
      metrics.recordOperation(`tool.${name}`, duration);
      return result;
    } catch (error) {
      const duration = Math.round(performance.now() - start);
      const message = error instanceof Error ? error.message : String(error);
      metrics.recordOperation(`tool.${name}`, duration, message);
      metrics.increment(MetricNames.ERRORS);
      throw error;
    }
  }

  /**
   * Execute a tool call
   */
  private async executeToolCall(name: string, args: Record<string, unknown>): Promise<unknown> {
    switch (name) {
      case 'graph_build_index': {
        const result = await this.toolHandlers.buildIndex({
          force: args.force as boolean | undefined,
        });
        // Update handlers with new graph
        if (result.success) {
          const builder = createGraphBuilder(this.config.vaultPath!, {
            includeGlobs: this.config.includeGlobs,
            excludeGlobs: this.config.excludeGlobs,
            cacheDir: this.config.cacheDir,
          });
          this.graph = await builder.build();
          this.ranking = createRankingEngine(this.graph);
          this.toolHandlers.updateGraph(this.graph, this.ranking);
          this.resourceHandlers.updateGraph(this.graph);

          // Update counters
          metrics.set(MetricNames.NODES_INDEXED, this.graph.stats.nodeCount);
          metrics.set(MetricNames.EDGES_INDEXED, this.graph.stats.edgeCount);
          metrics.set(MetricNames.BROKEN_LINKS, this.graph.stats.brokenLinkCount);
        }
        return result;
      }

      case 'graph_get_neighbors':
        return this.toolHandlers.getNeighbors({
          node: args.node as string,
          direction: args.direction as 'in' | 'out' | 'both' | undefined,
        });

      case 'graph_get_neighbors_ranked':
        return this.toolHandlers.getNeighborsRanked({
          node: args.node as string,
          direction: args.direction as 'in' | 'out' | 'both' | undefined,
          limit: args.limit as number | undefined,
          weights: args.weights as {
            commonNeighbors?: number;
            degree?: number;
            tagOverlap?: number;
          } | undefined,
        });

      case 'graph_related':
        return this.toolHandlers.getRelated({
          node: args.node as string,
          limit: args.limit as number | undefined,
          direction: args.direction as 'in' | 'out' | 'both' | undefined,
        });

      case 'graph_hubs':
        return this.toolHandlers.getHubs({
          limit: args.limit as number | undefined,
          mode: args.mode as 'in' | 'out' | 'both' | undefined,
        });

      case 'graph_search':
        return this.toolHandlers.search({
          query: args.query as string,
          limit: args.limit as number | undefined,
          searchIn: args.searchIn as ('title' | 'tags')[] | undefined,
        });

      case 'graph_get_node':
        return this.toolHandlers.getNode({
          node: args.node as string,
        });

      case 'graph_isolated_nodes':
        return this.toolHandlers.getIsolatedNodes();

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  /**
   * Handle resource reads with metrics tracking
   */
  private handleResourceRead(uri: string): unknown {
    const start = performance.now();
    metrics.increment(MetricNames.RESOURCE_READS);

    const parsed = parseResourceUri(uri);

    if (!parsed) {
      metrics.increment(MetricNames.ERRORS);
      throw new Error(`Invalid resource URI: ${uri}`);
    }

    try {
      let result: unknown;

      switch (parsed.type) {
        case 'node': {
          result = this.resourceHandlers.getNode(parsed.nodeId!);
          if (!result) {
            throw new Error(`Node not found: ${parsed.nodeId}`);
          }
          break;
        }

        case 'graph':
          result = this.resourceHandlers.getGraph(parsed.page, parsed.pageSize);
          break;

        case 'stats':
          result = this.resourceHandlers.getStats();
          break;

        case 'metrics':
          result = this.resourceHandlers.getMetrics();
          break;
      }

      const duration = Math.round(performance.now() - start);
      metrics.recordOperation(`resource.${parsed.type}`, duration);
      return result;
    } catch (error) {
      const duration = Math.round(performance.now() - start);
      const message = error instanceof Error ? error.message : String(error);
      metrics.recordOperation(`resource.${parsed.type}`, duration, message);
      metrics.increment(MetricNames.ERRORS);
      throw error;
    }
  }
}

// ============================================================================
// Factory Function
// ============================================================================

export function createServer(config: PartialConfig): VaultGraphServer {
  return new VaultGraphServer(config);
}
