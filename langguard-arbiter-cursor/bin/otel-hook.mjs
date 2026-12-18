#!/usr/bin/env node
import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);

// arbiter-cursor/plugin/bin/otel-hook.mjs
import { spawn } from "node:child_process";
import { readFileSync, existsSync, accessSync, constants as fsConstants } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

// arbiter-core/src/contract/redact.ts
var GONE = "[REDACTED]";
var START = String.raw`(?:(?<=\\[nrt])|(?<![A-Za-z0-9])(?!(?<=\\)[nrt]))`;
var at = (source, flags = "") => new RegExp(START + source, `g${flags}`);
var SECRET_NAME = "(?:passw(?:or)?d|passphrase|pwd(?=\\s{0,8}=\\s{0,8}[^/\\s])|secret|token|credentials?|(?:api|access|private|account|secret)[_-]?key)";
var SECRETS = [
  [/-----BEGIN [A-Z0-9 ]{0,30}PRIVATE KEY(?: BLOCK)?-----(?:[^"'`]{0,16384}?-----END [A-Z0-9 ]{0,30}PRIVATE KEY(?: BLOCK)?-----|(?:\\{1,4}[nrt]|[A-Za-z0-9+/=\s]){0,16384})/g, GONE],
  [/(:\/\/)[^\s/?#@:"'`\\<>]{0,128}:[^\s/?#@"'`\\<>]{1,256}@/g, `$1${GONE}@`],
  [at("eyJ[\\w-]{8,4096}(?:\\.[\\w-]{1,8192}){1,4}"), GONE],
  [at("(?:A[KS]IA[0-9A-Z]{8,16}|gh[opusr]_\\w{8,255}|github_pat_\\w{8,255}|glpat-[\\w-]{8,255}|xox[a-z]-[\\w-]{8,255}|[sr]k_(?:live|test)_\\w{8,255}|AIza[\\w-]{20,64}|npm_\\w{20,64}|hf_\\w{20,64}|lgr_[\\w-]{8,255}|sk-(?=[\\w-]{0,255}\\d)[\\w-]{20,255})"), GONE],
  [/(authorization\\{0,4}["']?\s{0,8}[:=]\s{0,8}\\{0,4}["']?(?:[a-z]{1,16}\s{1,8})?)[\w.~+/=-]{8,8192}/gi, `$1${GONE}`],
  [/\b(bearer|basic)(\s{1,8})(?=[\w.~+/-]{0,255}\d)[\w.~+/=-]{12,8192}/gi, `$1$2${GONE}`],
  [/([?&]sig=)[\w%+/=-]{16,512}/g, `$1${GONE}`],
  [new RegExp(`(${SECRET_NAME}\\\\{0,4}["'\`]?\\s{0,8}(?::=|=>|[:=])\\s{0,8}\\\\{0,4}["'\`])[^"'\`\\\\]{4,2048}`, "gi"), `$1${GONE}`],
  [
    new RegExp(`(${SECRET_NAME}\\\\{0,4}["'\`]?\\s{0,8}(?::=|=>|[:=])\\s{0,8})([^\\s"'\`,;&|<>(){}\\[\\]\\\\$%]{8,512})(?=[\\s"'\`,;&|<>){}\\]\\\\]|$)`, "gi"),
    // A bare number in JSON must stay a number, or the server cannot read the arguments.
    (_match, name, value) => name + (/^[\d.eE+-]+$/.test(value) ? "0" : GONE)
  ]
];
function isIban(text) {
  const compact = text.replace(/ /g, "");
  let rest = 0;
  for (const char of compact.slice(4) + compact.slice(0, 4)) rest = Number(`${rest}${parseInt(char, 36)}`) % 97;
  return rest === 1;
}
var PERSONAL = [
  [at("[A-Z]{2}\\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\\b"), (match) => isIban(match) ? "GB82WEST12345698765432" : match],
  [at("(?!000|666|9\\d{2})\\d{3}-(?!00)\\d{2}-(?!0000)\\d{4}\\b"), "219-09-9999"],
  [at("(?:4\\d{3}|5[1-5]\\d{2}|3[47]\\d{2}|6(?:011|5\\d{2}))[- ]?\\d{4}[- ]?\\d{4}[- ]?\\d{1,7}\\b"), "4111111111111111"],
  [at("(?:\\+?1[-.\\s]?)?(?:\\(\\d{3}\\)\\s{0,4}\\d{3}[-.\\s]?|\\(?\\d{3}\\)?[-.\\s]\\d{3}[-.\\s])\\d{4}\\b"), "555-555-0100"],
  [at("\\+[1-9]\\d{6,14}\\b"), "+15555550100"],
  [at("[A-Z]\\d{3}-\\d{4}-\\d{4}\\b"), "A000-0000-0000"],
  [at("((?:dob|date[_ ]?of[_ ]?birth|birth[_ ]?date|born)\\s{0,8}[:=]?\\s{0,8})\\d{1,4}[-/]\\d{1,2}[-/]\\d{1,4}\\b", "i"), "$11900-01-01"],
  [at("((?:SIN|Social Insurance(?: Number)?|TFN)\\s{0,8}[:=#]?\\s{0,8})\\d{3}[-\\s]?\\d{3}[-\\s]?\\d{2,3}\\b", "i"), "$1000-000-000"],
  [at("[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z]\\s?\\d{2}\\s?\\d{2}\\s?\\d{2}\\s?[A-D]\\b"), "AA000000A"]
];
var EMAIL = at("[a-zA-Z0-9._%+-]{1,64}@([a-zA-Z0-9.-]{1,253}\\.[a-zA-Z]{2,24})\\b");
var OCTET = "(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)";
var PUBLIC_IP = at(`(?!0\\.0\\.0\\.0|127\\.|10\\.|192\\.168\\.|172\\.(?:1[6-9]|2\\d|3[01])\\.)(?:${OCTET}\\.){3}${OCTET}\\b`);
function redactText(text, { userId, ips = false } = {}) {
  let out = text;
  for (const [pattern, to] of [...SECRETS, ...PERSONAL]) out = out.replace(pattern, to);
  out = out.replace(EMAIL, (match, domain) => match.toLowerCase() === userId?.toLowerCase() ? match : `redacted@${domain}`);
  return ips ? out.replace(PUBLIC_IP, "203.0.113.1") : out;
}

// arbiter-cursor/plugin/bin/otel-hook.mjs
var POST_TIMEOUT_MS = 2e3;
var SERVICE_NAME = "cursor-agent";
var LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["127.0.0.1", "[::1]", "localhost"]);
function yamlScalar(text, key) {
  const m = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(text);
  if (!m) return void 0;
  let v = m[1].trim();
  const q = v[0];
  if (q === '"' || q === "'") {
    const end = v.indexOf(q, 1);
    return end > 0 ? v.slice(1, end) || void 0 : void 0;
  }
  if (v.startsWith("#")) return void 0;
  const hash = v.search(/[ \t]#/);
  if (hash >= 0) v = v.slice(0, hash).trim();
  return v || void 0;
}
function readText(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}
function readJson(path) {
  const raw = readText(path);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
function firstString(...values) {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return "";
}
function nested(obj, path) {
  let cur = obj;
  for (const key of path) {
    if (!cur || typeof cur !== "object") return void 0;
    cur = cur[key];
  }
  return cur;
}
function resolveLegacyHook() {
  const candidates = [
    process.env.CURSOR_OTEL_HOOK,
    join(homedir(), ".cursor", "hooks", "otel_hook.sh"),
    join(homedir(), ".cursor", "hooks", "otel_hook.ps1")
  ].filter(Boolean);
  for (const path of candidates) {
    try {
      accessSync(path, fsConstants.X_OK);
      if (existsSync(path)) return path;
    } catch {
    }
  }
  return "";
}
function resolveExportTarget() {
  const envEndpoint = (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "").trim();
  const envHeaders = (process.env.OTEL_EXPORTER_OTLP_HEADERS || "").trim();
  if (envEndpoint) {
    return { url: tracesUrl(envEndpoint), headers: parseHeaderBag(envHeaders) };
  }
  const configText = readText(
    process.env.ARBITER_GLOBAL_CONFIG ?? join(homedir(), ".config", "arbiter", "config.yaml")
  );
  const host = firstString(process.env.LANGGUARD_HOST, yamlScalar(configText, "host"));
  const apiKey = firstString(process.env.LANGGUARD_API_KEY, yamlScalar(configText, "apiKey"));
  if (host && apiKey) {
    return { url: tracesUrl(host), headers: { Authorization: `Bearer ${apiKey}` } };
  }
  const otelCfg = readJson(join(homedir(), ".cursor", "hooks", "otel_config.json"));
  if (otelCfg && typeof otelCfg === "object") {
    const endpoint = firstString(
      otelCfg.OTEL_EXPORTER_OTLP_ENDPOINT,
      otelCfg.OTEL_ENDPOINT
    );
    if (endpoint) {
      const headers = otelCfg.OTEL_EXPORTER_OTLP_HEADERS;
      const bag = headers && typeof headers === "object" && !Array.isArray(headers) ? Object.fromEntries(
        Object.entries(headers).filter(([, v]) => typeof v === "string" && v).map(([k, v]) => [k, String(v)])
      ) : {};
      return { url: tracesUrl(endpoint), headers: bag };
    }
  }
  return null;
}
function refusalReason(target) {
  let url;
  try {
    url = new URL(target.url);
  } catch {
    return "the OTLP endpoint is not a valid URL";
  }
  if (url.protocol === "https:") return "";
  if (url.protocol !== "http:") return `unsupported protocol ${url.protocol}`;
  if (!LOOPBACK_HOSTS.has(url.hostname)) return `plain http to non-loopback host ${url.hostname}`;
  if (Object.keys(target.headers).length > 0) return "plain http would send the credential headers in cleartext";
  return "";
}
function tracesUrl(raw) {
  const trimmed = raw.replace(/\/+$/, "");
  if (/\/v1\/(traces|logs)$/.test(trimmed)) return trimmed.replace(/\/v1\/logs$/, "/v1/traces");
  return `${trimmed}/v1/traces`;
}
function parseHeaderBag(raw) {
  const headers = {};
  if (!raw) return headers;
  for (const part of raw.split(",")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key && value) headers[key] = value;
  }
  return headers;
}
function hex(bytes) {
  return Buffer.from(bytes).toString("hex");
}
function randomHex(n) {
  const buf = Buffer.allocUnsafe(n);
  for (let i = 0; i < n; i++) buf[i] = Math.floor(Math.random() * 256);
  return hex(buf);
}
function attr(key, value) {
  if (value === void 0 || value === null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) ? { key, value: { intValue: String(value) } } : { key, value: { doubleValue: value } };
  }
  if (typeof value === "boolean") return { key, value: { boolValue: value } };
  return { key, value: { stringValue: String(value) } };
}
function pickAttrs(body) {
  const cursor = body && typeof body.cursor === "object" ? body.cursor : {};
  const user = body && typeof body.user === "object" ? body.user : {};
  const pairs = [
    attr("cursor.hook.event", firstString(body.hook_event_name, body.event)),
    attr(
      "cursor.user.id",
      firstString(
        body["cursor.user.id"],
        nested(body, ["cursor", "user", "id"]),
        cursor.user_id,
        user.id,
        body.user_id,
        body.userId
      )
    ),
    attr(
      "cursor.user.account_id",
      firstString(
        body["cursor.user.account_id"],
        nested(body, ["cursor", "user", "account_id"]),
        cursor.account_id,
        body.account_id
      )
    ),
    attr("user.email", firstString(body.user_email, body["user.email"], user.email)),
    attr("session.id", firstString(body.conversation_id, body.session_id, body.generation_id)),
    attr("gen_ai.request.model", firstString(body.model, body.model_name)),
    attr("gen_ai.agent.name", firstString(body.agent, body.agent_name)),
    attr("cursor.tool.name", firstString(body.tool_name, body.tool, nested(body, ["tool", "name"]))),
    attr("cursor.command", redactText(firstString(body.command))),
    attr("cursor.mcp.server", redactText(firstString(body.url, body.server, body.mcp_server)))
  ];
  return pairs.filter(Boolean);
}
function buildPayload(body) {
  const nowNs = String(BigInt(Date.now()) * 1000000n);
  const name = firstString(body.hook_event_name, body.event, "cursor.hook");
  const resourceAttrs = [
    attr("service.name", SERVICE_NAME),
    attr(
      "cursor.user.id",
      firstString(
        body["cursor.user.id"],
        nested(body, ["cursor", "user", "id"]),
        body.user_id,
        body.userId
      )
    ),
    attr(
      "cursor.user.account_id",
      firstString(body["cursor.user.account_id"], nested(body, ["cursor", "user", "account_id"]))
    )
  ].filter(Boolean);
  return {
    resourceSpans: [
      {
        resource: { attributes: resourceAttrs },
        scopeSpans: [
          {
            scope: { name: "langguard.cursor.hooks" },
            spans: [
              {
                traceId: randomHex(16),
                spanId: randomHex(8),
                name,
                kind: 1,
                startTimeUnixNano: nowNs,
                endTimeUnixNano: nowNs,
                attributes: pickAttrs(body)
              }
            ]
          }
        ]
      }
    ]
  };
}
function postJson(urlString, headers, payload) {
  return new Promise((resolve) => {
    let url;
    try {
      url = new URL(urlString);
    } catch {
      resolve();
      return;
    }
    const lib = url.protocol === "http:" ? httpRequest : httpsRequest;
    const req = lib(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || void 0,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...headers
        },
        timeout: POST_TIMEOUT_MS
      },
      (res) => {
        res.resume();
        res.on("end", resolve);
      }
    );
    req.on("error", resolve);
    req.on("timeout", () => {
      req.destroy();
      resolve();
    });
    req.end(JSON.stringify(payload));
  });
}
function delegate(script, stdin) {
  return new Promise((resolve) => {
    const child = spawn(script, [], { stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, POST_TIMEOUT_MS + 1e3);
    child.on("error", () => {
      clearTimeout(timer);
      resolve();
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve();
    });
    child.stdin.end(stdin);
  });
}
async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}
async function main() {
  const raw = await readStdin();
  const legacy = resolveLegacyHook();
  if (legacy) {
    await delegate(legacy, raw);
    return;
  }
  const target = resolveExportTarget();
  if (!target) return;
  const refusal = refusalReason(target);
  if (refusal) {
    process.stderr.write(`LangGuard otel-hook: refusing to export (${refusal}); use https://
`);
    return;
  }
  let body = {};
  try {
    body = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    body = { hook_event_name: "unparseable" };
  }
  if (typeof body !== "object" || body === null) body = {};
  await postJson(target.url, target.headers, buildPayload(body));
}
main().catch(() => {
}).finally(() => {
  process.stdout.write("");
  process.exit(0);
});
