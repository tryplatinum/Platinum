// A story on its own page: /app/students/:studentId/stories/:storyId. The
// content is StoryDoc; this file finds the student and says where Back goes.

import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import type { CameFrom } from '../../../../shared/essayWorkspace'
import { usePageTitle } from '../../../components/ui'
import { findStudent, fullName } from '../../../lib/derive'
import { useData } from '../../../store/store'
import { DocPeek } from './DocPeek'
import { StoryDoc } from './StoryDoc'

export default function StoryPage() {
  const data = useData()
  const { studentId, storyId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const student = findStudent(data, studentId)
  usePageTitle('Story')
  if (!student || !storyId) return <Navigate to="/app/students" replace />
  const stories = `/app/students/${student.id}?tab=essays&view=stories`
  // Reached from another document: back to it. Otherwise to the student's stories.
  const from = (location.state as { from?: CameFrom } | null)?.from
  const back = from ? { label: `Back to ${from.label}`, onBack: () => void navigate(from.to) } : { label: `Back to ${fullName(student)}, Stories`, onBack: () => void navigate(stories) }
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <StoryDoc key={storyId} student={student} storyId={storyId} where="page" back={back} onGone={() => void navigate(stories, { replace: true })} />
      <DocPeek student={student} />
    </div>
  )
}
