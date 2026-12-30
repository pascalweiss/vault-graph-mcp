import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import { MarkdownParser, createParser } from '../src/parser/index.js';
import { createScanner } from '../src/scanner/index.js';
import type { FileInfo } from '../src/scanner/index.js';

const TEST_VAULT_PATH = path.join(process.cwd(), 'test/vault');

// Helper to create a mock FileInfo
function mockFileInfo(relativePath: string): FileInfo {
  return {
    absolutePath: path.join(TEST_VAULT_PATH, relativePath),
    relativePath,
    mtime: Date.now(),
    size: 100,
  };
}

describe('MarkdownParser', () => {
  describe('parseContent - WikiLinks', () => {
    it('should extract basic WikiLinks', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'Check out [[Note]] for more info.';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]).toEqual({
        target: 'Note.md',
        type: 'wikilink',
        alias: undefined,
        section: undefined,
      });
    });

    it('should extract WikiLinks with aliases', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'See [[Note|my alias]] here.';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]).toEqual({
        target: 'Note.md',
        type: 'wikilink',
        alias: 'my alias',
        section: undefined,
      });
    });

    it('should extract WikiLinks with sections', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'Jump to [[Note#Section]] for details.';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]).toEqual({
        target: 'Note.md',
        type: 'wikilink',
        alias: undefined,
        section: 'Section',
      });
    });

    it('should extract WikiLinks with sections and aliases', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'See [[Note#Section|alias text]].';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]).toEqual({
        target: 'Note.md',
        type: 'wikilink',
        alias: 'alias text',
        section: 'Section',
      });
    });

    it('should extract WikiLinks with paths', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'Check [[folder/Note]] out.';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]?.target).toBe('folder/Note.md');
    });

    it('should extract multiple WikiLinks', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = '[[Note1]] and [[Note2]] and [[Note3]]';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(3);
      expect(result.links.map((l) => l.target)).toEqual(['Note1.md', 'Note2.md', 'Note3.md']);
    });
  });

  describe('parseContent - Embeds', () => {
    it('should extract embeds', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'Here is an embed: ![[Note]]';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]).toEqual({
        target: 'Note.md',
        type: 'embed',
        alias: undefined,
        section: undefined,
      });
    });

    it('should extract embeds with sections', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = '![[Note#Section]]';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]?.type).toBe('embed');
      expect(result.links[0]?.section).toBe('Section');
    });

    it('should distinguish embeds from WikiLinks', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = '[[Link]] and ![[Embed]]';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(2);
      expect(result.links.find((l) => l.target === 'Link.md')?.type).toBe('wikilink');
      expect(result.links.find((l) => l.target === 'Embed.md')?.type).toBe('embed');
    });
  });

  describe('parseContent - Markdown links', () => {
    it('should extract markdown links', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'See [this note](./other.md) for more.';
      const result = parser.parseContent(content, mockFileInfo('folder/test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]).toEqual({
        target: 'folder/other.md',
        type: 'markdown',
      });
    });

    it('should handle parent path references', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'See [note](../other.md)';
      const result = parser.parseContent(content, mockFileInfo('folder/sub/test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]?.target).toBe('folder/other.md');
    });

    it('should ignore non-md links', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = '[image](./image.png) and [site](https://example.com)';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(0);
    });
  });

  describe('parseContent - Code block filtering', () => {
    it('should ignore links in fenced code blocks', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = `
Real link: [[RealNote]]

\`\`\`typescript
// This should be ignored: [[FakeLink]]
const x = "[[AnotherFake]]";
\`\`\`

Another real link: [[AnotherReal]]
`;
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(2);
      expect(result.links.map((l) => l.target)).toEqual(['RealNote.md', 'AnotherReal.md']);
    });

    it('should ignore links in inline code', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'Real [[Link]] but not `[[InCode]]` this one.';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.links).toHaveLength(1);
      expect(result.links[0]?.target).toBe('Link.md');
    });
  });

  describe('parseContent - Tags', () => {
    it('should extract tags from frontmatter array', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = `---
tags: [devops, kubernetes]
---
# Content`;
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.tags).toContain('devops');
      expect(result.tags).toContain('kubernetes');
    });

    it('should extract inline tags', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = 'Some content #tag1 and #tag2 here.';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.tags).toContain('tag1');
      expect(result.tags).toContain('tag2');
    });

    it('should combine frontmatter and inline tags', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = `---
tags: [frontmatter-tag]
---
Content with #inline-tag`;
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.tags).toContain('frontmatter-tag');
      expect(result.tags).toContain('inline-tag');
    });

    it('should deduplicate tags', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = `---
tags: [duplicate]
---
Also #duplicate here`;
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      const duplicateCount = result.tags.filter((t) => t === 'duplicate').length;
      expect(duplicateCount).toBe(1);
    });

    it('should normalize tags to lowercase', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = '#UpperCase and #lowercase';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.tags).toContain('uppercase');
      expect(result.tags).toContain('lowercase');
    });

    it('should handle nested tags', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = '#parent/child/grandchild';
      const result = parser.parseContent(content, mockFileInfo('test.md'));

      expect(result.tags).toContain('parent/child/grandchild');
    });
  });

  describe('parseContent - Metadata', () => {
    it('should extract title from filename', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = '# Some content';
      const result = parser.parseContent(content, mockFileInfo('MyNote.md'));

      expect(result.title).toBe('MyNote');
    });

    it('should set correct id from path', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const content = '# Content';
      const result = parser.parseContent(content, mockFileInfo('folder/sub/Note.md'));

      expect(result.id).toBe('folder/sub/Note.md');
    });
  });

  describe('parseFile - Integration with test vault', () => {
    it('should parse GitOps.md correctly', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const scanner = createScanner(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: [],
      });

      const fileInfo = scanner.getFileInfo('DevOps/GitOps.md');
      expect(fileInfo).not.toBeNull();

      const result = parser.parseFile(fileInfo!);

      expect(result.id).toBe('DevOps/GitOps.md');
      expect(result.title).toBe('GitOps');
      expect(result.tags).toContain('devops');
      expect(result.tags).toContain('gitops');
      expect(result.tags).toContain('automation');

      // Should have links to FluxCD, ArgoCD, Kubernetes, Patterns
      const targets = result.links.map((l) => l.target);
      expect(targets).toContain('FluxCD.md');
      expect(targets).toContain('ArgoCD.md');
      expect(targets).toContain('Kubernetes.md');
    });

    it('should parse TypeScript.md and ignore code block links', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const scanner = createScanner(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: [],
      });

      const fileInfo = scanner.getFileInfo('Programming/TypeScript.md');
      const result = parser.parseFile(fileInfo!);

      const targets = result.links.map((l) => l.target);

      // Should have markdown links to JavaScript.md and Patterns.md
      expect(targets).toContain('Programming/JavaScript.md');
      expect(targets).toContain('Programming/Patterns.md');

      // Should NOT have the fake links from code blocks
      expect(targets).not.toContain('NotARealLink.md');
      expect(targets).not.toContain('AnotherFakeLink.md');
    });

    it('should parse Ideas.md and detect embeds', () => {
      const parser = createParser(TEST_VAULT_PATH);
      const scanner = createScanner(TEST_VAULT_PATH, {
        includeGlobs: ['**/*.md'],
        excludeGlobs: [],
      });

      const fileInfo = scanner.getFileInfo('Notes/Ideas.md');
      const result = parser.parseFile(fileInfo!);

      const embeds = result.links.filter((l) => l.type === 'embed');
      expect(embeds.length).toBeGreaterThanOrEqual(2);

      const embedTargets = embeds.map((e) => e.target);
      expect(embedTargets).toContain('DevOps/GitOps.md');
      expect(embedTargets).toContain('DevOps/Kubernetes.md');
    });
  });
});
