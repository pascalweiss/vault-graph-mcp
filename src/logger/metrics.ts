/**
 * Metrics Collection
 *
 * Simple in-memory metrics for observability.
 * Can be exposed via MCP resource for external collection.
 */

import { createLogger, ComponentLogger } from './index.js';

// ============================================================================
// Types
// ============================================================================

export interface MetricValue {
  count: number;
  totalMs: number;
  minMs: number;
  maxMs: number;
  lastMs: number;
  errors: number;
  lastError?: string;
  lastUpdated: number;
}

export interface MetricsSnapshot {
  uptime_ms: number;
  operations: Record<string, MetricValue>;
  counters: Record<string, number>;
}

// ============================================================================
// Metrics Collector
// ============================================================================

class MetricsCollector {
  private startTime: number = Date.now();
  private operations: Map<string, MetricValue> = new Map();
  private counters: Map<string, number> = new Map();
  private _log?: ComponentLogger;

  private get log(): ComponentLogger {
    if (!this._log) {
      this._log = createLogger('metrics');
    }
    return this._log;
  }

  /**
   * Record a timed operation
   */
  recordOperation(name: string, durationMs: number, error?: string): void {
    const existing = this.operations.get(name);

    if (existing) {
      existing.count++;
      existing.totalMs += durationMs;
      existing.minMs = Math.min(existing.minMs, durationMs);
      existing.maxMs = Math.max(existing.maxMs, durationMs);
      existing.lastMs = durationMs;
      existing.lastUpdated = Date.now();
      if (error) {
        existing.errors++;
        existing.lastError = error;
      }
    } else {
      this.operations.set(name, {
        count: 1,
        totalMs: durationMs,
        minMs: durationMs,
        maxMs: durationMs,
        lastMs: durationMs,
        errors: error ? 1 : 0,
        lastError: error,
        lastUpdated: Date.now(),
      });
    }
  }

  /**
   * Increment a counter
   */
  increment(name: string, value: number = 1): void {
    const current = this.counters.get(name) ?? 0;
    this.counters.set(name, current + value);
  }

  /**
   * Set a counter to a specific value
   */
  set(name: string, value: number): void {
    this.counters.set(name, value);
  }

  /**
   * Get current counter value
   */
  getCounter(name: string): number {
    return this.counters.get(name) ?? 0;
  }

  /**
   * Get operation stats
   */
  getOperation(name: string): MetricValue | undefined {
    return this.operations.get(name);
  }

  /**
   * Get a snapshot of all metrics
   */
  getSnapshot(): MetricsSnapshot {
    const operations: Record<string, MetricValue> = {};
    for (const [name, value] of this.operations) {
      operations[name] = { ...value };
    }

    const counters: Record<string, number> = {};
    for (const [name, value] of this.counters) {
      counters[name] = value;
    }

    return {
      uptime_ms: Date.now() - this.startTime,
      operations,
      counters,
    };
  }

  /**
   * Reset all metrics
   */
  reset(): void {
    this.operations.clear();
    this.counters.clear();
    this.startTime = Date.now();
    this.log.info('Metrics reset', { event: 'metrics_reset' });
  }

  /**
   * Log current metrics summary
   */
  logSummary(): void {
    const snapshot = this.getSnapshot();

    this.log.info('Metrics summary', {
      event: 'metrics_summary',
      uptime_ms: snapshot.uptime_ms,
      operation_count: Object.keys(snapshot.operations).length,
      counter_count: Object.keys(snapshot.counters).length,
    });

    // Log each operation
    for (const [name, value] of Object.entries(snapshot.operations)) {
      const avgMs = value.count > 0 ? Math.round(value.totalMs / value.count) : 0;
      this.log.debug(`Operation: ${name}`, {
        event: 'operation_stats',
        operation: name,
        count: value.count,
        avg_ms: avgMs,
        min_ms: value.minMs,
        max_ms: value.maxMs,
        errors: value.errors,
      });
    }
  }
}

// ============================================================================
// Singleton Instance
// ============================================================================

export const metrics = new MetricsCollector();

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Time an operation and record metrics
 */
export function timedOperation<T>(
  name: string,
  fn: () => T
): T {
  const start = performance.now();
  try {
    const result = fn();
    const duration = Math.round(performance.now() - start);
    metrics.recordOperation(name, duration);
    return result;
  } catch (error) {
    const duration = Math.round(performance.now() - start);
    const message = error instanceof Error ? error.message : String(error);
    metrics.recordOperation(name, duration, message);
    throw error;
  }
}

/**
 * Time an async operation and record metrics
 */
export async function timedOperationAsync<T>(
  name: string,
  fn: () => Promise<T>
): Promise<T> {
  const start = performance.now();
  try {
    const result = await fn();
    const duration = Math.round(performance.now() - start);
    metrics.recordOperation(name, duration);
    return result;
  } catch (error) {
    const duration = Math.round(performance.now() - start);
    const message = error instanceof Error ? error.message : String(error);
    metrics.recordOperation(name, duration, message);
    throw error;
  }
}

// ============================================================================
// Predefined Metric Names
// ============================================================================

export const MetricNames = {
  // Graph operations
  GRAPH_BUILD: 'graph.build',
  GRAPH_CACHE_LOAD: 'graph.cache_load',
  GRAPH_CACHE_SAVE: 'graph.cache_save',

  // Tool calls
  TOOL_BUILD_INDEX: 'tool.build_index',
  TOOL_GET_NEIGHBORS: 'tool.get_neighbors',
  TOOL_GET_NEIGHBORS_RANKED: 'tool.get_neighbors_ranked',
  TOOL_GET_RELATED: 'tool.get_related',
  TOOL_GET_HUBS: 'tool.get_hubs',
  TOOL_SEARCH: 'tool.search',
  TOOL_GET_NODE: 'tool.get_node',

  // Resource reads
  RESOURCE_NODE: 'resource.node',
  RESOURCE_GRAPH: 'resource.graph',
  RESOURCE_STATS: 'resource.stats',

  // Counters
  FILES_PARSED: 'files_parsed',
  NODES_INDEXED: 'nodes_indexed',
  EDGES_INDEXED: 'edges_indexed',
  BROKEN_LINKS: 'broken_links',
  TOOL_CALLS: 'tool_calls',
  RESOURCE_READS: 'resource_reads',
  ERRORS: 'errors',
} as const;
