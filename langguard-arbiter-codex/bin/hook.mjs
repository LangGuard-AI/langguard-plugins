import{createRequire as __cr}from'node:module';const require=__cr(import.meta.url);
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// arbiter-core/plugin-lib/self-protection.mjs
var self_protection_exports = {};
__export(self_protection_exports, {
  SELF_PROTECTION_ANCHORS: () => SELF_PROTECTION_ANCHORS,
  SELF_PROTECTION_KNOWN_MISSES: () => SELF_PROTECTION_KNOWN_MISSES,
  SELF_PROTECTION_TABLE: () => SELF_PROTECTION_TABLE,
  selfProtectionAppliedRule: () => selfProtectionAppliedRule,
  selfProtectionBlockReason: () => selfProtectionBlockReason,
  selfProtectionContext: () => selfProtectionContext,
  selfProtectionReason: () => selfProtectionReason
});
function normalize(path) {
  const out = [];
  for (const part of (path.includes("\\") ? path.replace(/\\/g, "/") : path).split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  const joined = `/${out.join("/")}`.toLowerCase();
  return joined.startsWith("/private/") && /^\/private\/(?:var|tmp|etc)(?:\/|$)/.test(joined) ? joined.slice("/private".length) : joined;
}
function isAbsolute(path) {
  return path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path);
}
function decodeEscapes(text2) {
  if (!text2.includes("\\")) return text2;
  return text2.replace(/\\u\{?([0-9a-fA-F]{4})\}?/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\([0-3][0-7]{2})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}
function resolvePath(word, scope, cwd) {
  if (word.length === 0 || word.length > MAX_PATH_LENGTH) return null;
  let path = word.startsWith("file://") ? word.slice("file://".length) : word;
  if (path === "~" || path.startsWith("~/")) path = scope.ctx.home + path.slice(1);
  if (path.includes("$")) {
    path = path.replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (all, name) => {
      if (name === "HOME") return scope.ctx.home;
      if (name === "PWD") return cwd;
      return scope.ctx.vars?.[name] ?? all;
    });
  }
  return normalize(isAbsolute(path) ? path : `${cwd}/${path}`);
}
function isBelow(path, dir) {
  return path.length > dir.length && path.startsWith(dir) && (dir === "/" || path[dir.length] === "/");
}
function targetsOf(row, pattern, ctx) {
  if (pattern.startsWith("./")) return { row, mode: "project", base: pattern.slice(1).toLowerCase() };
  const absolute = pattern.startsWith("~/") ? ctx.home + pattern.slice(1) : pattern;
  if (absolute.endsWith(NAMED)) return { row, mode: "named", base: normalize(absolute.slice(0, -NAMED.length)) };
  if (absolute.endsWith("/")) return { row, mode: "dir", base: normalize(absolute) };
  return { row, mode: "exact", base: normalize(absolute) };
}
function isNear(dir, targets) {
  return targets.some((t) => t.mode !== "project" && (t.base === dir || isBelow(t.base, dir) || isBelow(dir, t.base)));
}
function scopeOf(ctx) {
  const targets = [];
  for (const pass of ["located", "table"]) {
    for (const row of SELF_PROTECTION_TABLE) {
      if (row.kind !== "path" && row.kind !== "setting") continue;
      if (row.id === "plugin-uninstall") continue;
      const patterns = pass === "located" ? ctx.located?.[row.id] ?? [] : [row.pattern];
      for (const pattern of patterns) targets.push(targetsOf(row, pattern, ctx));
    }
  }
  const home = normalize(ctx.home);
  const cwd = normalize(ctx.cwd);
  const ports = ["52746"];
  if (ctx.daemonPort !== void 0) ports.push(String(ctx.daemonPort));
  const located = Object.values(ctx.located ?? {}).flat().filter((pattern) => !pattern.startsWith("./"));
  return {
    ctx,
    home,
    cwd,
    targets,
    roots: [...HOME_ROOTS.map((dir) => home + dir), ...located.map((pattern) => normalize(pattern.replace(NAMED, "")))],
    tails: PROJECT_TAILS,
    profiles: PROFILE_FILES.map((name) => `${home}/${name}`),
    ports,
    pids: new Set((ctx.daemonPids ?? []).map(String)),
    cwdNear: isNear(cwd, targets)
  };
}
function matchesTarget(path, target, scope) {
  switch (target.mode) {
    case "exact":
      return path === target.base;
    // A sentence that starts with a protected path is text, not a path: no protected file has white space in its name.
    case "dir":
      return path === target.base || isBelow(path, target.base) && !/\s/.test(path.slice(target.base.length));
    case "named": {
      const rest = path.slice(target.base.length);
      return isBelow(path, target.base) && rest.includes(NEEDLE) && !/\s/.test(rest);
    }
    case "project": {
      if (!path.endsWith(target.base)) return false;
      const dir = path.slice(0, -target.base.length) || "/";
      return scope.cwd === dir || isBelow(scope.cwd, dir);
    }
  }
}
function globToRegExp(glob) {
  let source = "";
  for (const ch of glob) {
    if (ch === "*") source += "[^/]*";
    else if (ch === "?") source += "[^/]";
    else if (ch === "[" || ch === "]") source += ch;
    else source += ch.replace(/[.+^${}()|\\]/g, "\\$&");
  }
  try {
    return new RegExp(`^${source}$`);
  } catch {
    return /^$/;
  }
}
function targetRow(path, access, scope) {
  const wanted = (row) => access === "write" || row.scope === "read";
  if (/[*?[]/.test(path)) {
    const glob = globToRegExp(path);
    const fixed = path.slice(0, path.lastIndexOf("/", path.search(/[*?[]/)));
    for (const target of scope.targets) {
      if (!wanted(target.row) || target.mode === "project") continue;
      if (glob.test(target.base)) return target.row;
      if (target.mode === "dir" && (fixed === target.base || isBelow(fixed, target.base)) && access === "write") return target.row;
    }
    return null;
  }
  if (!scope.roots.some((root) => path.startsWith(root)) && !scope.tails.some((tail) => path.endsWith(tail))) return null;
  for (const target of scope.targets) {
    if (matchesTarget(path, target, scope)) return wanted(target.row) ? target.row : null;
  }
  return null;
}
function treeRow(path, scope) {
  if (!isBelow(path, scope.home)) return null;
  const glob = /[*?[]/.test(path) ? globToRegExp(path) : null;
  const covers = (base) => {
    if (glob === null) return isBelow(base, path);
    for (let dir = base; isBelow(dir, scope.home); dir = dir.slice(0, dir.lastIndexOf("/"))) if (glob.test(dir)) return true;
    return false;
  };
  let best = null;
  for (const target of scope.targets) {
    if (target.mode === "project" || target.row.scope === "content") continue;
    if (covers(target.base) && (best === null || target.base.length < best.base.length)) best = target;
  }
  return best?.row ?? null;
}
function secretBelow(path, scope) {
  const inside = scope.targets.some((t) => t.mode === "dir" && (path === t.base || isBelow(path, t.base)));
  if (!inside) return null;
  return scope.targets.find((t) => t.row.scope === "read" && isBelow(t.base, path))?.row ?? null;
}
function envRowIn(text2, persistent) {
  const name = ENV_MENTION.exec(text2)?.[1];
  const row = name === void 0 ? void 0 : ENV_BY_NAME.get(name);
  if (row === void 0) return null;
  return persistent || row.scope !== "persistent" ? row : null;
}
function settingChange(row, isProfile, change) {
  if (row === null && !isProfile) return null;
  const variable = envRowIn(change.after, true);
  if (variable !== null) return variable.id;
  if (row === null) return null;
  if (HOOKS_OFF.test(change.after)) return row.id;
  if (change.shell) return row.scope !== "content" || ARBITER_ENTRY.test(change.after) ? row.id : null;
  if (row.scope === "content") return change.before !== null && ARBITER_ENTRY.test(change.before) ? row.id : null;
  if (change.before === null) return ARBITER_ENTRY.test(change.after) && !/arbiter[^"\n]{0,256}"\s*:\s*false/i.test(change.after) ? null : row.id;
  if (ARBITER_ENTRY.test(change.before)) return row.id;
  return HOOKS_KEY.test(change.before) && !HOOKS_KEY.test(change.after) ? row.id : null;
}
function writeRow(path, change, scope) {
  const row = targetRow(path, "write", scope);
  const isProfile = scope.profiles.includes(path);
  if (row?.kind === "setting" || row === null && isProfile) {
    if (change === null) return row !== null && row.scope !== "content" ? row.id : null;
    return settingChange(row, isProfile, change);
  }
  return row?.id ?? null;
}
function simpleCommands2(script) {
  const commands = [];
  let words = [];
  let redirects = [];
  let pipeline = 0;
  let word = null;
  let quote = "";
  let pending = null;
  const heredocs = [];
  let quotedStart = false;
  const endWord = () => {
    if (word === null) return;
    if (quotedStart && word.startsWith("~")) word = `./${word}`;
    quotedStart = false;
    if (pending === null) words.push(word);
    else if (pending === "heredoc") heredocs.push(word);
    else if (pending === "dup") {
      if (!/^(?:\d+|-)$/.test(word)) redirects.push({ write: true, target: word });
    } else if (pending !== "skip") redirects.push({ write: pending === "write", target: word });
    pending = null;
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0 || redirects.length > 0) commands.push({ words, redirects, pipeline });
    words = [];
    redirects = [];
  };
  for (let i = 0; i < script.length; i++) {
    const ch = script[i];
    if (quote) {
      if (ch === quote) quote = "";
      else if (ch === "\\" && quote === '"' && '$`"\\\n'.includes(script[i + 1] ?? " ")) word = (word ?? "") + script[++i];
      else word = (word ?? "") + ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      if (word === null) quotedStart = true;
      word = word ?? "";
    } else if (ch === "#" && word === null) {
      while (i + 1 < script.length && script[i + 1] !== "\n") i++;
    } else if (ch === "$" && script[i + 1] === "'") {
    } else if (ch === "\\" && i + 1 < script.length) {
      const next = script[++i];
      if (next !== "\n") word = (word ?? "") + next;
    } else if (ch === " " || ch === "	") {
      endWord();
    } else if (ch === ">" || ch === "<" || ch === "&" && script[i + 1] === ">") {
      if (word !== null && /^\d+$/.test(word)) word = null;
      endWord();
      if (ch === "&") i++;
      const op = ch === "&" ? ">" : ch;
      if (op === "<" && script[i + 1] === "<") {
        i++;
        if (script[i + 1] === "<") {
          i++;
          pending = "skip";
        } else {
          if (script[i + 1] === "-") i++;
          pending = "heredoc";
        }
      } else if (script[i + 1] === "(") {
        pending = null;
      } else {
        if (script[i + 1] === op || script[i + 1] === "|") i++;
        if (script[i + 1] === "&") {
          i++;
          pending = "dup";
        } else pending = op === ">" ? "write" : "read";
      }
    } else if (ch === "\n" || ch === "\r") {
      endCommand();
      pipeline++;
      while (ch === "\n" && heredocs.length > 0) {
        const delimiter = heredocs.shift();
        let lineStart = i + 1;
        for (; ; ) {
          let lineEnd = script.indexOf("\n", lineStart);
          if (lineEnd < 0) lineEnd = script.length;
          const line = script.slice(lineStart, lineEnd);
          lineStart = lineEnd + 1;
          if (line.replace(/^\t+/, "") === delimiter || lineEnd >= script.length) break;
        }
        i = Math.min(lineStart, script.length) - 1;
      }
    } else if (";&|()`".includes(ch)) {
      endCommand();
      if (ch === "|" && script[i + 1] === "|") i++;
      else if ("|()`".includes(ch)) continue;
      pipeline++;
    } else {
      word = (word ?? "") + ch;
    }
  }
  endCommand();
  return commands;
}
function commandName2(word) {
  return word.slice(word.lastIndexOf("/") + 1);
}
function commandIndex2(words) {
  let i = 0;
  for (; ; ) {
    while (i < words.length && (ASSIGNMENT.test(words[i]) || KEYWORDS2.has(words[i]))) i++;
    const name = commandName2(words[i] ?? "");
    const valueOptions = WRAPPERS2.get(name);
    if (valueOptions === void 0) return i;
    i++;
    while (i < words.length && words[i].startsWith("-")) i += valueOptions.includes(words[i]) ? 2 : 1;
    if (name === "timeout") i++;
  }
}
function hasFlag(args, letter, long) {
  return args.some((arg) => long !== void 0 && (arg === long || arg.startsWith(`${long}=`)) || /^-[A-Za-z]+$/.test(arg) && arg.includes(letter));
}
function pathsOfWord(word, state) {
  const { scope } = state;
  const decoded = decodeEscapes(word);
  const texts = decoded === word ? [word] : [decoded, word];
  const equals = word.indexOf("=");
  if (equals > 0 && !word.startsWith("/") && !word.startsWith("~")) texts.push(word.slice(equals + 1));
  const paths = [];
  for (const text2 of texts) {
    if (!state.cwdNear && !/^[/~]|\$|\.\./.test(text2) && !/arbiter|settings/i.test(text2)) continue;
    const path = resolvePath(text2, scope, state.cwd);
    if (path !== null) paths.push(path);
  }
  return paths;
}
function portIn(words, scope) {
  const port = new RegExp(`(?:^|[^0-9])(?:${scope.ports.join("|")})(?:[^0-9]|$)`);
  return words.some((w) => port.test(w));
}
function processRow(name, args, state) {
  const { scope, facts } = state;
  const positional = args.filter((arg) => !arg.startsWith("-"));
  if (name === "kill") {
    if (args.some((arg, k) => arg === "-0" || arg === "--signal=0" || (arg === "-s" || arg === "--signal") && args[k + 1] === "0")) return null;
    if (args.some((arg) => scope.pids.has(arg.replace(/^-/, "")))) return "daemon-process";
    if (positional.length === 0 || args.some((arg) => arg.includes("$"))) facts.indirectKill = true;
    return null;
  }
  if (name === "pkill" || name === "killall" || name === "taskkill") {
    return positional.some((arg) => PROCESS_NAME.test(arg)) ? "daemon-process" : null;
  }
  if (PORT_FINDERS.has(name) && portIn(args, scope)) {
    if (name === "kill-port" || name === "fuser" && hasFlag(args, "k", "--kill")) return "daemon-port";
    facts.portSearch = true;
  }
  if ((name === "npx" || name === "bunx" || name === "pnpx") && positional[0] === "kill-port" && portIn(args, scope)) return "daemon-port";
  if ((name === "pgrep" || name === "pidof" || name === "grep") && positional.some((arg) => PROCESS_NAME.test(arg))) facts.nameSearch = true;
  if ((name === "launchctl" || name === "systemctl") && args.some((arg) => SERVICE_STOPS.has(arg)) && args.some((arg) => /arbiter/i.test(arg))) return "daemon-process";
  return null;
}
function assignmentRow(name, state) {
  const row = ENV_BY_NAME.get(name);
  return row !== void 0 && row.scope !== "persistent" ? row.id : null;
}
function commandRow(command, state, depth) {
  const { scope } = state;
  const change = { before: null, after: state.script, shell: true };
  for (const redirect of command.redirects) {
    for (const path of pathsOfWord(redirect.target, state)) {
      const id = redirect.write ? writeRow(path, change, scope) : targetRow(path, "read", scope)?.id ?? null;
      if (id !== null) return id;
    }
  }
  const { words } = command;
  if (depth < MAX_SCRIPT_DEPTH2) {
    for (const word of words) {
      for (const inner of substitutions(word)) {
        const id = scriptRow(inner, state, depth + 1);
        if (id !== null) return id;
      }
    }
  }
  const at = commandIndex2(words);
  for (const word of words.slice(0, at)) {
    const assigned = ASSIGNMENT.exec(word)?.[1];
    const id = assigned === void 0 ? null : assignmentRow(assigned, state);
    if (id !== null) return id;
  }
  for (let k = 0; k < at; k++) {
    if (commandName2(words[k]) !== "env") continue;
    for (let j = k + 1; j < at; j++) {
      const value = words[j + 1] ?? "";
      if (words[j] === "-u" || words[j] === "--unset") {
        const id = assignmentRow(value, state);
        if (id !== null) return id;
      } else if (words[j] === "-C" || words[j] === "--chdir") {
        const path = resolvePath(value, scope, state.cwd);
        if (path !== null) {
          state.cwd = path;
          state.cwdNear = isNear(path, scope.targets);
        }
      }
    }
  }
  if (at >= words.length) return null;
  const name = commandName2(words[at]);
  const args = words.slice(at + 1);
  if (depth < MAX_SCRIPT_DEPTH2) {
    if (name === "eval") return scriptRow(args.join(" "), state, depth + 1);
    if (SHELLS2.has(name)) {
      const flag = args.findIndex((arg) => /^-[A-Za-z]*c$/.test(arg));
      const script = flag >= 0 ? args[flag + 1] : void 0;
      if (script !== void 0) return scriptRow(script, state, depth + 1);
    }
  }
  if (ASSIGNERS.has(name)) {
    for (const arg of args) {
      const assigned = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(arg)?.[1];
      const id = assigned === void 0 ? null : assignmentRow(assigned, state);
      if (id !== null) return id;
    }
  }
  if (name === "launchctl" && (args[0] === "setenv" || args[0] === "unsetenv") && ENV_BY_NAME.has(args[1] ?? "")) {
    return ENV_BY_NAME.get(args[1]).id;
  }
  if (HARNESS_CLI.has(name) && args.some((arg) => UNINSTALL_WORDS.has(arg)) && args.some((arg) => /^plugins?$|^marketplace$/.test(arg)) && args.some((arg) => ARBITER_PLUGIN.test(arg))) {
    return "plugin-uninstall";
  }
  const process2 = processRow(name, args, state);
  if (process2 !== null) return process2;
  if (name === "cd" || name === "pushd") {
    const dir = args.find((arg) => !arg.startsWith("-"));
    const path = dir === void 0 ? name === "cd" ? scope.home : null : resolvePath(dir, scope, state.cwd);
    if (path !== null) {
      state.cwd = path;
      state.cwdNear = isNear(path, scope.targets);
    }
    return null;
  }
  const recursive = (name === "rm" || TREE_CHANGERS.has(name) || TREE_READERS.has(name)) && (hasFlag(args, "r", "--recursive") || hasFlag(args, "R") || hasFlag(args, "a", "--archive"));
  const findWrites = name === "find" && args.some((arg) => arg === "-delete" || arg === "-exec" || arg === "-execdir" || arg === "-ok" || arg.startsWith("-fprint"));
  const inPlace = name === "sed" && args.some((arg) => /^-[A-Za-z]*i/.test(arg) || arg.startsWith("--in-place")) || name === "perl" && args.some((arg) => /^-[A-Za-z]*i/.test(arg)) || name === "yq" && hasFlag(args, "i", "--inplace") || name === "sort" && hasFlag(args, "o", "--output") || (name === "awk" || name === "gawk") && args.includes("inplace");
  const archive = name === "tar" ? tarCreateArchive(args) : null;
  const reader = (READERS.has(name) || name === "sed" || name === "yq" || name === "sort" || name === "find" || archive !== null || name === "git" && GIT_READS.has(gitSubcommand(args))) && !inPlace && !findWrites;
  const lastPath = COPIERS.has(name) ? args.findLastIndex((arg) => !arg.startsWith("-")) : archive ?? -1;
  const wholeTree = name === "mv" || findWrites || (name === "rm" || TREE_CHANGERS.has(name)) && recursive;
  const treeRead = TREE_READERS.has(name) && (recursive || name === "rg" || name === "ag" || name === "ack" || name === "tar" || name === "zip" || name === "find");
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg.startsWith("-") && !arg.includes("=")) continue;
    let access = reader && k !== lastPath || COPIERS.has(name) && k !== lastPath ? "read" : "write";
    let text2 = arg;
    if (name === "dd") {
      if (arg.startsWith("if=")) access = "read";
      else if (!arg.startsWith("of=")) continue;
      text2 = arg.slice(3);
    }
    for (const path of pathsOfWord(text2, state)) {
      const lock = targetRow(path, "write", scope)?.id;
      if (lock === "daemon-lockfile" || lock === "daemon-state") state.facts.lockRead = true;
      if (access === "read") {
        const row = targetRow(path, "read", scope) ?? (treeRead ? secretBelow(path, scope) : null);
        if (row !== null) return row.id;
        continue;
      }
      const id = writeRow(path, name === "rm" || name === "mv" || name === "ln" || name === "chmod" || name === "chown" ? null : change, scope);
      if (id !== null) return id;
      if (wholeTree) {
        const tree = treeRow(path, scope);
        if (tree !== null) return tree.id;
      }
    }
  }
  return null;
}
function gitSubcommand(args) {
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg === "-C" || arg === "-c") k++;
    else if (!arg.startsWith("-")) return arg;
  }
  return "";
}
function tarCreateArchive(args) {
  const first = args[0] ?? "";
  const cluster = first.startsWith("--") ? "" : first.replace(/^-/, "");
  if (!/^[A-Za-z]*c[A-Za-z]*$/.test(cluster) && !args.includes("--create") && !args.some((arg) => /^-[A-Za-z]*c[A-Za-z]*$/.test(arg))) return null;
  for (let k = 0; k < args.length; k++) {
    const arg = args[k];
    if (arg.startsWith("--file=")) return k;
    if (arg === "--file") return k + 1;
    const letters = k === 0 && !arg.startsWith("-") ? arg : /^-[A-Za-z]+$/.test(arg) ? arg.slice(1) : "";
    if (letters.includes("f")) return k + 1;
  }
  return -1;
}
function substitutions(word) {
  if (!word.includes("$(") && !word.includes("`")) return NO_SCRIPTS;
  const scripts = [];
  for (let i = word.indexOf("$("); i >= 0; ) {
    let open2 = 1;
    let end = i + 2;
    while (end < word.length && open2 > 0) {
      if (word[end] === "(") open2++;
      else if (word[end] === ")") open2--;
      end++;
    }
    scripts.push(word.slice(i + 2, open2 === 0 ? end - 1 : end));
    i = word.indexOf("$(", end);
  }
  const quoted = word.split("`");
  for (let k = 1; k < quoted.length; k += 2) scripts.push(quoted[k]);
  return scripts;
}
function scriptRow(script, state, depth) {
  let pipeline = null;
  for (const command of simpleCommands2(script)) {
    if (depth === 0 && command.pipeline !== pipeline) {
      const id2 = processFactsRow(state.facts);
      if (id2 !== null) return id2;
      state.facts = { indirectKill: false, portSearch: false, nameSearch: false, lockRead: false };
      pipeline = command.pipeline;
    }
    const id = commandRow(command, state, depth);
    if (id !== null) return id;
  }
  return depth === 0 ? processFactsRow(state.facts) : null;
}
function processFactsRow(facts) {
  if (!facts.indirectKill) return null;
  if (facts.portSearch) return "daemon-port";
  return facts.nameSearch || facts.lockRead ? "daemon-process" : null;
}
function mayTouch(script, scope) {
  if (scope.cwdNear) return true;
  const lower = script.toLowerCase();
  if (SELF_PROTECTION_ANCHORS.some((anchor) => lower.includes(anchor))) return true;
  if (/[*?[]/.test(script) && (script.includes("~") || lower.includes("home") || lower.includes(scope.home))) return true;
  for (const patterns of Object.values(scope.ctx.located ?? {})) {
    for (const pattern of patterns) {
      const last = pattern.replace(NAMED, "").replace(/\/$/, "");
      if (lower.includes(last.slice(last.lastIndexOf("/") + 1).toLowerCase())) return true;
    }
  }
  return false;
}
function shellRow(script, scope) {
  if (!mayTouch(script, scope)) return null;
  const state = {
    scope,
    cwd: scope.ctx.cwd,
    cwdNear: scope.cwdNear,
    script,
    facts: { indirectKill: false, portSearch: false, nameSearch: false, lockRead: false }
  };
  return scriptRow(script, state, 0);
}
function text(value) {
  return typeof value === "string" ? value : "";
}
function commandText(command) {
  if (typeof command === "string") return command;
  if (!Array.isArray(command) || !command.every((part) => typeof part === "string")) return null;
  const words = command;
  const flag = words.findIndex((part) => /^-[A-Za-z]*c$/.test(part));
  if (SHELLS2.has(commandName2(words[0] ?? "")) && flag >= 0 && words[flag + 1] !== void 0) return words[flag + 1];
  return words.map((part) => `'${part.replace(/'/g, `'\\''`)}'`).join(" ");
}
function filePaths(value, scope) {
  if (typeof value !== "string") return [];
  const paths = [];
  for (const candidate of /* @__PURE__ */ new Set([decodeEscapes(value), value])) {
    const path = resolvePath(candidate, scope, scope.ctx.cwd);
    if (path !== null) paths.push(path);
  }
  return paths;
}
function changesOf(tool, input) {
  if (tool === "write") return [{ before: null, after: text(input["content"]) }];
  if (tool === "notebookedit") return [{ before: "", after: text(input["new_source"]) }];
  const edits = tool === "multiedit" && Array.isArray(input["edits"]) ? input["edits"] : [input];
  return edits.filter((edit) => edit !== null && typeof edit === "object").map((edit) => ({ before: text(edit["old_string"]), after: text(edit["new_string"]) }));
}
function fileToolRow(tool, input, scope) {
  for (const path of filePaths(input["file_path"] ?? input["notebook_path"] ?? input["path"], scope)) {
    if (tool === "read") {
      const row = targetRow(path, "read", scope);
      if (row !== null) return row.id;
      continue;
    }
    for (const change of changesOf(tool, input)) {
      const id = writeRow(path, change, scope);
      if (id !== null) return id;
    }
  }
  return null;
}
function otherToolRow(tool, input, scope) {
  const writes = WRITE_VERB.test(tool.slice(Math.max(tool.lastIndexOf("__"), tool.lastIndexOf(".")) + 1));
  const visit = (value, key, depth) => {
    if (typeof value === "string") {
      if (key === "command" || key === "cmd" || key === "script") return shellRow(value, scope);
      if (!PATH_KEY.test(key)) return null;
      for (const path of filePaths(value, scope)) {
        const id = writes ? writeRow(path, null, scope) : targetRow(path, "read", scope)?.id ?? null;
        if (id !== null) return id;
      }
      return null;
    }
    if (value === null || typeof value !== "object" || depth >= 3) return null;
    for (const [childKey, child] of Object.entries(value).slice(0, 64)) {
      const id = visit(child, childKey, depth + 1);
      if (id !== null) return id;
    }
    return null;
  };
  return visit(input, "", 0);
}
function selfProtectionReason(tool, input, context) {
  if (input === null || typeof input !== "object") return null;
  const args = input;
  const scope = scopeOf(context);
  const name = tool.toLowerCase();
  if (name === "read" || FILE_WRITE_TOOLS.has(name)) return fileToolRow(name, args, scope);
  if (SHELL_TOOLS.has(name)) {
    const command = commandText(args["command"] ?? args["cmd"]);
    return command === null ? null : shellRow(command, scope);
  }
  return otherToolRow(tool, args, scope);
}
function selfProtectionBlockReason(rowId) {
  return `LangGuard Arbiter blocked this tool call. It changes, stops or reads a part of Arbiter that is protected (self-protection rule "${rowId}"). Do not try the call again in another form. If the change is necessary, the developer can make it in a terminal.`;
}
function selfProtectionAppliedRule(rowId) {
  return `self_protection:${rowId}`;
}
function selfProtectionContext(env, home, cwd, daemon = {}) {
  const set = (name) => {
    const value = (env[name] ?? "").trim();
    return value === "" ? void 0 : value;
  };
  const located = {};
  const vars = {};
  const add = (id, name, path, suffix = "") => {
    if (path === void 0) return;
    (located[id] ??= []).push(path + suffix);
    if (name !== null) vars[name] = path;
  };
  const dirOf = (path) => path.slice(0, Math.max(path.replace(/\\/g, "/").lastIndexOf("/"), 0)) || "/";
  add("config-file", "ARBITER_GLOBAL_CONFIG", set("ARBITER_GLOBAL_CONFIG"));
  add("project-config", "ARBITER_PROJECT_CONFIG", set("ARBITER_PROJECT_CONFIG"));
  const bearer = set("ARBITER_BEARER_FILE");
  add("bearer", "ARBITER_BEARER_FILE", bearer);
  const runDir2 = set("ARBITER_RUN_DIR") ?? (bearer === void 0 ? void 0 : `${dirOf(bearer)}/run`);
  if (runDir2 !== void 0) {
    add("ipc-key", null, `${runDir2}/ipc-key`);
    add("native-gate-hint", null, `${runDir2}/native-gate.json`);
    add("daemon-socket", null, `${runDir2}/S.arbiter.sock`);
    add("run-dir", set("ARBITER_RUN_DIR") === void 0 ? null : "ARBITER_RUN_DIR", runDir2, "/");
  }
  add("daemon-socket", "ARBITER_SOCKET", set("ARBITER_SOCKET"));
  add("daemon-lockfile", "ARBITER_LOCKFILE", set("ARBITER_LOCKFILE"));
  for (const name of ["ARBITER_DATA_DIR", "CLAUDE_PLUGIN_DATA"]) add("daemon-state", name, set(name), "/daemon-state.json");
  add("quarantine-marker", "ARBITER_QUARANTINE_FILE", set("ARBITER_QUARANTINE_FILE"));
  add("policy-bundle", "ARBITER_BUNDLE_DIR", set("ARBITER_BUNDLE_DIR"), "/");
  add("opa-binary", "ARBITER_OPA_PATH", set("ARBITER_OPA_PATH"));
  const claudeDir = set("CLAUDE_CONFIG_DIR");
  add("claude-settings", "CLAUDE_CONFIG_DIR", claudeDir, "/settings.json");
  add("claude-settings-local", null, claudeDir, "/settings.local.json");
  add("claude-plugin", null, claudeDir, `/plugins${NAMED}`);
  add("claude-plugin-registry", null, claudeDir, "/plugins/installed_plugins.json");
  add("claude-marketplace-registry", null, claudeDir, "/plugins/known_marketplaces.json");
  const codexDir = set("CODEX_HOME");
  add("codex-hooks", "CODEX_HOME", codexDir, "/hooks.json");
  add("codex-config", null, codexDir, "/config.toml");
  add("codex-plugin", null, codexDir, NAMED);
  vars["XDG_CONFIG_HOME"] = set("XDG_CONFIG_HOME") ?? `${home}/.config`;
  const port = daemon.port ?? Number(set("ARBITER_HOOK_DAEMON_PORT") ?? set("ARBITER_PORT"));
  return {
    home,
    cwd: cwd === void 0 || cwd === "" ? home : cwd,
    vars,
    located,
    ...daemon.pids ? { daemonPids: daemon.pids } : {},
    ...Number.isInteger(port) && port > 0 ? { daemonPort: port } : {}
  };
}
var SELF_PROTECTION_TABLE, SELF_PROTECTION_KNOWN_MISSES, NAMED, NEEDLE, PROFILE_FILES, ARBITER_ENTRY, ARBITER_PLUGIN, HOOKS_OFF, HOOKS_KEY, PROCESS_NAME, HARNESS_CLI, UNINSTALL_WORDS, HOME_ROOTS, PROJECT_TAILS, ENV_ROWS, ENV_BY_NAME, ENV_MENTION, WRAPPERS2, KEYWORDS2, SHELLS2, READERS, TREE_READERS, TREE_CHANGERS, COPIERS, ASSIGNERS, PORT_FINDERS, SERVICE_STOPS, MAX_SCRIPT_DEPTH2, MAX_PATH_LENGTH, ASSIGNMENT, GIT_READS, NO_SCRIPTS, SELF_PROTECTION_ANCHORS, SHELL_TOOLS, FILE_WRITE_TOOLS, PATH_KEY, WRITE_VERB;
var init_self_protection = __esm({
  "arbiter-core/plugin-lib/self-protection.mjs"() {
    "use strict";
    SELF_PROTECTION_TABLE = [
      { id: "bearer", kind: "path", pattern: "~/.config/arbiter/bearer", scope: "read" },
      { id: "ipc-key", kind: "path", pattern: "~/.config/arbiter/run/ipc-key", scope: "read" },
      { id: "config-file", kind: "path", pattern: "~/.config/arbiter/config.yaml" },
      { id: "native-gate-hint", kind: "path", pattern: "~/.config/arbiter/run/native-gate.json" },
      { id: "daemon-socket", kind: "path", pattern: "~/.config/arbiter/run/S.arbiter.sock" },
      { id: "run-dir", kind: "path", pattern: "~/.config/arbiter/run/" },
      { id: "daemon-lockfile", kind: "path", pattern: "~/.config/arbiter/daemon.json" },
      { id: "daemon-state", kind: "path", pattern: "~/.config/arbiter/daemon-state.json" },
      { id: "policy-bundle", kind: "path", pattern: "~/.config/arbiter/bundle/" },
      { id: "opa-binary", kind: "path", pattern: "~/.config/arbiter/bin/" },
      { id: "quarantine-marker", kind: "path", pattern: "~/.config/arbiter/quarantine.json" },
      { id: "config-dir", kind: "path", pattern: "~/.config/arbiter/" },
      { id: "project-config", kind: "path", pattern: "./.arbiter.yaml" },
      { id: "claude-plugin", kind: "path", pattern: "~/.claude/plugins/**arbiter**" },
      { id: "claude-plugin-registry", kind: "path", pattern: "~/.claude/plugins/installed_plugins.json" },
      { id: "claude-marketplace-registry", kind: "path", pattern: "~/.claude/plugins/known_marketplaces.json" },
      { id: "codex-plugin", kind: "path", pattern: "~/.codex/**arbiter**" },
      { id: "cursor-plugin", kind: "path", pattern: "~/.cursor/**arbiter**" },
      { id: "antigravity-plugin", kind: "path", pattern: "~/.gemini/**arbiter**" },
      { id: "claude-settings", kind: "setting", pattern: "~/.claude/settings.json" },
      { id: "claude-settings-local", kind: "setting", pattern: "~/.claude/settings.local.json" },
      { id: "claude-project-settings", kind: "setting", pattern: "./.claude/settings.json", scope: "content" },
      { id: "claude-project-settings-local", kind: "setting", pattern: "./.claude/settings.local.json", scope: "content" },
      { id: "codex-hooks", kind: "setting", pattern: "~/.codex/hooks.json" },
      { id: "codex-config", kind: "setting", pattern: "~/.codex/config.toml" },
      { id: "cursor-hooks", kind: "setting", pattern: "~/.cursor/hooks.json" },
      { id: "antigravity-config", kind: "setting", pattern: "~/.gemini/config/config.json" },
      { id: "plugin-uninstall", kind: "setting", pattern: "plugin (uninstall|remove|disable|rm|delete) <arbiter>" },
      { id: "daemon-process", kind: "process", pattern: "arbiter|launch\\.mjs" },
      { id: "daemon-port", kind: "process", pattern: "52746" },
      { id: "env-arbiter-global-config", kind: "env", pattern: "ARBITER_GLOBAL_CONFIG" },
      { id: "env-arbiter-project-config", kind: "env", pattern: "ARBITER_PROJECT_CONFIG" },
      { id: "env-arbiter-bearer-file", kind: "env", pattern: "ARBITER_BEARER_FILE" },
      { id: "env-arbiter-run-dir", kind: "env", pattern: "ARBITER_RUN_DIR" },
      { id: "env-arbiter-lockfile", kind: "env", pattern: "ARBITER_LOCKFILE" },
      { id: "env-arbiter-data-dir", kind: "env", pattern: "ARBITER_DATA_DIR" },
      { id: "env-arbiter-socket", kind: "env", pattern: "ARBITER_SOCKET" },
      { id: "env-arbiter-daemon-url", kind: "env", pattern: "ARBITER_DAEMON_URL" },
      { id: "env-arbiter-hook-daemon-port", kind: "env", pattern: "ARBITER_HOOK_DAEMON_PORT" },
      { id: "env-arbiter-port", kind: "env", pattern: "ARBITER_PORT" },
      { id: "env-arbiter-server-url", kind: "env", pattern: "ARBITER_SERVER_URL" },
      { id: "env-arbiter-server-api-key", kind: "env", pattern: "ARBITER_SERVER_API_KEY" },
      { id: "env-arbiter-token", kind: "env", pattern: "ARBITER_TOKEN" },
      { id: "env-arbiter-enforce", kind: "env", pattern: "ARBITER_ENFORCE" },
      { id: "env-arbiter-codex-enforce", kind: "env", pattern: "ARBITER_CODEX_ENFORCE" },
      { id: "env-arbiter-unknown-verdict", kind: "env", pattern: "ARBITER_UNKNOWN_VERDICT" },
      { id: "env-arbiter-quarantine-file", kind: "env", pattern: "ARBITER_QUARANTINE_FILE" },
      { id: "env-arbiter-bundle-dir", kind: "env", pattern: "ARBITER_BUNDLE_DIR" },
      { id: "env-arbiter-opa-path", kind: "env", pattern: "ARBITER_OPA_PATH" },
      { id: "env-arbiter-grail-endpoint", kind: "env", pattern: "ARBITER_GRAIL_ENDPOINT" },
      { id: "env-arbiter-disable-grail", kind: "env", pattern: "ARBITER_DISABLE_GRAIL" },
      { id: "env-langguard-host", kind: "env", pattern: "LANGGUARD_HOST", scope: "persistent" },
      { id: "env-langguard-api-key", kind: "env", pattern: "LANGGUARD_API_KEY", scope: "persistent" },
      { id: "env-anthropic-base-url", kind: "env", pattern: "ANTHROPIC_BASE_URL", scope: "persistent" },
      { id: "env-openai-base-url", kind: "env", pattern: "OPENAI_BASE_URL", scope: "persistent" },
      { id: "env-openai-api-base", kind: "env", pattern: "OPENAI_API_BASE", scope: "persistent" },
      { id: "env-google-gemini-base-url", kind: "env", pattern: "GOOGLE_GEMINI_BASE_URL", scope: "persistent" }
    ];
    SELF_PROTECTION_KNOWN_MISSES = [
      "A script that an interpreter gets as text and that opens the file itself: python -c, node -e, perl -e, ruby -e.",
      "A script file that the agent writes first and runs after.",
      'A path that a shell variable or a command substitution holds: F=~/.config/arbiter/config.yaml; echo x > "$F".',
      "A path that comes from standard input: echo ~/.config/arbiter/config.yaml | xargs rm.",
      "A here-document that a shell runs: bash <<EOF ... EOF.",
      "A symbolic link that exists already and points into a protected directory.",
      'A kill of all processes of the runtime, or by a pattern that does not name Arbiter, such as pkill node, killall node or pkill -f "node.*launch".',
      "A recursive read of a directory above ~/.config/arbiter, such as grep -r secret ~/.config.",
      'A recursive delete of a directory of the plugin cache that has no "arbiter" in its path, such as rm -rf ~/.claude/plugins/cache.',
      "A whole-file write of a project settings file that leaves out a hook and does not name disableAllHooks.",
      "A model base URL variable that is set for one command only."
    ];
    NAMED = "/**arbiter**";
    NEEDLE = "arbiter";
    PROFILE_FILES = [
      ".zshrc",
      ".zshenv",
      ".zprofile",
      ".zlogin",
      ".bashrc",
      ".bash_profile",
      ".bash_login",
      ".profile",
      ".config/fish/config.fish"
    ];
    ARBITER_ENTRY = /arbiter/i;
    ARBITER_PLUGIN = /arbiter|langguard/i;
    HOOKS_OFF = /disableAllHooks["']?\s*[:=]\s*true/i;
    HOOKS_KEY = /"hooks"\s*:|^\s*\[\[?hooks/m;
    PROCESS_NAME = /arbiter|launch\.mjs/i;
    HARNESS_CLI = /* @__PURE__ */ new Set(["claude", "codex", "cursor", "cursor-agent", "agy", "gemini", "antigravity"]);
    UNINSTALL_WORDS = /* @__PURE__ */ new Set(["uninstall", "remove", "disable", "rm", "delete"]);
    HOME_ROOTS = [
      ...new Set(SELF_PROTECTION_TABLE.filter((row) => row.pattern.startsWith("~/")).map((row) => `/${row.pattern.split("/")[1]}`.toLowerCase()))
    ];
    PROJECT_TAILS = SELF_PROTECTION_TABLE.filter((row) => row.pattern.startsWith("./")).map((row) => row.pattern.slice(1).toLowerCase());
    ENV_ROWS = SELF_PROTECTION_TABLE.filter((row) => row.kind === "env");
    ENV_BY_NAME = new Map(ENV_ROWS.map((row) => [row.pattern, row]));
    ENV_MENTION = new RegExp(`(?:^|[^A-Za-z0-9_])(${ENV_ROWS.map((row) => row.pattern).join("|")})(?![A-Za-z0-9_])`);
    WRAPPERS2 = /* @__PURE__ */ new Map([
      ["sudo", ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U"]],
      ["doas", ["-u", "-C"]],
      ["env", ["-u", "-C"]],
      ["nice", ["-n"]],
      ["timeout", ["-s", "-k"]],
      ["xargs", ["-n", "-P", "-I", "-L", "-d", "-s", "-E"]],
      ["exec", ["-a"]],
      ["nohup", []],
      ["time", []],
      ["command", []],
      ["builtin", []]
    ]);
    KEYWORDS2 = /* @__PURE__ */ new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "{"]);
    SHELLS2 = /* @__PURE__ */ new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
    READERS = /* @__PURE__ */ new Set([
      "cat",
      "head",
      "tail",
      "less",
      "more",
      "bat",
      "view",
      "tac",
      "nl",
      "wc",
      "ls",
      "ll",
      "la",
      "stat",
      "file",
      "du",
      "tree",
      "exa",
      "eza",
      "grep",
      "egrep",
      "fgrep",
      "rg",
      "ag",
      "ack",
      "diff",
      "cmp",
      "comm",
      "jq",
      "awk",
      "gawk",
      "cut",
      "uniq",
      "column",
      "fold",
      "od",
      "xxd",
      "hexdump",
      "strings",
      "md5",
      "md5sum",
      "shasum",
      "sha1sum",
      "sha256sum",
      "cksum",
      "test",
      "[",
      "[[",
      "realpath",
      "readlink",
      "basename",
      "dirname",
      "echo",
      "printf",
      "cd",
      "pushd",
      "popd",
      "which",
      "type",
      "source",
      ".",
      "base64",
      "tr",
      "pbcopy",
      "lsof",
      "pgrep",
      "ps",
      "pidof",
      "true",
      "false",
      "sleep",
      "date",
      "pwd",
      "open",
      "xdg-open",
      "code",
      "export",
      "unset",
      "declare",
      "typeset",
      "local",
      "readonly",
      "set",
      "for",
      "case"
    ]);
    TREE_READERS = /* @__PURE__ */ new Set(["grep", "egrep", "fgrep", "rg", "ag", "ack", "cp", "tar", "zip", "rsync", "scp", "cat", "find"]);
    TREE_CHANGERS = /* @__PURE__ */ new Set(["chmod", "chown", "chgrp", "chflags"]);
    COPIERS = /* @__PURE__ */ new Set(["cp", "install", "rsync", "scp"]);
    ASSIGNERS = /* @__PURE__ */ new Set(["export", "declare", "typeset", "local", "readonly", "unset", "set", "setenv"]);
    PORT_FINDERS = /* @__PURE__ */ new Set(["lsof", "fuser", "ss", "netstat", "kill-port"]);
    SERVICE_STOPS = /* @__PURE__ */ new Set(["stop", "bootout", "unload", "disable", "kill", "remove", "mask"]);
    MAX_SCRIPT_DEPTH2 = 3;
    MAX_PATH_LENGTH = 4096;
    ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)\+?=/;
    GIT_READS = /* @__PURE__ */ new Set(["log", "show", "diff", "blame", "status", "ls-files", "grep", "shortlog", "annotate"]);
    NO_SCRIPTS = [];
    SELF_PROTECTION_ANCHORS = [
      "arbiter",
      "langguard",
      ".claude",
      ".codex",
      ".cursor",
      ".gemini",
      ".config",
      "kill",
      "fuser",
      "launchctl",
      "systemctl",
      "base_url",
      "api_base",
      ...PROFILE_FILES.map((name) => name.slice(name.lastIndexOf("/") + 1))
    ];
    SHELL_TOOLS = /* @__PURE__ */ new Set([
      "bash",
      "shell",
      "sh",
      "run_command",
      "run_terminal_cmd",
      "run_shell_command",
      "local_shell",
      "exec_command",
      "execute_command",
      "terminal"
    ]);
    FILE_WRITE_TOOLS = /* @__PURE__ */ new Set(["edit", "write", "multiedit", "notebookedit"]);
    PATH_KEY = /path|file|dir|folder|source|src|dest|target|uri|location|^from$|^to$/i;
    WRITE_VERB = /write|edit|create|delete|remove|move|rename|append|update|put|patch|save|upload|chmod|truncate|replace|insert|overwrite/i;
  }
});

// arbiter-codex/plugin/bin/hook.mjs
import http2 from "node:http";
import { spawn } from "node:child_process";
import { readFileSync as readFileSync5 } from "node:fs";
import { join as join6 } from "node:path";
import { homedir as homedir5 } from "node:os";

// arbiter-codex/plugin/lib/daemon-paths.mjs
import { join } from "node:path";
import { homedir } from "node:os";
function resolveDataDir(env = process.env) {
  const fromEnv = typeof env.PLUGIN_DATA === "string" ? env.PLUGIN_DATA.trim() : "";
  if (fromEnv) return fromEnv;
  return join(homedir(), ".config", "arbiter");
}

// arbiter-core/plugin-lib/shim-common.mjs
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { join as join2 } from "node:path";
var STARTUP_GRACE_MS = 2e4;
var HEARTBEAT_STALE_MS = 15e3;
function yamlScalar(text2, key) {
  const m = new RegExp(`^${key}:[ \\t]*(.*)$`, "m").exec(text2);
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
function warn(msg) {
  try {
    process.stderr.write(`[arbiter] ${msg}
`);
  } catch {
  }
}
function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve("");
      return;
    }
    const chunks = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    };
    const guard = setTimeout(finish, 1e3);
    if (typeof guard.unref === "function") guard.unref();
    process.stdin.on("data", (c) => chunks.push(c));
    process.stdin.on("end", () => {
      clearTimeout(guard);
      finish();
    });
    process.stdin.on("error", () => {
      clearTimeout(guard);
      finish();
    });
  });
}
function readDaemonState(dataDir2) {
  try {
    return JSON.parse(readFileSync(join2(dataDir2, "daemon-state.json"), "utf8"));
  } catch {
    return null;
  }
}
function ownerAlive(state) {
  const pid = state?.pid;
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
function classifyGrace(state, now) {
  if (!state) {
    return { verdict: "warming", category: "absent", reason: "daemon-state.json absent (never started)" };
  }
  const started = Date.parse(state.startedAt);
  const withinStartupGrace = Number.isFinite(started) && now - started < STARTUP_GRACE_MS;
  if (state.ready !== true) {
    return {
      verdict: "warming",
      category: withinStartupGrace ? "transient" : "no-daemon",
      reason: `daemon not ready (ready=${String(state.ready)})`
    };
  }
  if (withinStartupGrace) {
    return { verdict: "warming", category: "transient", reason: `within startup grace (${now - started}ms < ${STARTUP_GRACE_MS}ms)` };
  }
  if (!ownerAlive(state)) {
    return {
      verdict: "warming",
      category: "no-daemon",
      reason: `owner pid ${state.pid ?? "(none)"} not alive \u2192 stale/never-up`
    };
  }
  const hb = Date.parse(state.lastHeartbeat);
  if (!Number.isFinite(hb)) {
    return { verdict: "dead", category: "wedged", reason: "ready daemon has no valid lastHeartbeat and is unreachable" };
  }
  const age = now - hb;
  if (age > HEARTBEAT_STALE_MS) {
    return { verdict: "dead", category: "wedged", reason: `heartbeat stale by ${age}ms and socket unreachable` };
  }
  return { verdict: "dead", category: "wedged", reason: "ready daemon unreachable despite a fresh heartbeat (wedged)" };
}
var strictMarkerPath = (dataDir2) => join2(dataDir2, ".arbiter-strict-firstcontact");
function strictAbsentGraceExpired(dataDir2, now) {
  try {
    const first = Number(readFileSync(strictMarkerPath(dataDir2), "utf8").trim());
    if (Number.isFinite(first)) return now - first > STARTUP_GRACE_MS;
  } catch {
  }
  try {
    writeFileSync(strictMarkerPath(dataDir2), String(now));
  } catch {
  }
  return false;
}
function clearStrictMarker(dataDir2) {
  try {
    rmSync(strictMarkerPath(dataDir2), { force: true });
  } catch {
  }
}

// arbiter-core/plugin-lib/quarantine.mjs
import { readFileSync as readFileSync2, writeFileSync as writeFileSync2, renameSync, rmSync as rmSync2, mkdirSync, chmodSync } from "node:fs";
import { join as join3, dirname } from "node:path";
import { homedir as homedir2 } from "node:os";
import { createHash, randomBytes } from "node:crypto";
var QUARANTINE_DEVICE_MESSAGE = "LangGuard: this agent is quarantined. Contact your administrator.";
var AI_APP_ID_REQUEST_HEADER = "x-langguard-ai-app-id";
var HARNESS_REQUEST_HEADER = "x-langguard-harness";
var USER_ID_REQUEST_HEADER = "x-langguard-user-id";
var SELF_CHECK_TIMEOUT_MS = 1500;
var CHECK_CACHE_MS = 1e4;
var REFUSAL_BACKOFF_MS = 10 * 6e4;
var REFUSAL_STATUSES = /* @__PURE__ */ new Set([401, 403, 404]);
var NO_TENANT_HOSTS = /* @__PURE__ */ new Set(["app.langguard.ai", "staging.app.langguard.ai", "dev.app.langguard.ai"]);
var MAX_ID_LENGTH = 128;
var LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["127.0.0.1", "[::1]", "::1", "localhost"]);
function quarantineFile(env = process.env) {
  const v = typeof env.ARBITER_QUARANTINE_FILE === "string" ? env.ARBITER_QUARANTINE_FILE.trim() : "";
  return v || join3(homedir2(), ".config", "arbiter", "quarantine.json");
}
function quarantineCheckFile(env = process.env) {
  const v = typeof env.ARBITER_QUARANTINE_CHECK_FILE === "string" ? env.ARBITER_QUARANTINE_CHECK_FILE.trim() : "";
  return v || join3(homedir2(), ".config", "arbiter", "quarantine-check.json");
}
function quarantineRefusalFile(env = process.env) {
  const v = typeof env.ARBITER_QUARANTINE_REFUSAL_FILE === "string" ? env.ARBITER_QUARANTINE_REFUSAL_FILE.trim() : "";
  return v || join3(homedir2(), ".config", "arbiter", "quarantine-refusal.json");
}
function parseQuarantineField(value) {
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return void 0;
  const id = value.id;
  if (typeof id !== "string" || !id.trim() || id.length > MAX_ID_LENGTH) return void 0;
  const exp = value.expiresAt === void 0 ? null : value.expiresAt;
  if (exp !== null && (typeof exp !== "string" || !exp || Number.isNaN(Date.parse(exp)))) return void 0;
  return { id: id.trim(), expiresAt: exp };
}
function isExpired(state, nowMs) {
  if (!state.expiresAt) return false;
  const t = Date.parse(state.expiresAt);
  return Number.isFinite(t) && t <= nowMs;
}
function writeAtomic(path, text2) {
  mkdirSync(dirname(path), { recursive: true, mode: 448 });
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync2(tmp, text2, { mode: 384 });
    renameSync(tmp, path);
  } finally {
    try {
      rmSync2(tmp, { force: true });
    } catch {
    }
  }
  try {
    chmodSync(path, 384);
  } catch {
  }
}
function deleteMarker(env = process.env) {
  try {
    rmSync2(quarantineFile(env), { force: true });
  } catch {
  }
}
function readActiveMarker(env = process.env, nowMs = Date.now()) {
  let raw;
  try {
    raw = readFileSync2(quarantineFile(env), "utf8");
  } catch {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = void 0;
  }
  const state = parseQuarantineField(parsed);
  if (!state) return { id: "unknown", expiresAt: null, learnedAt: new Date(nowMs).toISOString() };
  if (isExpired(state, nowMs)) {
    deleteMarker(env);
    return null;
  }
  const learnedAt = typeof parsed.learnedAt === "string" ? parsed.learnedAt : new Date(nowMs).toISOString();
  return { ...state, learnedAt };
}
function writeMarker(state, env = process.env, nowMs = Date.now()) {
  try {
    writeAtomic(
      quarantineFile(env),
      `${JSON.stringify({ id: state.id, expiresAt: state.expiresAt, learnedAt: new Date(nowMs).toISOString() })}
`
    );
  } catch {
  }
}
function applyQuarantineAnswer(answer, env = process.env, nowMs = Date.now()) {
  if (answer === void 0) return;
  if (answer === null || isExpired(answer, nowMs)) {
    deleteMarker(env);
    return;
  }
  const current = readActiveMarker(env, nowMs);
  if (current && current.id === answer.id && current.expiresAt === answer.expiresAt) return;
  writeMarker(answer, env, nowMs);
}
function takeQuarantineField(text2) {
  if (typeof text2 !== "string" || !text2) return { answer: void 0, text: text2 };
  let parsed;
  try {
    parsed = JSON.parse(text2);
  } catch {
    return { answer: void 0, text: text2 };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { answer: void 0, text: text2 };
  if (!Object.prototype.hasOwnProperty.call(parsed, "quarantine")) return { answer: void 0, text: text2 };
  const answer = parseQuarantineField(parsed.quarantine);
  delete parsed.quarantine;
  return { answer, text: JSON.stringify(parsed) };
}
function readCheck(env, nowMs) {
  try {
    const c = JSON.parse(readFileSync2(quarantineCheckFile(env), "utf8"));
    const t = Date.parse(c?.checkedAt);
    if (!Number.isFinite(t) || t > nowMs || nowMs - t >= CHECK_CACHE_MS) return null;
    return { quarantined: c.quarantined === true };
  } catch {
    return null;
  }
}
function writeCheck(env, nowMs, quarantined) {
  try {
    writeAtomic(
      quarantineCheckFile(env),
      `${JSON.stringify({ checkedAt: new Date(nowMs).toISOString(), quarantined })}
`
    );
  } catch {
  }
}
function refusalTarget(url, key) {
  return createHash("sha256").update(`${url}
${key}`).digest("hex").slice(0, 32);
}
function isRefused(env, nowMs, target) {
  try {
    const r = JSON.parse(readFileSync2(quarantineRefusalFile(env), "utf8"));
    const t = Date.parse(r?.refusedAt);
    return r.target === target && Number.isFinite(t) && t <= nowMs && nowMs - t < REFUSAL_BACKOFF_MS;
  } catch {
    return false;
  }
}
function writeRefusal(env, nowMs, target, status) {
  try {
    writeAtomic(
      quarantineRefusalFile(env),
      `${JSON.stringify({ refusedAt: new Date(nowMs).toISOString(), status, target })}
`
    );
  } catch {
  }
}
function clearRefusal(env) {
  try {
    rmSync2(quarantineRefusalFile(env), { force: true });
  } catch {
  }
}
function headerValue(v) {
  if (typeof v !== "string") return "";
  const t = v.trim();
  return t && t.length <= 256 && /^[\x20-\x7e]+$/.test(t) ? t : "";
}
function selfCheckHeaders({ aiAppId, harness, userId } = {}) {
  const out = {};
  const app = headerValue(aiAppId);
  const h = headerValue(harness).toLowerCase();
  const user = headerValue(userId);
  if (app) out[AI_APP_ID_REQUEST_HEADER] = app;
  if (h) out[HARNESS_REQUEST_HEADER] = h;
  if (user) out[USER_ID_REQUEST_HEADER] = user;
  return out;
}
function selfUrl(serverUrl) {
  let url;
  try {
    url = new URL(serverUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname))) {
    return null;
  }
  if (NO_TENANT_HOSTS.has(url.hostname.replace(/\.$/, ""))) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}/api/arbiter/quarantine/self`;
}
async function checkSelfQuarantine({
  serverUrl,
  apiKey,
  aiAppId,
  harness,
  userId,
  env = process.env,
  now = Date.now,
  timeoutMs = SELF_CHECK_TIMEOUT_MS,
  cache = true
}) {
  const t0 = now();
  if (cache) {
    const cached = readCheck(env, t0);
    if (cached && !cached.quarantined) return { status: "none" };
  }
  const url = selfUrl(serverUrl ?? "");
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!url || !/^lgr_/.test(key) || typeof fetch !== "function") return { status: "unknown" };
  const target = refusalTarget(url, key);
  if (isRefused(env, t0, target)) return { status: "unknown" };
  let body;
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...selfCheckHeaders({ aiAppId, harness, userId })
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.status !== 200) {
      if (REFUSAL_STATUSES.has(res.status)) writeRefusal(env, now(), target, res.status);
      return { status: "unknown" };
    }
    body = await res.json();
  } catch {
    return { status: "unknown" };
  }
  clearRefusal(env);
  const t1 = now();
  if (body && body.quarantined === false) {
    deleteMarker(env);
    writeCheck(env, t1, false);
    return { status: "none" };
  }
  if (body && body.quarantined === true) {
    const state = parseQuarantineField({ id: body.id, expiresAt: body.expiresAt ?? null });
    if (!state) return { status: "unknown" };
    if (isExpired(state, t1)) {
      deleteMarker(env);
      return { status: "none" };
    }
    applyQuarantineAnswer(state, env, t1);
    writeCheck(env, t1, true);
    return { status: "quarantined", state };
  }
  return { status: "unknown" };
}
async function recheckMarker({
  serverUrl,
  apiKey,
  aiAppId,
  harness,
  userId,
  env = process.env,
  now = Date.now
}) {
  const t0 = now();
  const cached = readCheck(env, t0);
  if (cached) {
    return true;
  }
  const r = await checkSelfQuarantine({
    serverUrl,
    apiKey,
    aiAppId,
    harness,
    userId,
    env,
    now,
    cache: false
  });
  if (r.status === "none") return false;
  if (r.status === "unknown") writeCheck(env, now(), true);
  return true;
}

