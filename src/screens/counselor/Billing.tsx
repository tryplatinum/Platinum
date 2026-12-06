// The Billing place: Hours, Invoices, Students, Setup.
// An owner sees all four with money. A counselor sees "Hours": their own time
// and hours left, with money only while the firm lets counselors see prices.

import { Clock } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button, Empty, PageHeader, SkeletonRows, TabPanel, Tabs, usePageTitle, useTab, type TabItem } from '../../components/ui'
import { useAmounts, useBilling } from '../../services/billing'
import { HoursTab } from './billing/HoursTab'
import { InvoicesTab } from './billing/InvoicesTab'
import { LogTime } from './billing/LogTime'
import { ICON, useMe, useOwner } from './billing/parts'
import { SetupTab } from './billing/SetupTab'
import { StudentsTab } from './billing/StudentsTab'

type TabKey = 'hours' | 'invoices' | 'students' | 'setup'

export default function Billing() {
  const owner = useOwner()
  const amounts = useAmounts()
  const me = useMe()
  const status = useBilling((s) => s.status)
  const overview = useBilling((s) => s.overview)
  const [logging, setLogging] = useState(false)

  // Read the overview, then make the entries of meetings that have ended.
  useEffect(() => {
    const { load, sync } = useBilling.getState()
    void load().then(() => sync())
  }, [me])

  const fromCalendar = overview?.settings.fromCalendar ?? true
  const mine = (overview?.entries ?? []).filter((e) => e.counselorId === me && e.state === 'to_confirm' && (fromCalendar || e.source !== 'calendar')).length
  const tabs: TabItem<TabKey>[] = owner
    ? [
        { key: 'hours', label: 'Hours', count: mine },
        { key: 'invoices', label: 'Invoices', count: (overview?.invoices ?? []).filter((i) => i.status === 'draft').length },
        { key: 'students', label: 'Students' },
        { key: 'setup', label: 'Setup' },
      ]
    : [
        { key: 'hours', label: 'My hours', count: mine },
        { key: 'students', label: 'Students' },
      ]
  const tab = useTab(tabs)
  usePageTitle(owner ? 'Billing' : 'Hours')
  return (
    <>
      <PageHeader
        title={owner ? 'Billing' : 'Hours'}
        rule
        below={<Tabs tabs={tabs} label="Billing" />}
        actions={
          <Button variant="primary" onClick={() => setLogging(true)}>
            <Clock {...ICON} />
            Log time
          </Button>
        }
      />
      <div className="mt-6 pb-16">
        {status === 'off' ? (
          <Empty title="Billing is not set up yet" />
        ) : !overview ? (
          status === 'ready' ? (
            <Empty title="Couldn’t read billing.">
              <Button onClick={() => void useBilling.getState().load(true)}>Try again</Button>
            </Empty>
          ) : (
            <SkeletonRows />
          )
        ) : (
          <TabPanel tab={tab} label={tabs.find((t) => t.key === tab)?.label ?? ''}>
            {tab === 'hours' && <HoursTab amounts={amounts} owner={owner} />}
            {tab === 'invoices' && owner && <InvoicesTab />}
            {tab === 'students' && <StudentsTab amounts={amounts} />}
            {tab === 'setup' && owner && <SetupTab />}
          </TabPanel>
        )}
      </div>
      {logging && <LogTime onClose={() => setLogging(false)} />}
    </>
  )
}
