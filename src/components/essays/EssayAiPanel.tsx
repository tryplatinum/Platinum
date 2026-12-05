// The AI tab of the essay editor. A stub: the essay AI branch replaces what is
// inside. Whatever arrives here only comments and asks; it never writes,
// rewrites or completes essay text.

import type { Student, StudentDocument } from '../../types'

export function EssayAiPanel(_props: { essay: StudentDocument; student: Student; versionId?: string }) {
  return <p className="text-body text-muted">AI tools arrive with the essay AI branch.</p>
}