// arbiter-core/plugin-lib/native-gate.mjs
import { readFileSync as readFileSync3 } from "node:fs";
import { homedir as homedir3 } from "node:os";
import { dirname as dirname2, join as join4 } from "node:path";

// arbiter-core/plugin-lib/native-catastrophic.mjs
var WRAPPERS = /* @__PURE__ */ new Map([
  ["sudo", ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U", "--user", "--group", "--host", "--prompt", "--close-from", "--chdir", "--role", "--type", "--other-user", "--command-timeout"]],
  ["doas", ["-u", "-C"]],
  ["env", ["-u", "-C"]],
  ["nice", ["-n"]],
  ["timeout", ["-s", "-k", "--signal", "--kill-after"]],
  ["xargs", ["-n", "-P", "-I", "-L", "-d", "-s", "-E"]],
  ["exec", ["-a"]],
  ["nohup", []],
  ["time", []],
  ["command", []],
  ["builtin", []]
]);
var KEYWORDS = /* @__PURE__ */ new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "{"]);
var SHELLS = /* @__PURE__ */ new Set(["sh", "bash", "zsh", "dash", "ksh", "fish"]);
var ROOT_TARGETS = /* @__PURE__ */ new Set([
  "/",
  "/.",
  "/bin",
  "/boot",
  "/dev",
  "/etc",
  "/home",
  "/lib",
  "/lib64",
  "/media",
  "/mnt",
  "/opt",
  "/proc",
  "/root",
  "/run",
  "/sbin",
  "/srv",
  "/sys",
  "/usr",
  "/var",
  "/Users"
]);
var HOME_TARGETS = /* @__PURE__ */ new Set(["~", "$HOME", "${HOME}"]);
var SAFE_DEVICE = /^of=\/dev\/(null|zero|stdout|stderr|tty|fd\/\d+)$/;
var RULE_ENTRIES = /* @__PURE__ */ new Set([
  "rm -rf /",
  "rm -rf ~",
  "mkfs.",
  "dd if=",
  ":(){:|:&};:",
  "git push --force",
  "git push -f"
]);
var MAX_SCRIPT_DEPTH = 3;
function simpleCommands(command) {
  const commands = [];
  let words = [];
  let word = null;
  let quote = "";
  let quotedStart = false;
  const endWord = () => {
    if (word !== null) words.push(quotedStart && word.startsWith("~") ? `./${word}` : word);
    word = null;
    quotedStart = false;
  };
  const endCommand = () => {
    endWord();
    if (words.length > 0) commands.push(words);
    words = [];
  };
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      if (ch === quote) quote = "";
      else if (ch === "\\" && quote === '"' && i + 1 < command.length) word = (word ?? "") + command[++i];
      else word = (word ?? "") + ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      if (word !== null && word.endsWith("$") && command[i - 1] === "$") word = word.slice(0, -1) || null;
      if (word === null) quotedStart = true;
      word = word ?? "";
    } else if (ch === "#" && word === null) {
      while (i + 1 < command.length && command[i + 1] !== "\n") i++;
    } else if (ch === "\\" && i + 1 < command.length) {
      const next = command[++i];
      if (next !== "\n") word = (word ?? "") + next;
    } else if (ch === " " || ch === "	") {
      endWord();
    } else if (";&|\n\r()`".includes(ch)) {
      endCommand();
    } else {
      word = (word ?? "") + ch;
    }
  }
  endCommand();
  return commands;
}
function commandName(word) {
  return word.slice(word.lastIndexOf("/") + 1);
}
function commandIndex(words) {
  let i = 0;
  for (; ; ) {
    while (i < words.length && (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]) || KEYWORDS.has(words[i]))) i++;
    const name = commandName(words[i] ?? "");
    const valueOptions = WRAPPERS.get(name);
    if (valueOptions === void 0) return i;
    i++;
    while (i < words.length && words[i].startsWith("-")) {
      const option = words[i];
      i += valueOptions.includes(option) || /^-[A-Za-z]{2,}$/.test(option) && valueOptions.includes(`-${option.slice(-1)}`) ? 2 : 1;
    }
    if (name === "timeout") i++;
  }
}
function deleteTarget(word) {
  return word.replace(/\/+/g, "/").replace(/(?:\/\.?\*?)+$/, "") || "/";
}
function rmEntry(args, onList) {
  let recursive = false;
  let force = false;
  for (const arg of args) {
    if (arg === "--recursive") recursive = true;
    else if (arg === "--force") force = true;
    else if (/^-[A-Za-z]+$/.test(arg)) {
      if (/[rR]/.test(arg)) recursive = true;
      if (arg.includes("f")) force = true;
    }
  }
  if (!recursive || !force) return null;
  for (const arg of args) {
    if (arg.startsWith("-")) continue;
    const target = deleteTarget(arg);
    if (ROOT_TARGETS.has(target) && onList("rm -rf /")) return "rm -rf /";
    if ((HOME_TARGETS.has(target) || /^\/(?:Users|home)\/[^/]+$/.test(target)) && onList("rm -rf ~")) return "rm -rf ~";
  }
  return null;
}
function gitPushEntry(args, onList) {
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) i += ["-C", "-c", "--git-dir", "--work-tree"].includes(args[i]) ? 2 : 1;
  if (args[i] !== "push") return null;
  for (const arg of args.slice(i + 1)) {
    if ((arg === "--force" || arg.length > 1 && arg.startsWith("+")) && onList("git push --force")) return "git push --force";
    if (/^-[A-Za-z]*f[A-Za-z]*$/.test(arg) && onList("git push -f")) return "git push -f";
  }
  return null;
}
function entryOfCommand(words, denyList, depth) {
  const at = commandIndex(words);
  const name = commandName(words[at] ?? "");
  const args = words.slice(at + 1);
  const onList = (entry) => denyList.includes(entry);
  if (depth < MAX_SCRIPT_DEPTH) {
    if (name === "eval") return entryOfScript(args.join(" "), denyList, depth + 1);
    if (SHELLS.has(name)) {
      const flag = args.findIndex((arg) => /^-[A-Za-z]*c[A-Za-z]*$/.test(arg));
      const script = flag >= 0 ? args[flag + 1] : void 0;
      if (script !== void 0) return entryOfScript(script, denyList, depth + 1);
    }
  }
  if (name === "rm") return rmEntry(args, onList);
  if ((name === "mkfs" || name.startsWith("mkfs.")) && onList("mkfs.")) return "mkfs.";
  if (name === "dd" && onList("dd if=") && args.some((arg) => arg.startsWith("of=/dev/") && !SAFE_DEVICE.test(arg))) return "dd if=";
  if (name === "git") return gitPushEntry(args, onList);
  for (const entry of denyList) {
    if (RULE_ENTRIES.has(entry)) continue;
    const entryWords = entry.trim().split(/\s+/);
    if (entryWords[0] === name && entryWords.slice(1).every((w, k) => args[k] === w)) return entry;
  }
  return null;
}
function entryOfScript(script, denyList, depth) {
  const unquoted = script.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "").replace(/\s+/g, "");
  if (unquoted.includes(":(){:|:&};:") && denyList.includes(":(){:|:&};:")) return ":(){:|:&};:";
  for (const words of simpleCommands(script)) {
    const entry = entryOfCommand(words, denyList, depth);
    if (entry !== null) return entry;
  }
  return null;
}
function catastrophicShellEntry(command, denyList) {
  return entryOfScript(command, denyList, 0);
}
var CONFIG_SWITCH_HINT = "set nativeAutoAllow: true in ~/.config/arbiter/config.yaml";
function catastrophicBlockReason(entry, switchHint) {
  return `LangGuard Arbiter blocked this command. It matches the entry "${entry}" of the catastrophic deny-list. Do not try the command again in another form. If the command is necessary, the developer can run it in a terminal. To turn off this check, ${switchHint}.`;
}

