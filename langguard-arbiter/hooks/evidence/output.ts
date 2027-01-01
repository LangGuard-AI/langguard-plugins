import type { ArbiterMode } from '../../types'
import type { Judgment } from '../gate/machine.ts'

// Fixed text only: no server text may reach the model (L15).
export const MODEL_OUTPUT = {
  withhold: '[LangGuard] Output withheld by an organization policy.',
  withhold_unchecked: '[LangGuard] Output withheld. LangGuard could not check it.',
} as const

export const checksOutput = (value: boolean | 'unknown'): boolean => value !== false

export const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    const text = (block as { text?: unknown } | null)?.text
    if (typeof text === 'string') parts.push(text)
  }
  return parts.join('\n')
}

// The result of next(e) in a tool.call hook. Claude Code 2.1.358 gives `text` and the content blocks as `result`; the test kit gives `result.content` and no `text`.
export function resultTextOf(ran: { text?: unknown; result?: unknown }): string {
  if (typeof ran.text === 'string' && ran.text !== '') return ran.text
  const blocks = (ran.result as { content?: unknown } | null)?.content
  return textOf(blocks === undefined ? ran.result : blocks)
}

// Claude Code gives these id prefixes to a call that the code of the REPL tool makes (Code Mode).
const SCRIPT_CALL_ID = /^(?:repl_|toolu_cc_)/

export const isScriptCall = (toolUseId: string): boolean => SCRIPT_CALL_ID.test(toolUseId)

// The text a script call gets in place of its output, or null when the output passes. The seam has no dialog, so an evidence ASK withholds like a BLOCK, as on session.append.
export function scriptOutputDeny(judgment: Judgment, mode: ArbiterMode): string | null {
  if (judgment.kind === 'verdict') return judgment.verdict === 'ALLOW' ? null : MODEL_OUTPUT.withhold
  return mode === 'strict' ? MODEL_OUTPUT.withhold_unchecked : null
}

const checkedAtCall = new Set<string>()

export function noteCheckedAtCall(toolUseId: string): void {
  checkedAtCall.add(toolUseId)
}

export const takeCheckedAtCall = (toolUseId: string): boolean => checkedAtCall.delete(toolUseId)
