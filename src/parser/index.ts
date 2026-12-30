/**
 * Markdown parser for Obsidian vault files
 *
 * Extracts links, embeds, and metadata from markdown files.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import matter from 'gray-matter';
import type { ParsedLink, ParsedFile } from '../types.js';
import type { FileInfo } from '../scanner/index.js';
import { createLogger } from '../logger/index.js';

// ============================================================================
// Regex Patterns
// ============================================================================

// Match fenced code blocks (``` ... ```) and inline code (` ... `)
const CODE_BLOCK_REGEX = /```[\s\S]*?```|`[^`\n]+`/g;

// WikiLink: [[Target]] or [[Target|Alias]] or [[Target#Section]] or [[Target#Section|Alias]]
// Negative lookbehind (?<!!) to exclude embeds
const WIKILINK_REGEX = /(?<!!)\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g;

// Embed: ![[Target]] or ![[Target#Section]]
const EMBED_REGEX = /!\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g;

// Markdown link: [Text](path.md) - only .md files
const MD_LINK_REGEX = /\[([^\]]+)\]\(([^)]+\.md)\)/g;

// Inline tag: #tag (not inside links, not ##heading)
const INLINE_TAG_REGEX = /(?:^|\s)#([a-zA-Z][a-zA-Z0-9_/-]*)/g;

// ============================================================================
// Parser Implementation
// ============================================================================

export class MarkdownParser {
  private vaultPath: string;
  private log = createLogger('parser');

  constructor(vaultPath: string) {
    this.vaultPath = vaultPath;
    this.log = createLogger('parser', { vault: vaultPath });
  }

  /**
   * Parse a single markdown file
   */
  parseFile(fileInfo: FileInfo): ParsedFile {
    const content = fs.readFileSync(fileInfo.absolutePath, 'utf-8');
    return this.parseContent(content, fileInfo);
  }

  /**
   * Parse markdown content (for testing)
   */
  parseContent(content: string, fileInfo: FileInfo): ParsedFile {
    // Parse frontmatter
    const { data: frontmatter, content: bodyContent } = matter(content);

    // Extract tags from frontmatter
    const frontmatterTags = this.extractFrontmatterTags(frontmatter);

    // Remove code blocks before extracting links
    const contentWithoutCode = this.removeCodeBlocks(bodyContent);

    // Extract links
    const links = this.extractLinks(contentWithoutCode, fileInfo.relativePath);

    // Extract inline tags (from content without code blocks)
    const inlineTags = this.extractInlineTags(contentWithoutCode);

    // Combine and deduplicate tags
    const allTags = [...new Set([...frontmatterTags, ...inlineTags])];

    // Get title from filename
    const title = path.basename(fileInfo.relativePath, '.md');

    return {
      id: fileInfo.relativePath,
      title,
      tags: allTags,
      mtime: fileInfo.mtime,
      links,
      content: bodyContent,
    };
  }

  /**
   * Remove code blocks from content to avoid false link matches
   */
  private removeCodeBlocks(content: string): string {
    return content.replace(CODE_BLOCK_REGEX, '');
  }

  /**
   * Extract all links from content
   */
  private extractLinks(content: string, sourceFile: string): ParsedLink[] {
    const links: ParsedLink[] = [];

    // Extract WikiLinks
    for (const match of content.matchAll(WIKILINK_REGEX)) {
      const [, target, section, alias] = match;
      if (target) {
        links.push({
          target: this.resolveWikiLink(target, sourceFile),
          type: 'wikilink',
          alias: alias || undefined,
          section: section || undefined,
        });
      }
    }

    // Extract Embeds
    for (const match of content.matchAll(EMBED_REGEX)) {
      const [, target, section, alias] = match;
      if (target) {
        links.push({
          target: this.resolveWikiLink(target, sourceFile),
          type: 'embed',
          alias: alias || undefined,
          section: section || undefined,
        });
      }
    }

    // Extract Markdown links
    for (const match of content.matchAll(MD_LINK_REGEX)) {
      const [, , href] = match;
      if (href) {
        links.push({
          target: this.resolveMarkdownLink(href, sourceFile),
          type: 'markdown',
        });
      }
    }

    return links;
  }

  /**
   * Resolve WikiLink target to a file path
   *
   * Obsidian WikiLinks can be:
   * - Just the filename: [[Note]] -> Note.md
   * - With path: [[folder/Note]] -> folder/Note.md
   */
  private resolveWikiLink(target: string, _sourceFile: string): string {
    // Trim whitespace
    const trimmed = target.trim();

    // If already has .md extension, use as-is
    if (trimmed.endsWith('.md')) {
      return this.normalizePath(trimmed);
    }

    // Add .md extension
    return this.normalizePath(trimmed + '.md');
  }

  /**
   * Resolve relative markdown link to absolute vault path
   */
  private resolveMarkdownLink(href: string, sourceFile: string): string {
    // Get directory of source file
    const sourceDir = path.dirname(sourceFile);

    // Resolve relative path
    const resolved = path.join(sourceDir, href);

    // Normalize
    return this.normalizePath(resolved);
  }

  /**
   * Extract tags from frontmatter
   */
  private extractFrontmatterTags(frontmatter: Record<string, unknown>): string[] {
    const tags: string[] = [];

    // Handle 'tags' field (can be array or string)
    const rawTags = frontmatter['tags'];
    if (Array.isArray(rawTags)) {
      for (const tag of rawTags) {
        if (typeof tag === 'string') {
          tags.push(this.normalizeTag(tag));
        }
      }
    } else if (typeof rawTags === 'string') {
      // Single tag or comma-separated
      for (const tag of rawTags.split(',')) {
        tags.push(this.normalizeTag(tag.trim()));
      }
    }

    // Also check 'tag' field (singular)
    const rawTag = frontmatter['tag'];
    if (typeof rawTag === 'string') {
      tags.push(this.normalizeTag(rawTag));
    }

    return tags.filter((t) => t.length > 0);
  }

  /**
   * Extract inline tags from content
   */
  private extractInlineTags(content: string): string[] {
    const tags: string[] = [];

    for (const match of content.matchAll(INLINE_TAG_REGEX)) {
      const [, tag] = match;
      if (tag) {
        tags.push(this.normalizeTag(tag));
      }
    }

    return tags;
  }

  /**
   * Normalize tag (lowercase, remove # prefix)
   */
  private normalizeTag(tag: string): string {
    return tag.toLowerCase().replace(/^#/, '').trim();
  }

  /**
   * Normalize file path
   */
  private normalizePath(filePath: string): string {
    // Normalize separators and remove leading ./
    return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
  }
}

/**
 * Create a parser instance
 */
export function createParser(vaultPath: string): MarkdownParser {
  return new MarkdownParser(vaultPath);
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Check if a path looks like it should be a markdown file
 */
export function isMarkdownPath(filePath: string): boolean {
  return filePath.endsWith('.md');
}

/**
 * Get the title from a file path
 */
export function getTitleFromPath(filePath: string): string {
  return path.basename(filePath, '.md');
}
