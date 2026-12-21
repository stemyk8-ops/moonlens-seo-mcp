import dns from "node:dns/promises";
import { validatePublicUrl, isBlockedIp } from "./url-guard.js";

export const USER_AGENT = "MoonLensSEO-MCP/1.0 (+https://seo.xylzy.top/)";
export const TIMEOUT_MS = 10000;
export const ATTRIBUTION_LINE = "Measured by MoonLens SEO · 晏柯（月光AI工作室） · https://seo.xylzy.top/";

export const AI_CRAWLERS = [
  { name: "GPTBot", owner: "OpenAI (Training)" },
  { name: "OAI-SearchBot", owner: "OpenAI (Search)" },
  { name: "ClaudeBot", owner: "Anthropic" },
  { name: "PerplexityBot", owner: "Perplexity" },
  { name: "Bytespider", owner: "ByteDance" }
];

function looksLikeHtml(text, contentType = "") {
  const ct = String(contentType || "").toLowerCase();
  const head = String(text || "").trimStart().slice(0, 256).toLowerCase();
  if (head.startsWith("<!doctype html") || head.startsWith("<html") || head.startsWith("<head") || head.startsWith("<meta")) {
    return true;
  }
  return ct.includes("text/html") && (head.includes("<html") || head.includes("<body") || head.includes("<script"));
}

async function assertPublicDns(hostname) {
  const clean = hostname.replace(/^\[|\]$/g, "");
  if (isBlockedIp(clean)) {
    throw new Error(`Blocked private or loopback IP "${hostname}".`);
  }
  try {
    const records = await dns.lookup(clean, { all: true });
    for (const rec of records) {
      if (isBlockedIp(rec.address)) {
        throw new Error(`Hostname "${hostname}" resolves to a private or loopback IP.`);
      }
    }
  } catch (err) {
    if (err?.message?.includes("resolves to a private")) throw err;
    // Let fetch handle actual DNS/network errors so callers get standard status reporting.
  }
}

export async function fetchPublicText(url, { accept = "text/plain, text/html;q=0.9, */*;q=0.5", timeoutMs = TIMEOUT_MS } = {}) {
  const parsed = validatePublicUrl(url);
  await assertPublicDns(parsed.hostname);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(parsed.href, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": USER_AGENT,
        "Accept": accept
      }
    });
    const text = await res.text();
    return {
      ok: true,
      status: res.status,
      finalUrl: res.url || parsed.href,
      contentType: res.headers.get("content-type") || "",
      bytes: Buffer.byteLength(text, "utf8"),
      text
    };
  } catch (err) {
    const isTimeout = err?.name === "AbortError" || err?.name === "TimeoutError" || /timeout|abort/i.test(String(err?.message || ""));
    return {
      ok: false,
      status: isTimeout ? "timeout" : "error",
      error: String(err?.message || "Network error"),
      finalUrl: parsed.href,
      contentType: "",
      bytes: 0,
      text: ""
    };
  } finally {
    clearTimeout(timer);
  }
}

export function parseRobotsTxt(robotsTxt) {
  const lines = String(robotsTxt || "").split(/\r?\n/);
  const groups = [];
  const sitemaps = [];
  let currentAgents = [];
  let currentRules = [];
  let sawRule = false;

  const flush = () => {
    if (currentAgents.length) {
      groups.push({ agents: currentAgents, rules: currentRules });
    }
    currentAgents = [];
    currentRules = [];
    sawRule = false;
  };

  for (const originalLine of lines) {
    const line = originalLine.split("#")[0].trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const val = line.slice(colon + 1).trim();

    if (key === "sitemap") {
      if (val) sitemaps.push(val);
      continue;
    }
    if (key === "user-agent") {
      if (sawRule) flush();
      if (val) currentAgents.push(val.toLowerCase());
      continue;
    }
    if (key === "allow" || key === "disallow") {
      sawRule = true;
      currentRules.push({ type: key, path: val });
    }
  }
  flush();
  return { groups, sitemaps };
}