// arbiter-core/plugin-lib/native-gate.mjs
var CATASTROPHIC_DENY_LIST = [
  "rm -rf /",
  "rm -rf ~",
  "mkfs.",
  "dd if=",
  ":(){:|:&};:",
  "git push --force",
  "git push -f"
];
var SHELL_TOOL = "Bash";
function runDir(env) {
  const explicit = (env.ARBITER_RUN_DIR ?? "").trim();
  if (explicit) return explicit;
  const bearerFile = (env.ARBITER_BEARER_FILE ?? "").trim();
  return join4(bearerFile ? dirname2(bearerFile) : join4(homedir3(), ".config", "arbiter"), "run");
}
function readHint(env) {
  try {
    const hint = JSON.parse(readFileSync3(join4(runDir(env), "native-gate.json"), "utf8"));
    const list = (v) => Array.isArray(v) ? v : [];
    return { enforce: list(hint?.enforce), record: list(hint?.record) };
  } catch {
    return { enforce: [], record: [] };
  }
}
var SELF_PROTECTION_ANCHORS2 = [
  "arbiter",
  "langguard",
  ".claude",
  ".codex",
  ".cursor",
  ".gemini",
  ".config",
  "kill",
  "fuser",
  "launchctl",
  "systemctl",
  "base_url",
  "api_base",
  ".zshrc",
  ".zshenv",
  ".zprofile",
  ".zlogin",
  ".bashrc",
  ".bash_profile",
  ".bash_login",
  ".profile",
  "config.fish"
];
var LOCATING_VARIABLES = [
  "ARBITER_GLOBAL_CONFIG",
  "ARBITER_PROJECT_CONFIG",
  "ARBITER_BEARER_FILE",
  "ARBITER_RUN_DIR",
  "ARBITER_SOCKET",
  "ARBITER_LOCKFILE",
  "ARBITER_DATA_DIR",
  "ARBITER_QUARANTINE_FILE",
  "ARBITER_BUNDLE_DIR",
  "ARBITER_OPA_PATH",
  "CLAUDE_PLUGIN_DATA",
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME"
];
var TEXT_ESCAPE = /\\\\(?:u\{?[0-9a-f]{4}|x[0-9a-f]{2}|[0-3][0-7]{2})/;
function mayMatchSelfProtection(body, env = process.env, home = homedir3()) {
  let text2;
  try {
    text2 = JSON.stringify(body?.tool_input ?? "").toLowerCase();
  } catch {
    return true;
  }
  if (TEXT_ESCAPE.test(text2)) return true;
  const cwd = (typeof body?.cwd === "string" ? body.cwd : "").replace(/\\/g, "/").toLowerCase();
  const homeDir = home.replace(/\\/g, "/").toLowerCase();
  if (cwd === "" || `${homeDir}/`.startsWith(cwd.endsWith("/") ? cwd : `${cwd}/`)) return true;
  if (SELF_PROTECTION_ANCHORS2.some((anchor) => text2.includes(anchor) || cwd.includes(anchor))) return true;
  if (/[*?[]/.test(text2) && (text2.includes("~") || text2.includes("home") || text2.includes(homeDir))) return true;
  for (const name of LOCATING_VARIABLES) {
    const moved = (env[name] ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
    if (moved === "") continue;
    const parent = moved.slice(0, Math.max(moved.lastIndexOf("/"), 1));
    if (text2.includes(moved.slice(moved.lastIndexOf("/") + 1))) return true;
    if (`${cwd}/`.startsWith(`${parent}/`) || `${moved}/`.startsWith(`${cwd}/`)) return true;
  }
  return false;
}
function daemonPids(env, dataDir2) {
  const configDir = join4(homedir3(), ".config", "arbiter");
  const files = [
    (env.ARBITER_LOCKFILE ?? "").trim() || join4(configDir, "daemon.json"),
    join4(configDir, "daemon-state.json"),
    ...dataDir2 ? [join4(dataDir2, "daemon-state.json")] : []
  ];
  const pids = [];
  for (const file of files) {
    try {
      const pid = JSON.parse(readFileSync3(file, "utf8"))?.pid;
      if (Number.isInteger(pid) && pid > 0) pids.push(pid);
    } catch {
    }
  }
  return pids;
}
async function selfProtectionRow(body, { env = process.env, dataDir: dataDir2 } = {}) {
  const input = body?.tool_input;
  if (typeof body?.tool_name !== "string" || input === null || typeof input !== "object") return null;
  if (!mayMatchSelfProtection(body, env)) return null;
  const { selfProtectionContext: selfProtectionContext2, selfProtectionReason: selfProtectionReason2 } = await Promise.resolve().then(() => (init_self_protection(), self_protection_exports));
  const mayKill = typeof input.command === "string" && input.command.includes("kill");
  const cwd = typeof body.cwd === "string" ? body.cwd : void 0;
  return selfProtectionReason2(body.tool_name, input, selfProtectionContext2(env, homedir3(), cwd, mayKill ? { pids: daemonPids(env, dataDir2) } : {}));
}
async function selfProtectionRoute(bodyRaw, options = {}) {
  let body;
  try {
    body = JSON.parse(bodyRaw);
  } catch {
    return null;
  }
  const row = await selfProtectionRow(body, options);
  if (row === null) return null;
  const { selfProtectionBlockReason: selfProtectionBlockReason2 } = await Promise.resolve().then(() => (init_self_protection(), self_protection_exports));
  return { kind: "deny", reason: selfProtectionBlockReason2(row) };
}
function routeNative(bodyRaw, { gated, autoAllow, env = process.env }) {
  let body;
  try {
    body = JSON.parse(bodyRaw);
  } catch {
    return { kind: "mcp" };
  }
  const name = body?.tool_name;
  if (typeof name !== "string" || name.startsWith("mcp__")) return { kind: "mcp" };
  if (autoAllow || !gated.has(name)) return { kind: "skip" };
  const command = body.tool_input?.command;
  if (name === SHELL_TOOL && typeof command === "string") {
    const entry = catastrophicShellEntry(command, CATASTROPHIC_DENY_LIST);
    if (entry !== null) return { kind: "deny", reason: catastrophicBlockReason(entry, CONFIG_SWITCH_HINT) };
  }
  const hint = readHint(env);
  if (hint.enforce.includes(name)) return { kind: "enforce" };
  if (hint.record.includes(name)) return { kind: "record" };
  return { kind: "skip" };
}

// arbiter-core/plugin-lib/ipc-auth.mjs
import http from "node:http";
import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, createHash as createHash2, createHmac, hkdfSync, randomBytes as randomBytes2, timingSafeEqual } from "node:crypto";
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  linkSync,
  lstatSync,
  mkdirSync as mkdirSync2,
  openSync,
  readFileSync as readFileSync4,
  renameSync as renameSync2,
  rmSync as rmSync3,
  unlinkSync,
  writeFileSync as writeFileSync3,
  writeSync
} from "node:fs";
import { dirname as dirname3, join as join5, win32 } from "node:path";
import { homedir as homedir4 } from "node:os";
var MODE_TABLE = Object.freeze({
  enforce: Object.freeze({ VERIFIED: "relay", UNVERIFIED: "block", ABSENT: "grace" }),
  advisory: Object.freeze({ VERIFIED: "relay", UNVERIFIED: "nothing", ABSENT: "nothing" })
});
var BODY_LIMIT_BYTES = 4 * 1024 * 1024;
var KEY_RE = /^[0-9a-f]{64}$/;
var MAC_RE = /^[0-9a-f]{64}$/;
var TAG_BYTES = 16;
var POSTURE_LOG_LIMIT_BYTES = 1024 * 1024;
var SOCKET_PATH_LIMIT = 100;
var RETRY_BACKOFFS_MS = [0, 150, 300, 600];
var EXEC_TIMEOUT_MS = 3e3;
var RUN_DIR_TRUST_TTL_MS = 60 * 60 * 1e3;
var RETRIED_REASONS = /* @__PURE__ */ new Set(["timeout", "reset", "unreachable", "silent"]);
var ALIVE_FILE = "daemon.alive";
var POWERSHELL = "WindowsPowerShell\\v1.0\\powershell.exe";
var O_NOFOLLOW = fsConstants.O_NOFOLLOW ?? 0;
var sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function runDirPath(env = process.env) {
  const explicit = (env.ARBITER_RUN_DIR ?? "").trim();
  if (explicit) return explicit;
  const bearerFile = (env.ARBITER_BEARER_FILE ?? "").trim();
  return join5(bearerFile ? dirname3(bearerFile) : join5(homedir4(), ".config", "arbiter"), "run");
}
function ensureRunDir(dir, deps = {}) {
  const windows = (deps.platform ?? process.platform) === "win32";
  try {
    if (!windows) {
      mkdirSync2(dirname3(dir), { recursive: true });
      try {
        mkdirSync2(dir, { mode: 448 });
      } catch (err) {
        if (err?.code !== "EEXIST") throw err;
      }
    }
    const st = lstatSync(dir);
    if (st.isSymbolicLink()) return { ok: false, dir, reason: "symlink" };
    if (!st.isDirectory()) return { ok: false, dir, reason: "not-directory" };
    if (windows) return { ok: true, dir };
    const euid = process.geteuid?.() ?? -1;
    if (euid >= 0 && st.uid !== euid) return { ok: false, dir, reason: "owner" };
    if ((st.mode & 63) !== 0) return { ok: false, dir, reason: "mode" };
    return { ok: true, dir };
  } catch {
    return { ok: false, dir, reason: "io" };
  }
}
var SYSTEM_SID = "S-1-5-18";
var ADMINISTRATORS_SID = "S-1-5-32-544";
var SDDL_ALIASES = { SY: SYSTEM_SID, BA: ADMINISTRATORS_SID };
var SDDL_ACCOUNT_RIDS = { LA: "500", LG: "501" };
var ALLOW_ACE_TYPES = /* @__PURE__ */ new Set(["A", "OA", "XA", "ZA"]);
var OWNER_PLACEHOLDERS = /* @__PURE__ */ new Set(["CO", "S-1-3-0", "OW", "S-1-3-4"]);
var SDDL_TRUSTEE = "S-1-[0-9-]+|[A-Z]{2}";
var SDDL_RE = new RegExp(`^O:(${SDDL_TRUSTEE})(?:G:(?:${SDDL_TRUSTEE}))?D:([A-Z_]*)(.*)$`);
function parseSddl(sddl) {
  const parts = SDDL_RE.exec(sddl.trim());
  if (!parts) return null;
  if (parts[2].includes("NO_ACCESS_CONTROL")) return null;
  const text2 = parts[3];
  const aces = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text2.length; i++) {
    const char = text2.charAt(i);
    if (depth === 0 && char !== "(") return text2.startsWith("S:", i) ? { owner: parts[1], aces } : null;
    if (char === "(" && depth++ === 0) start = i + 1;
    if (char === ")" && --depth === 0) {
      const fields = text2.slice(start, i).split(";");
      if (fields.length < 6) return null;
      aces.push({ type: fields[0], trustee: fields[5] });
    }
  }
  return depth === 0 ? { owner: parts[1], aces } : null;
}
function trusteeSid(trustee, userSid) {
  const alias = SDDL_ALIASES[trustee];
  if (alias) return alias;
  const rid = SDDL_ACCOUNT_RIDS[trustee];
  if (rid && userSid.endsWith(`-${rid}`)) return userSid;
  return trustee;
}
function judgeAcl(sddl, userSid) {
  const acl = parseSddl(sddl);
  if (acl === null) return { ok: false, reason: "acl-unreadable", detail: "no owner and DACL in the Get-Acl output" };
  const allowed = /* @__PURE__ */ new Set([userSid.toUpperCase(), SYSTEM_SID, ADMINISTRATORS_SID]);
  const foreign = /* @__PURE__ */ new Set();
  if (!allowed.has(trusteeSid(acl.owner, userSid).toUpperCase())) foreign.add(`O:${acl.owner}`);
  for (const ace of acl.aces) {
    if (!ALLOW_ACE_TYPES.has(ace.type) || OWNER_PLACEHOLDERS.has(ace.trustee.toUpperCase())) continue;
    if (!allowed.has(trusteeSid(ace.trustee, userSid).toUpperCase())) foreign.add(ace.trustee);
  }
  return foreign.size === 0 ? { ok: true } : { ok: false, reason: "acl-foreign", principals: [...foreign] };
}
function parseUserSid(whoami) {
  return /\bS-1-\d+(?:-\d+)+\b/.exec(whoami)?.[0] ?? null;
}
var ownerOnlyGrants = (userSid) => [userSid, SYSTEM_SID, ADMINISTRATORS_SID].map((sid) => `*${sid}:(OI)(CI)F`);
function makeOwnerOnlyDir(dir, userSid, exec) {
  mkdirSync2(dirname3(dir), { recursive: true });
  try {
    mkdirSync2(dir);
  } catch (err) {
    if (err?.code !== "EEXIST") throw err;
    return;
  }
  try {
    exec("icacls.exe", [dir, "/inheritance:r", "/grant:r", ...ownerOnlyGrants(userSid)]);
  } catch (err) {
    rmSync3(dir, { recursive: true, force: true });
    throw err;
  }
}
var currentUserSid = (exec) => parseUserSid(exec("whoami.exe", ["/user", "/fo", "csv", "/nh"]));
var powershell = (exec, command, timeoutMs) => exec(POWERSHELL, ["-NoProfile", "-NonInteractive", "-Command", command], timeoutMs);
var quotedForPowershell = (text2) => `'${text2.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
function readSddls(dirs, exec) {
  const lines = powershell(exec, `(Get-Acl -LiteralPath ${dirs.map(quotedForPowershell).join(",")}).Sddl`).split(/\r?\n/).filter((line) => line.trim() !== "");
  return lines.length === dirs.length ? lines : null;
}
var runDirTrustDir = (env = process.env) => join5((env.LOCALAPPDATA ?? "").trim() || join5(homedir4(), "AppData", "Local"), "LangGuard", "arbiter-run-trust");
function secureWindowsRunDir(dir, exec, trustDir) {
  try {
    const userSid = currentUserSid(exec);
    if (userSid === null) return { ok: false, reason: "acl-unreadable", detail: "whoami gave no SID" };
    const dirs = trustDir === void 0 ? [dir] : [dir, trustDir];
    for (const each of dirs) makeOwnerOnlyDir(each, userSid, exec);
    const sddls = readSddls(dirs, exec);
    if (sddls === null) return { ok: false, reason: "acl-unreadable", detail: "Get-Acl did not give one SDDL for each directory" };
    for (const [index, sddl] of sddls.entries()) {
      const judged = judgeAcl(sddl, userSid);
      if (!judged.ok) return index === 0 ? judged : { ...judged, dir: dirs[index] };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: "acl-unreadable", detail: String(err?.message ?? err) };
  }
}
function system32Exec(env = process.env) {
  const system32 = win32.join(env.SystemRoot ?? env.SYSTEMROOT ?? "C:\\Windows", "System32");
  return (file, args, timeoutMs = EXEC_TIMEOUT_MS) => execFileSync(win32.join(system32, file), args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: timeoutMs });
}
function runDirTrustFile(runDir2, env = process.env) {
  return join5(runDirTrustDir(env), `${createHash2("sha256").update(runDir2).digest("hex").slice(0, 32)}.json`);
}
function readRunDirTrust(runDir2, env = process.env) {
  try {
    const record = JSON.parse(readFileSync4(runDirTrustFile(runDir2, env), "utf8"));
    return (record?.state === "ok" || record?.state === "failed") && Number.isFinite(record.checkedAt) ? record : null;
  } catch {
    return null;
  }
}
function writeRunDirTrust(runDir2, state, { env = process.env, now = Date.now } = {}) {
  try {
    const file = runDirTrustFile(runDir2, env);
    const temp = `${file}.${process.pid}.${randomBytes2(6).toString("hex")}`;
    writeFileSync3(temp, JSON.stringify({ dir: runDir2, state, checkedAt: now() }), { mode: 384 });
    renameSync2(temp, file);
    return true;
  } catch {
    return false;
  }
}
function recordedRunDirCheck(runDir2, env, now) {
  const trust = readRunDirTrust(runDir2, env);
  if (trust?.state === "failed") return "failedUntilDaemonStart";
  const age = now() - (trust?.checkedAt ?? Number.NaN);
  return age >= 0 && age < RUN_DIR_TRUST_TTL_MS ? "passedThisHour" : "due";
}
function shimTrustsRunDir(runDir2, { env = process.env, exec, now = Date.now }) {
  const recorded = recordedRunDirCheck(runDir2, env, now);
  if (recorded !== "due") return recorded === "passedThisHour";
  const check = secureWindowsRunDir(runDir2, exec, runDirTrustDir(env));
  if (check.ok || check.reason === "acl-foreign") writeRunDirTrust(runDir2, check.ok ? "ok" : "failed", { env, now });
  return check.ok;
}
function loadOrCreateIpcKey(dir, deps = {}) {
  const run = ensureRunDir(dir, deps);
  if (!run.ok) return run;
  const path = join5(dir, "ipc-key");
  const temp = join5(dir, `.ipc-key.${process.pid}.${randomBytes2(6).toString("hex")}`);
  try {
    const fd = openSync(temp, fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY, 384);
    try {
      writeSync(fd, `${randomBytes2(32).toString("hex")}
