#!/usr/bin/env node

/**
 * Vault Graph MCP Server
 *
 * An MCP server for Obsidian vault graph navigation and ranking.
 */

import { loadConfig, type Config } from './config.js';
import { initLogger, createLogger } from './logger/index.js';
import { createServer } from './server/index.js';

// ============================================================================
// Main Entry Point
// ============================================================================

async function main(): Promise<void> {
  let config: Config;

  try {
    // Load configuration
    config = loadConfig();
  } catch (error) {
    // Can't use logger yet since we don't have config
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`Configuration error: ${message}\n`);
    process.stderr.write('\nUsage: Set VAULT_PATH environment variable to your Obsidian vault\n');
    process.stderr.write('  Example: VAULT_PATH=/path/to/vault vault-graph-mcp\n');
    process.exit(1);
  }

  // Initialize logger
  initLogger({
    level: config.logLevel,
    jsonFormat: config.jsonLogs,
  });

  const log = createLogger('main', { vault: config.vaultPath });

  log.info('Starting Vault Graph MCP Server', {
    event: 'startup',
    vaultPath: config.vaultPath,
    logLevel: config.logLevel,
  });

  // Handle shutdown
  const shutdown = (): void => {
    log.info('Shutting down', { event: 'shutdown' });
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  try {
    // Create and start the MCP server
    const server = createServer(config);
    await server.start();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('Server failed to start', { event: 'startup_error', error: message });
    process.exit(1);
  }
}

// Run
main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Fatal error: ${message}\n`);
  process.exit(1);
});
