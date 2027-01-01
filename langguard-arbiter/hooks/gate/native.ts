import type { CatchHandler, Hook } from 'claude-code'
import { loadedOptions } from '../config.ts'
import { DEFAULT_CATASTROPHIC_DENY_LIST, catastrophicBlockReason, catastrophicShellEntry } from '../vendor/core/pure.ts'
import { MODEL, effectiveMode, noteCatch } from './fail-mode.ts'
import { inputOf } from './hooks.ts'

const SWITCH_HINT = 'set the option "Skip the shell command check" of the LangGuard Arbiter plugin in /config'

export const nativeDeny = (entry: string): string => catastrophicBlockReason(entry, SWITCH_HINT)

// For a shell command the mod decides with the catastrophic list only: it needs no server and
// no OPA. A command that is not on the list goes on with no decision of the mod, so the
// permission rules and prompts of the developer decide. The shell classifier and the policies
// of the organization for native tools run in the daemon path (arbiter-shell native-gate.ts).
export const gateNativeToolCall: Hook<'tool.call'> = ($, e, next) => {
  if (loadedOptions().config.nativeAutoAllow) return next(e)
  const { command } = inputOf(e)
  const entry = typeof command === 'string' ? catastrophicShellEntry(command, DEFAULT_CATASTROPHIC_DENY_LIST) : null
  return entry === null ? next(e) : { deny: nativeDeny(entry) }
}

// Without it the engine skips a gate that threw, and the command runs. The handler makes no $ call (R1).
export const failNativeToolCall: CatchHandler<Hook<'tool.call'>> = ($, e, next) => {
  noteCatch(next.called)
  return next.called || effectiveMode() !== 'strict' ? next(e) : { deny: MODEL.unchecked }
}
