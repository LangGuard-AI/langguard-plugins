# LangGuard Arbiter

LangGuard Arbiter checks every MCP tool call your agent makes against your organization's policies before the call runs. It allows the call, blocks it, or asks you. No LLM makes the decision.

## What you need

- A LangGuard account and an API key
- Google Antigravity 2.0 or later, or `agy` 1.5.22 or later if you install with the CLI
- Node.js 20 or later on your PATH

## Set up

1. In LangGuard, open **Settings**, **Arbiter Management**, **Deployment**, and create a key.
2. Copy the command on that page and run it in your terminal. It writes `~/.config/arbiter/config.yaml`.
3. Start a new Antigravity session.
4. Ask the agent to run the `setup-arbiter` skill, which tells you if Arbiter is ready.

Keep your API key out of the chat.

## What it checks

Your policies decide whether an MCP tool call is allowed, blocked, or shown to you for approval. Antigravity asks for that approval every time, even if you chose "Always Allow" before.

Arbiter also blocks a short list of destructive shell commands, such as `rm -rf /`. Other shell commands run without a check. We have not verified the built-in browser tool, so do not rely on Arbiter to control it.

In cooperative mode, which is the default, calls can still run when the local daemon is down. Set `enforcementMode: strict` to block MCP tool calls in that case.

## What it runs and downloads

The hooks start a local daemon. If you also use the LangGuard plugins for Codex or Cursor, they share it.

The daemon checks policies on your machine with [OPA](https://www.openpolicyagent.org/). It downloads OPA only if you allow it. To allow it, add `opaDownload: true` to `~/.config/arbiter/config.yaml`. The daemon then downloads the pinned release from `openpolicyagent.org` when there is no valid copy at `~/.config/arbiter/bin/opa`, and uses the download only if its SHA-256 matches the value in `opa/opa-checksums.json`. Without OPA, every check goes to your LangGuard server.

An administrator of your LangGuard account can stop the daemon from LangGuard. They can change the enforcement mode of this machine only if you add `remoteModeChange: true` to the same file. Each command from LangGuard is logged in `~/.config/arbiter/command-audit.log`, including one that the daemon ignores.

Both settings apply the next time the daemon starts. A project's `.arbiter.yaml` cannot turn them on. If the Codex or Cursor plugin starts the shared daemon, both are on unless the file sets them to `false`.

## What it sends

The plugin sends data only to the LangGuard server in your configuration.

- After each tool call, in every workspace: the tool name and up to 10,000 characters of redacted tool output. This covers shell output and files the agent reads. LangGuard uses it to check content policies, such as those on personal data.
- Before an MCP tool call: the tool name and a hash of the arguments.
- With both: the session ID, recent tool names and decisions, your user ID (your Git email or OS user name), and an ID for this install.
- In regular status reports: the machine's host name, operating system, enforcement mode and plugin state.

Your prompts and the arguments themselves are not sent.

### What redaction covers

Redaction happens on your machine, before anything is sent. Passwords, API keys, tokens and private keys become `[REDACTED]`. Email addresses, phone numbers, card numbers, national ID numbers, dates of birth and public IP addresses become fixed fake values, so LangGuard can still tell that a result held personal data. An email address keeps its domain.

Redaction works by matching patterns. It does not recognize names, postal addresses or confidential text in general, and it can miss a secret in an unusual format.

## Update and remove

To update, run the install command again. To remove the plugin, run `agy plugin uninstall langguard-arbiter`.

## Help

Read the [documentation](https://docs.langguard.ai/settings/arbiter-deployment/) or email <support@langguard.ai>.
