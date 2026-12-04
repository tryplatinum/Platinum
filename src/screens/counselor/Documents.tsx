// Documents: every student's files, laid out like a drive. A rail of places
// (To file, Recent, All students, From Google Drive), a breadcrumb, folders you
// open, a list or a grid, and one "Upload" button. The browser itself is
// components/files/browser; a student's Documents tab uses the same one.
//
// "To file" is where a counselor's upload sits until a person files it. It is
// not shown on any student's page before that.

import { FileBrowser } from '../../components/files/browser/FileBrowser'
import { PageHelp } from '../../components/PageHelp'
import { PageHeader, usePageTitle } from '../../components/ui'

export default function Documents() {
  usePageTitle('Documents')
  return (
    <>
      <FileBrowser header={({ actions, toolbar }) => <PageHeader title="Documents" rule actions={actions} below={toolbar} help={<PageHelp page="documents" />} />} />
    </>
  )
}
