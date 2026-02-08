# Test Vault Structure

This document describes the test vault used to verify all features of the MCP server.

## Purpose

The test vault is designed to cover:
- All link types (WikiLinks, embeds, markdown links)
- Various graph structures (hubs, isolated nodes, cycles)
- Edge cases (broken links, special characters, code blocks)
- Ranking scenarios (high degree nodes, tag overlaps, shared neighbors)

---

## Vault Structure

```
test/vault/
├── DevOps/
│   ├── GitOps.md           # Hub node, links to many
│   ├── FluxCD.md           # High in-degree
│   ├── ArgoCD.md           # High in-degree
│   └── Kubernetes.md       # Central hub
├── Programming/
│   ├── TypeScript.md       # Links with code blocks
│   ├── JavaScript.md       # Related to TypeScript
│   └── Patterns.md         # Design patterns
├── Notes/
│   ├── Daily/
│   │   └── 2024-01-15.md   # Daily note with links
│   └── Ideas.md            # Embed example
├── Orphans/
│   └── Isolated.md         # No links in or out
├── index.md                # Root hub
└── broken-links.md         # Contains broken links
```

---

## Test Scenarios

### Scenario 1: Basic WikiLinks
**File:** `DevOps/GitOps.md`
**Tests:**
- [x] Basic WikiLink extraction: `[[FluxCD]]`
- [x] Alias handling: `[[ArgoCD|Argo]]`
- [x] Section links: `[[Kubernetes#Deployments]]`

### Scenario 2: Embeds
**File:** `Notes/Ideas.md`
**Tests:**
- [x] Embed extraction: `![[GitOps]]`
- [x] Edge type is 'embed' not 'wikilink'

### Scenario 3: Markdown Links
**File:** `Programming/TypeScript.md`
**Tests:**
- [x] Relative markdown links: `[JS](./JavaScript.md)`
- [x] Parent path links: `[Patterns](../DevOps/GitOps.md)`

### Scenario 4: Code Block Filtering
**File:** `Programming/TypeScript.md`
**Tests:**
- [x] Links in fenced code blocks ignored
- [x] Links in inline code ignored: `` `[[NotALink]]` ``

### Scenario 5: Tags
**File:** Various
**Tests:**
- [x] YAML frontmatter tags: `tags: [devops, kubernetes]`
- [x] Inline tags: `#programming`
- [x] Tag Jaccard calculation

### Scenario 6: Broken Links
**File:** `broken-links.md`
**Tests:**
- [x] Detect non-existent targets
- [x] Mark edges as broken

### Scenario 7: Graph Structure
**Tests:**
- [x] Hub detection: `index.md`, `DevOps/Kubernetes.md`
- [x] Isolated node detection: `Orphans/Isolated.md`
- [x] Cycle handling: GitOps -> FluxCD -> Kubernetes -> GitOps

### Scenario 8: Ranking
**Tests:**
- [x] Common neighbors boost score
- [x] High in-degree boost score
- [x] Tag overlap boost score
- [x] Reasons generated correctly

---

## Expected Graph Metrics

| Metric | Expected Value |
|--------|----------------|
| Total nodes | 12 |
| Total edges | ~25 |
| Max in-degree | 5 (Kubernetes.md) |
| Max out-degree | 6 (index.md) |
| Broken links | 2 |
| Isolated nodes | 1 |

---

## Verification Checklist

### Parser Tests
- [ ] All 12 markdown files discovered
- [ ] WikiLinks parsed: 15+
- [ ] Embeds parsed: 2
- [ ] Markdown links parsed: 3
- [ ] Tags extracted: 10+
- [ ] Code block links ignored: 2

### Graph Tests
- [ ] Node count matches file count
- [ ] In/out degree calculated correctly
- [ ] Broken links flagged
- [ ] Cache saves/loads correctly

### Ranking Tests
- [ ] `get_neighbors_ranked("GitOps.md")` returns FluxCD, ArgoCD high
- [ ] Common neighbors calculation correct
- [ ] Tag overlap calculation correct
- [ ] Reasons array populated

### MCP Server Tests
- [ ] `graph.build_index` completes < 100ms
- [ ] `graph.get_neighbors` returns correct set
- [ ] `graph.get_neighbors_ranked` returns sorted results
- [ ] `graph.hubs` returns Kubernetes, index
- [ ] `graph.related` finds 2-hop connections
- [ ] Resources return valid JSON

---

## Running Tests

```bash
# Unit tests
npm test

# Integration test with test vault
npm run test:integration

# Manual verification
npm run dev -- --vault ./test/vault
```
