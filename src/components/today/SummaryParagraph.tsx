// The morning summary's sentences as one paragraph (MorningSummary.tsx), in the
// order the server gave them, each followed by one space. A sentence with a link
// is a quiet inline link: a dotted underline at rest, so it is told apart without
// colour, solid on hover and focus, with the focus ring. A sentence whose ref was
// dropped has no link and is plain text. A screen reader reads the paragraph
// through as one block, and each link by its own sentence.
//
// Kept apart from MorningSummary so scripts/test-daily-brief.ts can render it.

import { Fragment } from 'react'
import { Link } from 'react-router-dom'
import { paragraphParts, type SummaryLine } from '../../lib/morningSummary'
import { Spark } from '../Logo'

export const SENTENCE_LINK =
  'rounded-[2px] underline decoration-dotted decoration-1 underline-offset-4 outline-none hover:decoration-solid focus-visible:decoration-solid focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface'

export function SummaryParagraph({ lines }: { lines: SummaryLine[] }) {
  return (
    <p data-summary-paragraph className="text-body text-heading [overflow-wrap:anywhere]">
      <Spark size={14} className="mr-1.5 align-[-1px]" />
      {paragraphParts(lines).map((part, i) => (
        <Fragment key={i}>
          {part.to ? (
            <Link to={part.to} data-summary-sentence className={SENTENCE_LINK}>
              {part.text}
            </Link>
          ) : (
            <span data-summary-sentence>{part.text}</span>
          )}
          {part.gap && ' '}
        </Fragment>
      ))}
    </p>
  )
}