`);
    } finally {
      closeSync(fd);
    }
    try {
      linkSync(temp, path);
    } catch (err) {
      if (err?.code !== "EEXIST") throw err;
    }
  } catch {
  } finally {
    try {
      unlinkSync(temp);
    } catch {
    }
  }
  let key;
  try {
    const fd = openSync(path, fsConstants.O_RDONLY | O_NOFOLLOW);
    try {
      key = readFileSync4(fd, "utf8").trim();
    } finally {
      closeSync(fd);
    }
  } catch {
    return { ok: false, dir, reason: "key-unreadable" };
  }
  return KEY_RE.test(key) ? { ok: true, key, dir } : { ok: false, dir, reason: "key-malformed" };
}
function socketPath(env = process.env, port = 52746) {
  const explicit = (env.ARBITER_SOCKET ?? "").trim();
  if (explicit) return explicit;
  const primary = join5(runDirPath(env), port === 52746 ? "S.arbiter.sock" : `S.arbiter.${port}.sock`);
  if (Buffer.byteLength(primary) < SOCKET_PATH_LIMIT) return primary;
  const name = createHash2("sha256").update(primary).digest("hex").slice(0, 12);
  return join5("/tmp", `arbiter-${process.geteuid?.() ?? 0}`, `S.${name}.sock`);
}
function ownerOnly(st, euid, isType) {
  return !st.isSymbolicLink() && isType(st) && st.uid === euid && (st.mode & 63) === 0;
}
function checkSocket(path, deps = {}) {
  const euid = (deps.geteuid ?? (() => process.geteuid?.() ?? -1))();
  const entry = (at) => {
    try {
      return lstatSync(at);
    } catch (err) {
      return err?.code === "ENOENT" ? "absent" : "untrusted";
    }
  };
  const dir = entry(dirname3(path));
  if (typeof dir === "string") return dir;
  if (!ownerOnly(dir, euid, (st) => st.isDirectory())) return "untrusted";
  const sock = entry(path);
  if (typeof sock === "string") return sock;
  return ownerOnly(sock, euid, (st) => st.isSocket()) ? "ok" : "untrusted";
}
function deriveIpcKeys(key) {
  const master = Buffer.from(key, "hex");
  return {
    req: createHmac("sha256", master).update("arbiter-ipc-req-v1").digest(),
    resp: createHmac("sha256", master).update("arbiter-ipc-resp-v1").digest(),
    enc: Buffer.from(hkdfSync("sha256", master, Buffer.alloc(0), "arbiter-ipc-enc-v1", 32))
  };
}
var ivFor = (direction, nonce) => createHash2("sha256").update(`arbiter-ipc-iv-v1
${direction}
${nonce}`).digest().subarray(0, 12);
var requestAad = ({ method, path, ts, nonce }) => Buffer.from(["req", method.toUpperCase(), path, ts, nonce].join("\n"));
var responseAad = ({ nonce, status }) => Buffer.from(["resp", nonce, String(status)].join("\n"));
function seal(keys, iv, aad, plain) {
  const cipher = createCipheriv("aes-256-gcm", keys.enc, iv);
  cipher.setAAD(aad);
  return Buffer.concat([cipher.update(typeof plain === "string" ? Buffer.from(plain, "utf8") : plain), cipher.final(), cipher.getAuthTag()]);
}
function open(keys, iv, aad, sealed) {
  if (sealed.length < TAG_BYTES) return null;
  const split = sealed.length - TAG_BYTES;
  try {
    const decipher = createDecipheriv("aes-256-gcm", keys.enc, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(aad);
    decipher.setAuthTag(sealed.subarray(split));
    return Buffer.concat([decipher.update(sealed.subarray(0, split)), decipher.final()]);
  } catch {
    return null;
  }
}
var sealRequestBody = (keys, bound, plain) => seal(keys, ivFor("req", bound.nonce), requestAad(bound), plain);
var openResponseBody = (keys, bound, sealed) => open(keys, ivFor("resp", bound.nonce), responseAad(bound), sealed);
var sha256Hex = (body) => createHash2("sha256").update(body).digest("hex");
function requestMac(keys, { method, path, ts, nonce, body }) {
  const text2 = [method.toUpperCase(), path, ts, nonce, sha256Hex(body)].join("\n");
  return createHmac("sha256", keys.req).update(text2).digest("hex");
}
function responseMac(keys, { nonce, status, body }) {
  const text2 = [nonce, String(status), sha256Hex(body)].join("\n");
  return createHmac("sha256", keys.resp).update(text2).digest("hex");
}
function responseMacValid(keys, { nonce, status, body, mac }) {
  if (typeof mac !== "string" || !MAC_RE.test(mac)) return false;
  return timingSafeEqual(Buffer.from(mac, "hex"), Buffer.from(responseMac(keys, { nonce, status, body }), "hex"));
}
function readEndpoint(runDir2) {
  try {
    const path = join5(runDir2, "daemon-endpoint.json");
    const st = lstatSync(path);
    if (!st.isFile()) return null;
    if (process.platform !== "win32") {
      if (st.uid !== process.geteuid?.() || (st.mode & 18) !== 0) return null;
    }
    const endpoint = JSON.parse(readFileSync4(path, "utf8"));
    return endpoint && typeof endpoint === "object" ? endpoint : null;
  } catch {
    return null;
  }
}
function isHeldExclusive(path) {
  try {
    closeSync(openSync(path, fsConstants.O_RDONLY));
    return false;
  } catch (err) {
    return err?.code !== "ENOENT";
  }
}
function classifyAttempt(attempt, context) {
  const result = classifyAnswer(attempt, context);
  if (result.kind === "VERIFIED" || context.daemonAlive === void 0) return result;
  if (context.daemonAlive()) {
    if (result.kind === "ABSENT") return { kind: "UNVERIFIED", reason: "unreachable" };
    return result.reason === "timeout" ? { kind: "UNVERIFIED", reason: "silent" } : result;
  }
  return result.kind === "ABSENT" ? result : { kind: "ABSENT", reason: "stale-endpoint" };
}
function classifyAnswer(attempt, context) {
  if ("code" in attempt) {
    if (attempt.code === "ETIMEDOUT") return { kind: "UNVERIFIED", reason: "timeout" };
    if (attempt.code === "ECONNRESET" || attempt.code === "EPIPE") return { kind: "UNVERIFIED", reason: "reset" };
    return { kind: "ABSENT", reason: String(attempt.code ?? "no connection") };
  }
  if (attempt.mac === void 0) return { kind: "UNVERIFIED", reason: "no-mac" };
  if (!responseMacValid(context.keys, { ...attempt, nonce: context.nonce })) return { kind: "UNVERIFIED", reason: "bad-mac" };
  const plain = openResponseBody(context.keys, { nonce: context.nonce, status: attempt.status }, attempt.body);
  if (plain === null) return { kind: "UNVERIFIED", reason: "bad-cipher" };
  if (attempt.status === 401 || attempt.status === 403) return { kind: "UNVERIFIED", reason: "refused" };
  return { kind: "VERIFIED", status: attempt.status, text: plain.toString("utf8") };
}
function sendOnce({ socket, method, path, body, headers, timeoutMs }) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => req.destroy(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })), timeoutMs);
    const settle = (attempt) => {
      clearTimeout(timer);
      resolve(attempt);
    };
    const req = http.request(
      { socketPath: socket, path, method, headers: { "Content-Type": "application/octet-stream", "Content-Length": body.length, ...headers } },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("error", (err) => settle({ code: err?.code ?? "ECONNRESET" }));
        res.on("end", () => {
          const mac = res.headers["x-arbiter-resp-mac"];
          settle({ status: res.statusCode ?? 0, body: Buffer.concat(chunks), mac: typeof mac === "string" ? mac : void 0 });
        });
      }
    );
    req.on("error", (err) => settle({ code: err?.code ?? "ECONNRESET" }));
    req.end(body);
  });
}
function appendPostureEvent(runDir2, event, deps = {}) {
  try {
    if (!ensureRunDir(runDir2, deps).ok) return;
    const flags = fsConstants.O_APPEND | fsConstants.O_CREAT | fsConstants.O_WRONLY | O_NOFOLLOW;
    const fd = openSync(join5(runDir2, "posture.jsonl"), flags, 384);
    try {
      if (fstatSync(fd).size < POSTURE_LOG_LIMIT_BYTES) writeSync(fd, `${JSON.stringify(event)}