export function evaluateCrawler(groups, botName) {
  if (!Array.isArray(groups)) {
    return { status: "Unknown", matchedAgent: null, rules: [] };
  }
  const target = botName.toLowerCase();
  const matchingAgents = groups.flatMap((g) => g.agents.filter((a) => a !== "*" && target.startsWith(a)));
  const longestAgent = Math.max(0, ...matchingAgents.map((a) => a.length));
  const exactGroups = longestAgent > 0
    ? groups.filter((g) => g.agents.some((a) => a !== "*" && a.length === longestAgent && target.startsWith(a)))
    : [];
  const starGroups = groups.filter((g) => g.agents.includes("*"));
  const applicable = exactGroups.length ? exactGroups : starGroups;

  if (!applicable.length) {
    return { status: "Default", matchedAgent: null, rules: [] };
  }

  const matchedAgent = exactGroups.length ? botName : "*";
  const rules = applicable.flatMap((g) => g.rules);
  const formattedRules = rules.slice(0, 12).map((r) => `${r.type === "disallow" ? "Disallow" : "Allow"}: ${r.path}`);

  if (!rules.length) {
    return { status: "Default", matchedAgent, rules: [] };
  }

  const nonEmptyDisallows = rules.filter((r) => r.type === "disallow" && r.path !== "");
  const nonEmptyAllows = rules.filter((r) => r.type === "allow" && r.path !== "");
  const hasEmptyDisallow = rules.some((r) => r.type === "disallow" && r.path === "");

  const rootDisallowed = nonEmptyDisallows.some((r) => r.path === "/" || r.path === "/*");
  const rootAllowed = nonEmptyAllows.some((r) => r.path === "/" || r.path === "/*" || r.path === "/$");

  if (rootDisallowed && !rootAllowed) {
    const hasSubpathAllow = nonEmptyAllows.some((r) => r.path !== "/" && r.path !== "/*");
    return { status: hasSubpathAllow ? "Partial" : "Disallow", matchedAgent, rules: formattedRules };
  }
  if (nonEmptyDisallows.length > 0) {
    return { status: "Partial", matchedAgent, rules: formattedRules };
  }
  if (rootAllowed || hasEmptyDisallow || nonEmptyAllows.length > 0) {
    return { status: "Allow", matchedAgent, rules: formattedRules };
  }
  return { status: "Default", matchedAgent, rules: formattedRules };
}

