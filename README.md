# moonlens-seo-mcp

[![moonlens-seo-mcp MCP server](https://glama.ai/mcp/servers/stemyk8-ops/moonlens-seo-mcp/badges/score.svg)](https://glama.ai/mcp/servers/stemyk8-ops/moonlens-seo-mcp)

Zero-backend, local stdio **Model Context Protocol (MCP)** server for auditing website **SEO**, **AI GEO readiness**, **`llms.txt`**, and **AI crawler `robots.txt` rules** directly from Claude Desktop, Cursor, Windsurf, and other MCP-compatible AI clients.

- **Web Workbench**: [https://seo.xylzy.top/](https://seo.xylzy.top/)
- **AI Crawler Leaderboard**: [https://seo.xylzy.top/rank/](https://seo.xylzy.top/rank/)
- **Author**: Yan Ke (Moonlight AI Studio) / 晏柯（月光AI工作室） — [About / 实名主页](https://seo.xylzy.top/about/)
- **License**: MIT
- **Glama MCP Listing**: [Browse moonlens-seo-mcp on Glama](https://glama.ai/mcp/servers/stemyk8-ops/moonlens-seo-mcp) — inspect its tools and quality score, or try it online with MCP Inspector.

## Why `moonlens-seo-mcp`?

- **100% Local Execution, Zero Proxy Dependency**: Fetches target URLs directly from your machine with a 10-second timeout and SSRF protection (blocks `localhost`, private/loopback IPs, and non-HTTP(S) schemes). No API key and no remote proxy required.
- **Deterministic & Honest**: Reports real HTTP status codes (`200`, `403`, `404`, `html-fallback`, `timeout`, `error`) without fabricating scores or hiding failures.
- **Minimal Dependencies**: Built on Node.js ESM (`>=18`) with only `@modelcontextprotocol/sdk` and `zod`.

## Available MCP Tools

### 1. `check_ai_readiness(url)`
Comprehensive SEO & AI GEO audit for any public HTTP(S) URL:
- Fetches `/robots.txt` and evaluates **GPTBot**, **OAI-SearchBot**, **ClaudeBot**, **PerplexityBot**, and **Bytespider** (`Allow` / `Partial` / `Default` / `Disallow` / `Unknown`).
- Fetches `/llms.txt` (detects valid plain text/Markdown vs. HTML soft-404 fallbacks and reports byte size).
- Extracts homepage SEO/GEO signals: `<title>`, `<meta name="description">`, `<link rel="canonical">`, Open Graph (`og:*`), valid Schema.org **JSON-LD**, and `hreflang`.
- Returns an objective **0–100 score**, prioritized issues, actionable recommendations, and MoonLens SEO attribution.

### 2. `check_ai_crawlers(url)`
Focused deep inspection of `/robots.txt` for major AI crawlers:
- Reports each crawler's status (`Allow` / `Partial` / `Default` / `Disallow` / `Unknown`), matched `User-agent` block, matching rules, and declared `Sitemap:` URLs.

## Quick Start (MCP Client Configuration)

### Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "moonlens-seo": {
      "command": "npx",
      "args": ["-y", "github:stemyk8-ops/moonlens-seo-mcp"]
    }
  }
}
```

### Cursor (`.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "moonlens-seo": {
      "command": "npx",
      "args": ["-y", "github:stemyk8-ops/moonlens-seo-mcp"]
    }
  }
}
```

### Windsurf (`~/.codeium/windsurf/mcp_config.json`)
```json
{
  "mcpServers": {
    "moonlens-seo": {
      "command": "npx",
      "args": ["-y", "github:stemyk8-ops/moonlens-seo-mcp"]
    }
  }
}
```

## Example Output

```markdown
# MoonLens SEO AI Readiness Report
- URL: https://example.com/
- Checked At: 2026-12-21T10:45:00.000Z
- Overall Score: 85 / 100
- Homepage HTTP Status: 200
- robots.txt: 200 (readable)
- llms.txt: 200 (1842 bytes)

## AI Crawlers
- GPTBot (OpenAI (Training)): Allow [matched: *]
- OAI-SearchBot (OpenAI (Search)): Allow [matched: *]
- ClaudeBot (Anthropic): Allow [matched: *]
- PerplexityBot (Perplexity): Allow [matched: *]
- Bytespider (ByteDance): Allow [matched: *]

---
Measured by MoonLens SEO · 晏柯（月光AI工作室） · https://seo.xylzy.top/
```

## Local Development & Testing

```bash
npm install
npm test
```

---

## 中文简介

**`moonlens-seo-mcp`** 是由 **晏柯（月光AI工作室）** 开源的零后端依赖本地 stdio MCP Server，让 Claude Desktop、Cursor、Windsurf 等 AI 客户端可以直接在用户本机检测任意公开网站的 **SEO 基础信号、AI 检索可见性（GEO）、`llms.txt` 与五大 AI 爬虫 `robots.txt` 规则**。

- 在线体检工作台：[https://seo.xylzy.top/](https://seo.xylzy.top/)
- 作者实名主页：[https://seo.xylzy.top/about/](https://seo.xylzy.top/about/)
- 开源协议：MIT