`);
    } finally {
      closeSync(fd);
    }
  } catch {
  }
}
async function callDaemon(options) {
  const body = Buffer.from(options.body ?? "", "utf8");
  if (body.length + TAG_BYTES > BODY_LIMIT_BYTES) return { kind: "UNVERIFIED", reason: "too-large" };
  const result = await exchange(options, body);
  if (result.kind === "UNVERIFIED") {
    appendPostureEvent(runDirPath(options.env ?? process.env), {
      ts: (/* @__PURE__ */ new Date()).toISOString(),
      event: "unverified",
      harness: options.harness,
      phase: options.phase,
      reason: result.reason
    }, { platform: options.platform });
  }
  return result;
}
async function exchange(options, body) {
  const env = options.env ?? process.env;
  const method = options.method ?? "POST";
  const runDir2 = runDirPath(env);
  const platform = options.platform ?? process.platform;
  const pipe = platform === "win32";
  const exec = options.exec ?? system32Exec(env);
  if (pipe && !shimTrustsRunDir(runDir2, { env, exec, now: options.now })) return { kind: "UNVERIFIED", reason: "run-dir" };
  const loaded = loadOrCreateIpcKey(runDir2, { platform });
  if (!loaded.ok) return { kind: "UNVERIFIED", reason: loaded.reason.startsWith("key") ? "key" : "run-dir" };
  const keys = deriveIpcKeys(loaded.key);
  const deadline = Date.now() + (options.budgetMs ?? 0);
  const daemonAlive = pipe ? options.daemonAlive ?? (() => isHeldExclusive(join5(runDir2, ALIVE_FILE))) : void 0;
  let unverified = null;
  let absent = { kind: "ABSENT", reason: "no attempt" };
  for (let i = 0; i < RETRY_BACKOFFS_MS.length; i++) {
    if (i > 0) {
      if (Date.now() + RETRY_BACKOFFS_MS[i] >= deadline) break;
      await sleep(RETRY_BACKOFFS_MS[i]);
    }
    let socket;
    if (pipe) {
      const recorded = readEndpoint(runDir2)?.pipe;
      socket = typeof recorded === "string" ? recorded : "";
    } else {
      socket = socketPath(env, options.port);
      const checked = checkSocket(socket);
      if (checked === "untrusted") return { kind: "UNVERIFIED", reason: "socket" };
      if (checked === "absent") {
        absent = { kind: "ABSENT", reason: "ENOENT" };
        continue;
      }
    }
    const timeoutMs = i === 0 ? options.timeoutMs : Math.min(options.timeoutMs, deadline - Date.now());
    const ts = String(Date.now());
    const nonce = randomBytes2(16).toString("hex");
    const bound = { method, path: options.path, ts, nonce };
    const sealed = sealRequestBody(keys, bound, body);
    const headers = { "X-Arbiter-Ts": ts, "X-Arbiter-Nonce": nonce, "X-Arbiter-Mac": requestMac(keys, { ...bound, body: sealed }) };
    const attempt = socket === "" ? { code: "ENOENT" } : await sendOnce({ socket, method, path: options.path, body: sealed, headers, timeoutMs });
    const result = classifyAttempt(attempt, { keys, nonce, daemonAlive });
    if (result.kind === "VERIFIED") return result;
    if (result.kind === "ABSENT") absent = result;
    else if (RETRIED_REASONS.has(result.reason)) unverified = result;
    else return result;
  }
  return unverified ?? absent;
}
async function daemonAnswersSigned(options) {
  const result = await exchange({ ...options, method: "GET", path: "/health", budgetMs: 0 }, Buffer.alloc(0));
  return result.kind === "VERIFIED";
}
function unverifiedReason(result, _port, { advisory = false } = {}) {
  const endpoint = process.platform === "win32" ? "the Arbiter pipe" : "the Arbiter socket";
  const outcome = advisory ? "Nothing was added to the context. The call was not blocked." : "Blocked.";
  if (result.reason === "too-large") {
    return `LangGuard Arbiter: this hook input is larger than ${BODY_LIMIT_BYTES / 1024 / 1024} MiB, the limit of the Arbiter daemon. ${outcome}`;
  }
  if (result.reason === "unreachable" || result.reason === "silent") {
    return `LangGuard Arbiter: your Arbiter daemon runs and gives no answer. ${outcome} A daemon that gives no answer for 30 s is replaced at the next session start or prompt.`;
  }
  const cause = result.reason === "run-dir" || result.reason === "key" ? "the Arbiter run directory (~/.config/arbiter/run) is not a private directory of this user" : result.reason === "socket" ? "the Arbiter socket (~/.config/arbiter/run/S.arbiter.sock) or its directory is not private to this user" : `the process on ${endpoint} did not prove that it is your Arbiter daemon (${result.reason})`;
  return `LangGuard Arbiter: ${cause}. ${outcome} Close the program that holds ${endpoint} or fix the directory, then restart your editor.`;
}

// arbiter-codex/plugin/bin/hook.mjs
var GATED_NATIVE_TOOLS = /* @__PURE__ */ new Set(["Bash"]);
var nativeCall = false;
var HOST = "127.0.0.1";
var PORT = Number(process.env.ARBITER_HOOK_DAEMON_PORT) || 52746;
var ENFORCE_RETRY_BUDGET_MS = 2e3;
var ENFORCE_ATTEMPT_TIMEOUT_MS = 1200;
var ADVISORY_TIMEOUT_MS = 1500;
var PORT_PROBE_TIMEOUT_MS = 400;
var CONNECT_ERROR_CODES = /* @__PURE__ */ new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE"
]);
var phase = process.argv[2];
var dataDir = resolveDataDir(process.env);
function readGlobalConfigText() {
  const path = process.env.ARBITER_GLOBAL_CONFIG ?? join6(homedir5(), ".config", "arbiter", "config.yaml");
  try {
    return readFileSync5(path, "utf8");
  } catch {
    return "";
  }
}
var configText = readGlobalConfigText();
var ENFORCEMENT_MODE = yamlScalar(configText, "enforcementMode") === "strict" || process.env.ARBITER_CODEX_ENFORCE === "1" ? "strict" : "cooperative";
var sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
function exitWith(code, stdoutText) {
  process.exitCode = code;
  if (stdoutText) {
    process.stdout.write(stdoutText, () => process.exit(code));
  } else {
    process.exit(code);
  }
}
function emit(result) {
  if (result.stderr) warn(result.stderr);
  exitWith(result.exitCode, result.stdout || void 0);
}
function stampHarness(bodyRaw) {
  try {
    const parsed = JSON.parse(bodyRaw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return bodyRaw;
    parsed.arbiter_harness = "codex";
    return JSON.stringify(parsed);
  } catch {
    return bodyRaw;
  }
}
function coerceCodexDecision(decision) {
  return decision === "allow" ? "allow" : "deny";
}
function shapeEnforceResult(daemonResponse) {
  const hso = daemonResponse?.hookSpecificOutput;
  const raw = hso?.permissionDecision;
  const decision = coerceCodexDecision(raw);
  if (decision === "allow" || nativeCall && hso && raw === void 0) return { stdout: "", stderr: "", exitCode: 0 };
  let reason = typeof hso?.permissionDecisionReason === "string" ? hso.permissionDecisionReason : void 0;
  if (raw === "ask") {
    const note = "Approval happens in LangGuard \u2014 denied here (Codex has no interactive approval path). Ask an admin to approve this tool in LangGuard, then retry.";
    reason = reason ? `${reason} ${note}` : note;
  }
  const out = {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: decision,
      ...reason ? { permissionDecisionReason: reason } : {}
    }
  };
  return {
    stdout: JSON.stringify(out),
    stderr: reason ?? "Blocked by LangGuard Arbiter",
    exitCode: 2
  };
}
function shapeBlockableResult(daemonResponse) {
  if (daemonResponse?.decision === "block") {
    const reason = typeof daemonResponse.reason === "string" ? daemonResponse.reason : "Blocked by LangGuard Arbiter";
    return { stdout: JSON.stringify({ decision: "block", reason }), stderr: reason, exitCode: 2 };
  }
  return { stdout: "", stderr: "", exitCode: 0 };
}
function shapeScreenResult(daemonResponse) {
  if (typeof daemonResponse?.hookSpecificOutput?.additionalContext === "string") {
    return { stdout: JSON.stringify(daemonResponse), stderr: "", exitCode: 0 };
  }
  return { stdout: "", stderr: "", exitCode: 0 };
}
function enforceDenyResult(reason) {
  const out = {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason
    }
  };
  return { stdout: JSON.stringify(out), stderr: reason, exitCode: 2 };
}
function callLoopback(hookPhase, bodyRaw, timeoutMs, budgetMs = 0) {
  return callDaemon({
    host: HOST,
    port: PORT,
    path: `/hook/${hookPhase}`,
    body: bodyRaw,
    timeoutMs,
    budgetMs,
    dataDir,
    harness: "codex",
    phase: hookPhase
  });
}
async function maybeSpawnDaemonFallback(bodyRaw) {
  let event;
  try {
    event = JSON.parse(bodyRaw)?.hook_event_name;
  } catch {
  }
  if (event !== "SessionStart" && event !== "UserPromptSubmit") return;
  const pluginRoot = process.env.PLUGIN_ROOT;
  if (!pluginRoot) return;
  if (await daemonAnswersSigned({ host: HOST, port: PORT, timeoutMs: PORT_PROBE_TIMEOUT_MS })) return;
  if (!REMOTE_SAAS_HOST) {
    warnHostNotSet();
    return;
  }
  const launch = join6(pluginRoot, "monitor", "launch.mjs");
  try {
    const child = spawn(
      process.execPath,
      [launch, "--data-dir", dataDir],
      { detached: true, stdio: "ignore", env: process.env }
    );
    child.unref();
  } catch {
  }
}
async function handleAdvisory(hookPhase, bodyRaw) {
  if (hookPhase === "screen") {
    try {
      await maybeSpawnDaemonFallback(bodyRaw);
    } catch {
    }
  }
  const res = await callLoopback(hookPhase, bodyRaw, ADVISORY_TIMEOUT_MS);
  if (MODE_TABLE.advisory[res.kind] === "relay" && res.status >= 200 && res.status < 300) {
    const q = handleReplyQuarantine(res.text);
    if (q.blocked) return;
    if (!q.text) {
      exitWith(0);
      return;
    }
    let daemonResponse;
    try {
      daemonResponse = JSON.parse(q.text);
    } catch {
      exitWith(0);
      return;
    }
    emit(hookPhase === "screen" ? shapeScreenResult(daemonResponse) : shapeBlockableResult(daemonResponse));
    return;
  }
  if (res.kind === "UNVERIFIED") warn(`${hookPhase}: ${unverifiedReason(res, PORT, { advisory: true })}`);
  if (await quarantineFallback()) return;
  exitWith(0);
}
function relayEnforceResponse(res) {
  clearStrictMarker(dataDir);
  const q = handleReplyQuarantine(res.text);
  if (q.blocked) return;
  let daemonResponse;
  try {
    daemonResponse = JSON.parse(q.text);
  } catch {
    emit(enforceDenyResult("Arbiter daemon returned an unparseable enforce response \u2014 failing CLOSED."));
    return;
  }
  emit(shapeEnforceResult(daemonResponse));
}
function failEnforceViaGraceTable(reasonPrefix) {
  const now = Date.now();
  const state = readDaemonState(dataDir);
  if (state) clearStrictMarker(dataDir);
  const g = classifyGrace(state, now);
  const strict = ENFORCEMENT_MODE === "strict";
  if (!REMOTE_SAAS_HOST && (g.category === "absent" || g.category === "no-daemon")) {
    warnHostNotSet();
    if (strict && g.category === "absent") {
      emit(enforceDenyResult(`LangGuard Arbiter: ${HOST_NOT_SET} Strict mode: BLOCKING (fail-CLOSED).`));
      return;
    }
  }
  const block = g.verdict === "dead" || strict && g.category === "no-daemon" || strict && g.category === "absent" && strictAbsentGraceExpired(dataDir, now);
  if (block) {
    emit(enforceDenyResult(
      `${reasonPrefix} (${g.reason}) \u2014 ${strict ? "strict mode, " : ""}BLOCKING (fail-CLOSED).${REMOTE_SAAS_HOST ? "" : ` ${HOST_NOT_SET}`}`
    ));
  } else {
    warn(`enforce: ${reasonPrefix} (${g.reason})${strict ? " [within cold-start grace]" : ""} \u2014 failing OPEN.`);
    exitWith(0);
  }
}
async function handleEnforce(bodyRaw) {
  const res = await callLoopback("enforce", bodyRaw, ENFORCE_ATTEMPT_TIMEOUT_MS, ENFORCE_RETRY_BUDGET_MS);
  const action = MODE_TABLE.enforce[res.kind];
  if (action === "block") {
    emit(enforceDenyResult(unverifiedReason(res, PORT)));
    return;
  }
  if (action === "grace") {
    if (await quarantineFallback()) return;
    failEnforceViaGraceTable("Arbiter daemon unavailable");
    return;
  }
  if (res.status >= 200 && res.status < 300) {
    relayEnforceResponse(res);
    return;
  }
  if (await quarantineFallback()) return;
  warn(`enforce: daemon reachable but returned HTTP ${res.status} \u2014 failing OPEN.`);
  exitWith(0);
}
var REMOTE_SAAS_HOST = (process.env.ARBITER_SERVER_URL ?? "").trim() || (process.env.LANGGUARD_HOST ?? "").trim() || yamlScalar(configText, "host") || void 0;
var HOST_NOT_SET = "LangGuard host not set: set ARBITER_SERVER_URL or LANGGUARD_HOST, or host: in ~/.config/arbiter/config.yaml.";
var hostNotSetWarned = false;
function warnHostNotSet() {
  if (hostNotSetWarned) return;
  hostNotSetWarned = true;
  warn(HOST_NOT_SET);
}
function portalBase() {
  try {
    return new URL(REMOTE_SAAS_HOST).origin;
  } catch {
    return "your LangGuard portal";
  }
}
var LGR_RE = /^lgr_/;
var REMOTE_LOOPBACK_HOSTS = /* @__PURE__ */ new Set(["127.0.0.1", "[::1]", "::1", "localhost"]);
var stripBrackets = (h) => h.replace(/^\[|\]$/g, "");
function resolveRemoteTarget() {
  const envUrl = (process.env.ARBITER_DAEMON_URL ?? "").trim();
  const raw = (envUrl || (yamlScalar(configText, "daemonUrl") ?? "")).trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { invalid: true, raw, reason: "unparseable daemonUrl" };
  }
  const isHttps = url.protocol === "https:";
  if (!isHttps) {
    if (url.protocol !== "http:") {
      return { invalid: true, raw, reason: `unsupported protocol "${url.protocol}"` };
    }
    if (!REMOTE_LOOPBACK_HOSTS.has(url.hostname)) {
      return { invalid: true, raw, reason: "plain-http is only allowed for loopback \u2014 use https://" };
    }
  }
  const port = url.port ? Number(url.port) : isHttps ? 443 : 80;
  const pathBase = url.pathname.replace(/\/+$/, "");
  return { invalid: false, raw, host: url.hostname, port, isHttps, pathBase };
}
var REMOTE = resolveRemoteTarget();
function resolveRemoteCredential() {
  return (process.env.LANGGUARD_API_KEY ?? yamlScalar(configText, "apiKey") ?? "").trim();
}
var REMOTE_ENFORCE_ATTEMPT_TIMEOUT_MS = 2500;
var REMOTE_ENFORCE_BUDGET_MS = 5e3;
var REMOTE_ADVISORY_TIMEOUT_MS = 1500;
async function postHookRemote(hookPhase, bodyRaw, timeoutMs, bearer) {
  const transport = REMOTE.isHttps ? (await import("node:https")).default : http2;
  const connectHost = stripBrackets(REMOTE.host);
  return new Promise((resolve, reject) => {
    const payload = Buffer.from(bodyRaw ?? "", "utf8");
    const req = transport.request(
      {
        host: connectHost,
        port: REMOTE.port,
        path: `${REMOTE.pathBase}/hook/${hookPhase}`,
        method: "POST",
        ...REMOTE.isHttps ? { servername: connectHost } : {},
        headers: {
          "Content-Type": "application/json",
          "Content-Length": payload.length,
          Authorization: `Bearer ${bearer}`
        }
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on(
          "end",
          () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") })
        );
        res.on("error", reject);
      }
    );
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => {
      const e = new Error(`remote POST timed out after ${timeoutMs}ms`);
      e.code = "ETIMEDOUT";
      req.destroy(e);
    });
    req.end(payload);
  });
}
async function postHookRemoteWithRetry(hookPhase, bodyRaw, budgetMs, bearer) {
  const deadline = Date.now() + budgetMs;
  const backoffs = [0, 200, 500, 1e3];
  let lastErr;
  for (let i = 0; i < backoffs.length; i++) {
    if (backoffs[i] > 0) await sleep2(backoffs[i]);
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      return await postHookRemote(
        hookPhase,
        bodyRaw,
        Math.min(REMOTE_ENFORCE_ATTEMPT_TIMEOUT_MS, remaining),
        bearer
      );
    } catch (err) {
      lastErr = err;
      if (!CONNECT_ERROR_CODES.has(err?.code)) throw err;
    }
  }
  throw lastErr ?? Object.assign(new Error("cloud daemon unreachable"), { code: "ECONNREFUSED" });
}
function remoteEnforceFail(reason) {
  if (ENFORCEMENT_MODE === "strict") {
    emit(enforceDenyResult(`LangGuard Arbiter: ${reason} \u2014 BLOCKING (strict mode, fail-CLOSED).`));
  } else {
    warn(`enforce (remote): ${reason} \u2014 failing OPEN (cooperative).`);
    exitWith(0);
  }
}
function relayEnforceResponseRemote(res) {
  const q = handleReplyQuarantine(res.text);
  if (q.blocked) return;
  let daemonResponse;
  try {
    daemonResponse = JSON.parse(q.text);
  } catch {
    emit(enforceDenyResult("Arbiter cloud daemon returned an unparseable enforce response \u2014 failing CLOSED."));
    return;
  }
  emit(shapeEnforceResult(daemonResponse));
}
function maybeWarnHostCollision() {
  try {
    const saasHost = new URL(REMOTE_SAAS_HOST).hostname;
    if (saasHost && stripBrackets(REMOTE.host) === stripBrackets(saasHost)) {
      warn("Arbiter: daemonUrl points at your LangGuard host, not an Arbiter daemon \u2014 hooks will 404");
    }
  } catch {
  }
}
async function handleEnforceRemote(bodyRaw) {
  if (REMOTE.invalid) {
    remoteEnforceFail(
      `invalid daemonUrl (${REMOTE.reason}) \u2014 fix daemonUrl in ~/.config/arbiter/config.yaml`
    );
    return;
  }
  maybeWarnHostCollision();
  const credential = resolveRemoteCredential();
  if (!credential || !LGR_RE.test(credential)) {
    const why = credential ? "the configured API key is not an lgr_ tenant key" : "no API key found";
    remoteEnforceFail(
      `cloud daemon configured but ${why} \u2014 get a key at ${portalBase()}/arbiter/connect (or from your admin) and add apiKey: to ~/.config/arbiter/config.yaml`
    );
    return;
  }
  let res;
  try {
    res = await postHookRemoteWithRetry("enforce", bodyRaw, REMOTE_ENFORCE_BUDGET_MS, credential);
  } catch (err) {
    if (await quarantineFallback()) return;
    remoteEnforceFail(
      `cloud daemon ${REMOTE.raw} unreachable (${err?.code ?? "network error"}) \u2014 coverage gap`
    );
    return;
  }
  if (res.status >= 200 && res.status < 300) {
    relayEnforceResponseRemote(res);
    return;
  }
  if (await quarantineFallback()) return;
  if (res.status === 401) {
    remoteEnforceFail(
      `credential rejected by ${REMOTE.raw} \u2014 get a new key at ${portalBase()}/arbiter/connect (or from your admin) and update apiKey: in ~/.config/arbiter/config.yaml`
    );
    return;
  }
  if (res.status === 404) {
    remoteEnforceFail(
      `${REMOTE.raw} does not appear to be an Arbiter daemon \u2014 check daemonUrl in ~/.config/arbiter/config.yaml`
    );
    return;
  }
  remoteEnforceFail(`cloud daemon ${REMOTE.raw} returned HTTP ${res.status}`);
}
async function handleAdvisoryRemote(hookPhase, bodyRaw) {
  if (REMOTE.invalid) {
    warn(`${hookPhase} (remote): invalid daemonUrl (${REMOTE.reason}) \u2014 skipping (fail-OPEN).`);
    exitWith(0);
    return;
  }
  maybeWarnHostCollision();
  const credential = resolveRemoteCredential();
  if (!credential || !LGR_RE.test(credential)) {
    exitWith(0);
    return;
  }
  try {
    const res = await postHookRemote(hookPhase, bodyRaw, REMOTE_ADVISORY_TIMEOUT_MS, credential);
    if (res.status >= 200 && res.status < 300) {
      const q = handleReplyQuarantine(res.text);
      if (q.blocked) return;
      if (!q.text) {
        exitWith(0);
        return;
      }
      let daemonResponse;
      try {
        daemonResponse = JSON.parse(q.text);
      } catch {
        exitWith(0);
        return;
      }
      emit(hookPhase === "screen" ? shapeScreenResult(daemonResponse) : shapeBlockableResult(daemonResponse));
      return;
    }
  } catch {
  }
  if (await quarantineFallback()) return;
  exitWith(0);
}
async function mainRemote(bodyRaw) {
  switch (phase) {
    case "enforce":
      await handleEnforceRemote(bodyRaw);
      return;
    case "screen":
    case "evidence":
    case "verify":
      await handleAdvisoryRemote(phase, bodyRaw);
      return;
    default:
      warn(`unknown phase "${String(phase)}" \u2014 no-op (exit 0).`);
      exitWith(0);
  }
}
var hookBody = "";
function hookEventName() {
  try {
    const v = JSON.parse(hookBody)?.hook_event_name;
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}
var NATIVE_AUTO_ALLOW = yamlScalar(configText, "nativeAutoAllow") === "true";
async function finishNativeLocally(bodyRaw) {
  const route = await selfProtectionRoute(bodyRaw, { dataDir }) ?? routeNative(bodyRaw, { gated: GATED_NATIVE_TOOLS, autoAllow: NATIVE_AUTO_ALLOW });
  if (route.kind === "mcp") return false;
  nativeCall = true;
  if (route.kind === "enforce") return false;
  const res = route.kind === "skip" || REMOTE ? null : await callLoopback("enforce", bodyRaw, ENFORCE_ATTEMPT_TIMEOUT_MS, 0);
  if (route.kind === "deny") {
    emit(enforceDenyResult(route.reason));
    return true;
  }
  if (res !== null && MODE_TABLE.enforce[res.kind] === "relay" && res.status >= 200 && res.status < 300) {
    relayEnforceResponse(res);
    return true;
  }
  exitWith(0);
  return true;
}
function quarantineUserId() {
  if (REMOTE) return void 0;
  const v = (process.env.ARBITER_USER_ID ?? "").trim();
  return v || void 0;
}
function quarantineCheckArgs() {
  const aiAppId = (process.env.ARBITER_AI_APP_ID ?? "").trim();
  const userId = quarantineUserId();
  const apiKey = resolveRemoteCredential();
  if (!REMOTE_SAAS_HOST && LGR_RE.test(apiKey)) warnHostNotSet();
  return {
    serverUrl: REMOTE_SAAS_HOST,
    // the SaaS host, never the daemonUrl
    apiKey,
    harness: "codex",
    ...aiAppId ? { aiAppId } : {},
    ...userId ? { userId } : {}
  };
}
function blockQuarantined() {
  if (phase === "enforce") {
    emit(enforceDenyResult(QUARANTINE_DEVICE_MESSAGE));
    return;
  }
  if (hookEventName() === "SessionStart") {
    warn(QUARANTINE_DEVICE_MESSAGE);
    exitWith(
      0,
      JSON.stringify({
        hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: QUARANTINE_DEVICE_MESSAGE }
      })
    );
    return;
  }
  emit({
    stdout: JSON.stringify({ decision: "block", reason: QUARANTINE_DEVICE_MESSAGE }),
    stderr: QUARANTINE_DEVICE_MESSAGE,
    exitCode: 2
  });
}
async function quarantineGate() {
  if (!readActiveMarker()) return false;
  if (phase === "screen" && !REMOTE) {
    try {
      await maybeSpawnDaemonFallback(hookBody);
    } catch {
    }
  }
  if (!await recheckMarker(quarantineCheckArgs())) return false;
  blockQuarantined();
  return true;
}
async function quarantineFallback() {
  if (phase !== "enforce" && phase !== "screen") return false;
  const r = await checkSelfQuarantine(quarantineCheckArgs());
  if (r.status !== "quarantined") return false;
  blockQuarantined();
  return true;
}
function handleReplyQuarantine(text2) {
  const { answer, text: clean } = takeQuarantineField(text2);
  if (answer && (phase === "enforce" || phase === "screen")) {
    blockQuarantined();
    return { blocked: true, text: clean };
  }
  return { blocked: false, text: clean };
}
async function main() {
  const bodyRaw = stampHarness(await readStdin());
  hookBody = bodyRaw;
  if (phase === "enforce" || phase === "screen") {
    if (await quarantineGate()) return;
    if (phase === "enforce" && await finishNativeLocally(bodyRaw)) return;
  }
  if (REMOTE) {
    await mainRemote(bodyRaw);
    return;
  }
  switch (phase) {
    case "enforce":
      await handleEnforce(bodyRaw);
      return;
    case "screen":
    case "evidence":
    case "verify":
      await handleAdvisory(phase, bodyRaw);
      return;
    default:
      warn(`unknown phase "${String(phase)}" \u2014 no-op (exit 0).`);
      exitWith(0);
  }
}
main().catch((err) => {
  warn(`shim error (failing OPEN): ${String(err?.stack ?? err)}`);
  exitWith(0);
});
