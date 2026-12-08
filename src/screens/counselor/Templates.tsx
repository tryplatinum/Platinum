// Templates: the one place the firm's reusable material is managed. Rows
// grouped by kind, each group with its own "New template", and Edit, Duplicate
// and Archive on every row. Using a template
// happens where the counselor already is (a student's tasks, the Students
// table, a message box, Essays), never from this page. `?kind=essay` opens it
// on one kind: the Essays page's `All templates` card.

import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { TEMPLATE_KINDS, TEMPLATE_KIND_LABEL, TEMPLATE_KIND_PURPOSE, type TemplateKind } from '../../../shared/templates'
import { Menu, opensMenu, under } from '../../components/files/browser/Menu'
import { MotionList } from '../../components/motion'
import { TemplateEditor, summaryOf } from '../../components/templates'
import { PageHelp } from '../../components/PageHelp'
import { Button, CheckRow, Empty, FilterChips, KindIcon, PageHeader, Section, useConfirm, usePageTitle, useToast } from '../../components/ui'
import { useData, useStore } from '../../store/store'
import type { Template } from '../../types'

type Filter = 'all' | TemplateKind

export default function Templates() {
  const data = useData()
  const toast = useToast()
  const confirm = useConfirm()
  const { duplicateTemplate, archiveTemplate } = useStore.getState()
  const [params] = useSearchParams()
  const [filter, setFilter] = useState<Filter>(() => {
    const asked = params.get('kind')
    return TEMPLATE_KINDS.find((k) => k === asked) ?? 'all'
  })
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<{ template?: Template; kind: TemplateKind }>()
  const [menu, setMenu] = useState<ReturnType<typeof under>>()
  usePageTitle('Templates')

  const all = data.templates ?? []
  const live = all.filter((t) => !t.archived)
  const archived = all.length - live.length
  const shown = (showArchived ? all : live).filter((t) => filter === 'all' || t.kind === filter)
  const usedBy = (t: Template) => data.tasks.filter((x) => x.templateId === t.id).length

  const kinds = TEMPLATE_KINDS.filter((k) => filter === 'all' || filter === k)

  return (
    <>
      <PageHeader
        title="Templates"
        rule
        help={<PageHelp page="templates" />}
        actions={
          // The one filled button: it asks which kind, then opens the editor.
          <Button variant="primary" {...opensMenu((el) => setMenu(under(el)))} aria-expanded={Boolean(menu)}>
            New template
            <ChevronDown size={16} strokeWidth={1.75} aria-hidden />
          </Button>
        }
        below={
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <FilterChips
          label="Kind of template"
          value={filter}
          onChange={setFilter}
          options={[{ value: 'all' as Filter, label: 'All', count: live.length }, ...TEMPLATE_KINDS.map((k) => ({ value: k as Filter, label: `${TEMPLATE_KIND_LABEL[k]}s`, count: live.filter((t) => t.kind === k).length }))]}
        />
        {archived > 0 && (
          <CheckRow checked={showArchived} onChange={setShowArchived}>
            Show archived ({archived})
          </CheckRow>
        )}
      </div>
        }
      />
      {menu && <Menu label="New template" at={menu} onClose={() => setMenu(undefined)} items={TEMPLATE_KINDS.map((k) => ({ label: TEMPLATE_KIND_LABEL[k], onChoose: () => setEditing({ kind: k }) }))} />}

      {all.length === 0 && <Empty title="No templates yet." />}

      <div className="flex flex-col gap-12">
        {kinds.map((k) => {
          const rows = shown.filter((t) => t.kind === k)
          return (
            <Section
              key={k}
              title={`${TEMPLATE_KIND_LABEL[k]}s`}
              count={rows.length || undefined}
              action={
                <Button variant="text" aria-label={`New ${TEMPLATE_KIND_LABEL[k].toLowerCase()}`} onClick={() => setEditing({ kind: k })}>
                  New template
                </Button>
              }
            >
              {rows.length === 0 ? (
                <p className="text-caption flex min-h-10 items-center border-b border-line text-muted">{TEMPLATE_KIND_PURPOSE[k]}</p>
              ) : (
                <MotionList label={`${TEMPLATE_KIND_LABEL[k]}s`} itemClassName="border-b border-line">
                  {rows.map((t) => (
                    <div key={t.id} className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-1 py-2">
                      <KindIcon kind={k === 'task_plan' ? 'task' : k === 'message' ? 'weekly' : k === 'essay' ? 'file' : 'template'} name={TEMPLATE_KIND_LABEL[k]} />
                      <div className="min-w-[12rem] flex-1">
                        <p className="text-row">
                          {t.name}
                          {t.archived && <span className="text-caption ml-2 text-muted">Archived</span>}
                        </p>
                        <p className="text-caption text-muted">
                          {summaryOf(t)}
                          {usedBy(t) > 0 && ` · ${usedBy(t)} ${usedBy(t) === 1 ? 'task' : 'tasks'} made`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3">
                        {!t.archived && (
                          <Button variant="text" onClick={() => setEditing({ template: t, kind: t.kind })} aria-label={`Edit ${t.name}`}>
                            Edit
                          </Button>
                        )}
                        <Button
                          variant="text"
                          aria-label={`Duplicate ${t.name}`}
                          onClick={() => {
                            duplicateTemplate(t.id)
                            toast(`Made a copy of “${t.name}”.`)
                          }}
                        >
                          Duplicate
                        </Button>
                        <Button
                          variant="text"
                          aria-label={`${t.archived ? 'Bring back' : 'Archive'} ${t.name}`}
                          onClick={async () => {
                            // What archiving does is said here, where it is decided, and nowhere else.
                            if (!t.archived && !(await confirm({ title: `Archive “${t.name}”`, body: 'Archive is not delete: tasks and drafts already made from a template keep working, and an archived template can be brought back.', action: 'Archive' }))) return
                            archiveTemplate(t.id, !t.archived)
                            toast(t.archived ? `“${t.name}” is back in the list.` : `Archived “${t.name}”.`)
                          }}
                        >
                          {t.archived ? 'Bring back' : 'Archive'}
                        </Button>
                      </div>
                    </div>
                  ))}
                </MotionList>
              )}
            </Section>
          )
        })}
      </div>

      {editing && <TemplateEditor key={editing.template?.id ?? editing.kind} template={editing.template} kind={editing.kind} onClose={() => setEditing(undefined)} />}
    </>
  )
}
