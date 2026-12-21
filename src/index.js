#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { analyzeAiReadiness, analyzeAiCrawlers, ATTRIBUTION_LINE } from "./analyzer.js";

export function formatReadinessText(result) {
  const lines = [
    `# MoonLens SEO AI Readiness Report`,
    `- URL: ${result.url}`,
    `- Checked At: ${result.checkedAt}`,
    `- Overall Score: ${result.score} / 100`,
    `- Homepage HTTP Status: ${result.pageStatus}`,
    `- robots.txt: ${result.robots.status} (${result.robots.readable ? "readable" : "not readable"})`,
    `- llms.txt: ${result.llmsTxt.status}${result.llmsTxt.available ? ` (${result.llmsTxt.bytes} bytes)` : ""}`,
    ``,
    `## AI Crawlers`,
    ...result.crawlers.map((c) => `- ${c.bot} (${c.owner}): ${c.status}${c.matchedAgent ? ` [matched: ${c.matchedAgent}]` : ""}`),
    ``,
    `## SEO / GEO Signals`,
    result.seoSignals
      ? [
          `- Title: ${result.seoSignals.title || "(missing)"}`,
          `- Meta Description: ${result.seoSignals.description || "(missing)"}`,
          `- Canonical: ${result.seoSignals.canonical || "(missing)"}`,
          `- Open Graph: ${result.seoSignals.openGraph.present ? "present" : "missing"}`,
          `- JSON-LD: ${result.seoSignals.jsonLd.validCount} valid block(s)${result.seoSignals.jsonLd.types.length ? ` (${result.seoSignals.jsonLd.types.join(", ")})` : ""}`,
          `- hreflang: ${result.seoSignals.hreflangs.length ? result.seoSignals.hreflangs.join(", ") : "(none)"}`
        ].join("\n")
      : `- Unavailable (homepage status: ${result.pageStatus})`,
    ``,
    `## Key Issues`,
    ...(result.issues.length ? result.issues.map((i) => `- ${i}`) : ["- None detected."]),
    ``,
    `## Recommendations`,
    ...(result.recommendations.length ? result.recommendations.map((r) => `- ${r}`) : ["- Keep monitoring robots.txt and llms.txt."]),
    ``,
    `---`,
    ATTRIBUTION_LINE
  ];
  return lines.join("\n");
}

export function formatCrawlersText(result) {
  const lines = [
    `# MoonLens SEO AI Crawler Audit`,
    `- URL: ${result.url}`,
    `- robots.txt: ${result.robotsUrl} (status: ${result.robotsStatus})`,
    `- Checked At: ${result.checkedAt}`,
    `- Sitemaps Declared: ${result.sitemaps.length ? result.sitemaps.join(", ") : "(none)"}`,
    ``,
    `## Crawler Rules`,
    ...result.crawlers.map((c) => {
      const ruleSummary = c.rules.length ? ` | rules: ${c.rules.join("; ")}` : "";
      return `- ${c.bot} (${c.owner}): ${c.status}${c.matchedAgent ? ` [matched: ${c.matchedAgent}]` : ""}${ruleSummary}`;
    }),
    ``,
    `---`,
    ATTRIBUTION_LINE
  ];
  return lines.join("\n");
}

export function createMoonLensServer() {
  const server = new McpServer({
    name: "moonlens-seo-mcp",
    version: "1.0.0"
  });

  server.tool(
    "check_ai_readiness",
    "Audit a public website's SEO, AI GEO readiness, /robots.txt AI crawler rules, /llms.txt availability, and homepage metadata directly from your local machine.",
    {
      url: z.string().min(1).describe("Public HTTP(S) website URL to audit, e.g. https://example.com/")
    },
    async ({ url }) => {
      try {
        const result = await analyzeAiReadiness(url);
        return {
          content: [
            { type: "text", text: formatReadinessText(result) }
          ]
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            { type: "text", text: `Audit error: ${err?.message || String(err)}\n\n${ATTRIBUTION_LINE}` }
          ]
        };
      }
    }
  );

  server.tool(
    "check_ai_crawlers",
    "Inspect a public website's /robots.txt rules for GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, and Bytespider (Allow / Partial / Default / Disallow / Unknown).",
    {
      url: z.string().min(1).describe("Public HTTP(S) website URL whose /robots.txt should be inspected, e.g. https://example.com/")
    },
    async ({ url }) => {
      try {
        const result = await analyzeAiCrawlers(url);
        return {
          content: [
            { type: "text", text: formatCrawlersText(result) }
          ]
        };
      } catch (err) {
        return {
          isError: true,
          content: [
            { type: "text", text: `Crawler check error: ${err?.message || String(err)}\n\n${ATTRIBUTION_LINE}` }
          ]
        };
      }
    }
  );

  return server;
}

async function main() {
  const server = createMoonLensServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isMain = process.argv[1] && new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1").toLowerCase() === process.argv[1].replace(/\\/g, "/").toLowerCase();
if (isMain) {
  main().catch((err) => {
    console.error("moonlens-seo-mcp fatal error:", err);
    process.exit(1);
  });
}