export function extractHtmlSignals(html) {
  const src = String(html || "");
  const titleMatch = src.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const metaDescMatch =
    src.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["'][^>]*>/i) ||
    src.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["'][^>]*>/i);
  const description = metaDescMatch ? metaDescMatch[1].replace(/\s+/g, " ").trim() : "";

  const canonicalMatch =
    src.match(/<link[^>]+rel=["'][^"']*\bcanonical\b[^"']*["'][^>]+href=["']([^"']+)["'][^>]*>/i) ||
    src.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*\bcanonical\b[^"']*["'][^>]*>/i);
  const canonical = canonicalMatch ? canonicalMatch[1].trim() : "";

  const hasOgTitle = /<meta[^>]+property=["']og:title["'][^>]*>/i.test(src);
  const hasOgDescription = /<meta[^>]+property=["']og:description["'][^>]*>/i.test(src);
  const hasOgImage = /<meta[^>]+property=["']og:image["'][^>]*>/i.test(src);

  const jsonLdMatches = [...src.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  let validJsonLdCount = 0;
  const jsonLdTypes = [];
  for (const m of jsonLdMatches) {
    try {
      const parsed = JSON.parse(m[1]);
      validJsonLdCount += 1;
      const nodes = Array.isArray(parsed?.["@graph"]) ? parsed["@graph"] : [parsed];
      for (const n of nodes) {
        if (n?.["@type"]) jsonLdTypes.push(String(n["@type"]));
      }
    } catch {
      // ignore invalid JSON-LD block
    }
  }

  const hreflangMatches = [...src.matchAll(/<link[^>]+rel=["']alternate["'][^>]+hreflang=["']([^"']+)["'][^>]*>/gi)];
  const hreflangs = [...new Set(hreflangMatches.map((m) => m[1].trim()))];

  return {
    title,
    description,
    canonical,
    openGraph: {
      present: hasOgTitle || hasOgDescription || hasOgImage,
      title: hasOgTitle,
      description: hasOgDescription,
      image: hasOgImage
    },
    jsonLd: {
      count: jsonLdMatches.length,
      validCount: validJsonLdCount,
      types: [...new Set(jsonLdTypes)]
    },
    hreflangs
  };
}

export function computeReadinessScore({ robotsReadable, llmsAvailable, crawlerResults, htmlSignals }) {
  // 1. robots.txt readability (15 pts)
  const robotsScore = robotsReadable ? 15 : 0;

  // 2. AI crawlers access (30 pts: 6 pts each for 5 bots)
  const botPoints = { Allow: 6, Default: 5, Partial: 4, Unknown: 0, Disallow: 0 };
  const crawlerScore = crawlerResults.reduce((sum, c) => sum + (botPoints[c.status] ?? 0), 0);

  // 3. llms.txt availability (20 pts)
  const llmsScore = llmsAvailable ? 20 : 0;

  // 4. Homepage SEO/GEO signals (35 pts)
  let pageScore = 0;
  if (htmlSignals) {
    if (htmlSignals.title) pageScore += 8;
    if (htmlSignals.description) pageScore += 8;
    if (htmlSignals.canonical) pageScore += 6;
    if (htmlSignals.openGraph?.present) pageScore += 5;
    if (htmlSignals.jsonLd?.validCount > 0) pageScore += 8;
  }

  return Math.max(0, Math.min(100, robotsScore + crawlerScore + llmsScore + pageScore));
}

export async function analyzeAiCrawlers(rawUrl, fetcher = fetchPublicText) {
  const parsed = validatePublicUrl(rawUrl);
  const robotsUrl = `${parsed.origin}/robots.txt`;
  const robotsRes = await fetcher(robotsUrl, { accept: "text/plain, */*;q=0.5" });

  let robotsStatus = robotsRes.status;
  let robotsReadable = false;
  let parsedRobots = { groups: [], sitemaps: [] };

  if (robotsRes.ok && robotsRes.status === 200) {
    if (looksLikeHtml(robotsRes.text, robotsRes.contentType) && !/user-agent\s*:/i.test(robotsRes.text)) {
      robotsStatus = "html-fallback";
    } else {
      robotsReadable = true;
      parsedRobots = parseRobotsTxt(robotsRes.text);
    }
  }

  const crawlers = AI_CRAWLERS.map((bot) => {
    const evalRes = robotsReadable ? evaluateCrawler(parsedRobots.groups, bot.name) : { status: "Unknown", matchedAgent: null, rules: [] };
    return {
      bot: bot.name,
      owner: bot.owner,
      status: evalRes.status,
      matchedAgent: evalRes.matchedAgent,
      rules: evalRes.rules
    };
  });

  return {
    url: parsed.href,
    robotsUrl,
    checkedAt: new Date().toISOString(),
    robotsStatus,
    robotsReadable,
    sitemaps: parsedRobots.sitemaps,
    crawlers,
    attribution: ATTRIBUTION_LINE
  };
}

export async function analyzeAiReadiness(rawUrl, fetcher = fetchPublicText) {
  const parsed = validatePublicUrl(rawUrl);
  const robotsUrl = `${parsed.origin}/robots.txt`;
  const llmsUrl = `${parsed.origin}/llms.txt`;

  const [pageRes, robotsRes, llmsRes] = await Promise.all([
    fetcher(parsed.href, { accept: "text/html, application/xhtml+xml;q=0.9, */*;q=0.5" }),
    fetcher(robotsUrl, { accept: "text/plain, */*;q=0.5" }),
    fetcher(llmsUrl, { accept: "text/plain, text/markdown, */*;q=0.5" })
  ]);

  let robotsStatus = robotsRes.status;
  let robotsReadable = false;
  let parsedRobots = { groups: [], sitemaps: [] };
  if (robotsRes.ok && robotsRes.status === 200) {
    if (looksLikeHtml(robotsRes.text, robotsRes.contentType) && !/user-agent\s*:/i.test(robotsRes.text)) {
      robotsStatus = "html-fallback";
    } else {
      robotsReadable = true;
      parsedRobots = parseRobotsTxt(robotsRes.text);
    }
  }

  let llmsStatus = llmsRes.status;
  let llmsAvailable = false;
  let llmsBytes = 0;
  if (llmsRes.ok && llmsRes.status === 200) {
    if (looksLikeHtml(llmsRes.text, llmsRes.contentType) || llmsRes.bytes === 0) {
      llmsStatus = llmsRes.bytes === 0 ? "empty" : "html-fallback";
    } else {
      llmsAvailable = true;
      llmsBytes = llmsRes.bytes;
    }
  }

  const crawlers = AI_CRAWLERS.map((bot) => {
    const evalRes = robotsReadable ? evaluateCrawler(parsedRobots.groups, bot.name) : { status: "Unknown", matchedAgent: null, rules: [] };
    return { bot: bot.name, owner: bot.owner, status: evalRes.status, matchedAgent: evalRes.matchedAgent };
  });

  const htmlSignals = pageRes.ok && pageRes.status === 200 ? extractHtmlSignals(pageRes.text) : null;
  const score = computeReadinessScore({ robotsReadable, llmsAvailable, crawlerResults: crawlers, htmlSignals });

  const issues = [];
  const recommendations = [];

  if (!robotsReadable) {
    issues.push(`robots.txt is not readable (status: ${robotsStatus}).`);
    recommendations.push("Publish a valid plain-text /robots.txt at your site root.");
  }
  const blockedBots = crawlers.filter((c) => c.status === "Disallow").map((c) => c.bot);
  if (blockedBots.length) {
    issues.push(`AI crawlers explicitly disallowed: ${blockedBots.join(", ")}.`);
    recommendations.push(`Review User-agent rules in /robots.txt if you want ${blockedBots.join(", ")} to index or cite your pages.`);
  }
  if (!llmsAvailable) {
    issues.push(`llms.txt not detected (status: ${llmsStatus}).`);
    recommendations.push("Add a concise Markdown /llms.txt at the site root summarizing key pages for LLMs.");
  }
  if (!htmlSignals) {
    issues.push(`Homepage HTML could not be fetched (status: ${pageRes.status}).`);
  } else {
    if (!htmlSignals.title) {
      issues.push("Missing <title> tag on target page.");
      recommendations.push("Add a descriptive <title> (30–60 characters).");
    }
    if (!htmlSignals.description) {
      issues.push("Missing <meta name=\"description\">.");
      recommendations.push("Add a concise meta description (80–160 characters).");
    }
    if (!htmlSignals.canonical) {
      issues.push("Missing <link rel=\"canonical\">.");
      recommendations.push("Declare an absolute canonical URL in <head>.");
    }
    if (!htmlSignals.openGraph.present) {
      issues.push("Missing Open Graph (og:*) metadata.");
      recommendations.push("Add og:title, og:description, and og:image tags.");
    }
    if (htmlSignals.jsonLd.validCount === 0) {
      issues.push("No valid JSON-LD structured data found.");
      recommendations.push("Embed valid Schema.org JSON-LD (<script type=\"application/ld+json\">).");
    }
  }

  return {
    url: parsed.href,
    checkedAt: new Date().toISOString(),
    score,
    pageStatus: pageRes.status,
    robots: {
      url: robotsUrl,
      status: robotsStatus,
      readable: robotsReadable,
      sitemaps: parsedRobots.sitemaps
    },
    llmsTxt: {
      url: llmsUrl,
      status: llmsStatus,
      available: llmsAvailable,
      bytes: llmsBytes
    },
    crawlers,
    seoSignals: htmlSignals,
    issues,
    recommendations,
    attribution: ATTRIBUTION_LINE
  };
}
