import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { validatePublicUrl } from "../src/url-guard.js";
import {
  parseRobotsTxt,
  evaluateCrawler,
  computeReadinessScore,
  analyzeAiReadiness,
  analyzeAiCrawlers,
  ATTRIBUTION_LINE
} from "../src/analyzer.js";
import { formatReadinessText, formatCrawlersText } from "../src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("validatePublicUrl blocks SSRF targets, private IPs, and non-HTTP(S) protocols", () => {
  assert.equal(validatePublicUrl("https://seo.xylzy.top/").hostname, "seo.xylzy.top");
  assert.equal(validatePublicUrl("http://example.com/page").hostname, "example.com");

  const blocked = [
    "",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "ftp://example.com/a",
    "https://user:pass@example.com/",
    "http://localhost:8080/",
    "http://127.0.0.1/",
    "http://10.0.0.1/",
    "http://172.16.0.5/",
    "http://192.168.1.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://metadata.google.internal/",
    "http://intranet.local/"
  ];
  for (const url of blocked) {
    assert.throws(() => validatePublicUrl(url), `Expected SSRF URL to be blocked: ${url}`);
  }
});

test("parseRobotsTxt and evaluateCrawler classify Allow, Partial, Default, and Disallow", () => {
  const robots = `
    User-agent: GPTBot
    Disallow: /

    User-agent: ClaudeBot
    Disallow: /private/

    User-agent: OAI-SearchBot
    Allow: /

    User-agent: *
    Disallow:
    Sitemap: https://example.com/sitemap.xml
  `;
  const parsed = parseRobotsTxt(robots);
  assert.deepEqual(parsed.sitemaps, ["https://example.com/sitemap.xml"]);
  assert.equal(evaluateCrawler(parsed.groups, "GPTBot").status, "Disallow");
  assert.equal(evaluateCrawler(parsed.groups, "ClaudeBot").status, "Partial");
  assert.equal(evaluateCrawler(parsed.groups, "OAI-SearchBot").status, "Allow");
  assert.equal(evaluateCrawler(parsed.groups, "PerplexityBot").status, "Allow");

  const emptyParsed = parseRobotsTxt("");
  assert.equal(evaluateCrawler(emptyParsed.groups, "GPTBot").status, "Default");
});

test("computeReadinessScore and analyzers produce deterministic scores with real-name attribution", async () => {
  const mockFetch = async (url) => {
    if (url.endsWith("/robots.txt")) {
      return { ok: true, status: 200, contentType: "text/plain", bytes: 42, text: "User-agent: *\nAllow: /\nSitemap: https://demo.example/sitemap.xml" };
    }
    if (url.endsWith("/llms.txt")) {
      return { ok: true, status: 200, contentType: "text/plain", bytes: 120, text: "# Demo Site\n> Summary" };
    }
    return {
      ok: true,
      status: 200,
      contentType: "text/html",
      bytes: 400,
      text: `<!doctype html><html><head>
        <title>Demo Site</title>
        <meta name="description" content="Demo description">
        <link rel="canonical" href="https://demo.example/">
        <meta property="og:title" content="Demo Site">
        <link rel="alternate" hreflang="en" href="https://demo.example/">
        <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Demo"}</script>
      </head><body><h1>Demo</h1></body></html>`
    };
  };

  const readiness = await analyzeAiReadiness("https://demo.example/", mockFetch);
  assert.equal(readiness.score, 100);
  assert.equal(readiness.llmsTxt.available, true);
  assert.equal(readiness.llmsTxt.bytes, 120);
  assert.equal(readiness.attribution, ATTRIBUTION_LINE);
  assert.ok(readiness.attribution.includes("晏柯（月光AI工作室）"));
  assert.ok(formatReadinessText(readiness).includes(ATTRIBUTION_LINE));

  const crawlers = await analyzeAiCrawlers("https://demo.example/", mockFetch);
  assert.equal(crawlers.robotsReadable, true);
  assert.equal(crawlers.crawlers.length, 5);
  assert.ok(formatCrawlersText(crawlers).includes(ATTRIBUTION_LINE));

  assert.equal(
    computeReadinessScore({
      robotsReadable: false,
      llmsAvailable: false,
      crawlerResults: [{ status: "Unknown" }],
      htmlSignals: null
    }),
    0
  );
});

test("stdio MCP server responds to initialize and tools/list with both MoonLens tools", async () => {
  const child = spawn(process.execPath, [path.join(root, "src/index.js")], {
    stdio: ["pipe", "pipe", "pipe"]
  });

  const responses = new Map();
  let buffer = "";

  const waitForId = (id, timeoutMs = 8000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for JSON-RPC id=${id}`)), timeoutMs);
    const check = () => {
      if (responses.has(id)) {
        clearTimeout(timer);
        resolve(responses.get(id));
      } else {
        setTimeout(check, 20);
      }
    };
    check();
  });

  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const msg = JSON.parse(trimmed);
        if (msg.id !== undefined) responses.set(msg.id, msg);
      } catch {
        // ignore non-json lines
      }
    }
  });

  try {
    child.stdin.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "smoke-test", version: "1.0.0" }
        }
      })}\n`
    );

    const initResp = await waitForId(1);
    assert.ok(initResp.result?.serverInfo?.name === "moonlens-seo-mcp", `Unexpected serverInfo: ${JSON.stringify(initResp)}`);

    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`);

    const listResp = await waitForId(2);
    const tools = listResp.result?.tools || [];
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, ["check_ai_crawlers", "check_ai_readiness"]);
    for (const t of tools) {
      assert.equal(t.inputSchema?.type, "object");
      assert.ok(t.inputSchema?.properties?.url, `${t.name} missing url parameter in inputSchema`);
    }
  } finally {
    child.kill();
  }
});
