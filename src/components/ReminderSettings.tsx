// Settings, Reminders. One switch for the firm, "Send reminders automatically",
// off by default, and under it each rule as a plain on or off with its days.
//
// Nothing new is stored. A rule that is on is saved as "needs_approval" while
// the switch is off and "automatic" while it is on (reminderSwitch in
// lib/reminders.ts holds that mapping). Flipping the switch rewrites every rule
// that is on, in one save. Only the firm's owner flips it.
//
// The switch covers rule reminders only. A parent update, a recap, an assistant
// draft, a template message and a typed message always wait for a press.

import { useState } from 'react'
import { WEEKDAYS } from '../lib/derive'
import { reminderSwitch } from '../lib/reminders'
import { attempt, useData, useStore } from '../store/store'
import { SettingRow, Toggle } from './settings'
import { SkippedReminders } from './SkippedReminders'
import { Section, cx, inputBase, useConfirm } from './ui'

export const AUTOMATIC_OFF_LINE = 'Reminders are drafted for you. Nothing is sent until you approve it.'
export const AUTOMATIC_ON_LINE = 'Reminders from the rules below are sent without asking. They go from your account, while you have Platinum open. Messages written after a meeting always wait for you.'
const OWNER_ONLY = 'Only the firm’s owner can change this.'

export function ReminderSettings() {
  const { reminderRules: rules, firm } = useData()
  const owner = useStore((s) => s.account.status === 'ready' && s.account.role === 'owner')
  const { updateRule, updateFirm, setRuleModes } = useStore.getState()
  const confirm = useConfirm()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const state = reminderSwitch(rules)

  const flip = async (to: boolean) => {
    setProblem(undefined)
    if (to && !(await confirm({ title: 'Send reminders automatically?', body: 'Reminders will be sent without your approval. You can undo each one for 10 seconds, and turn this off at any time.', action: 'Turn on' }))) return
    setBusy(true)
    const saved = await attempt(() => setRuleModes(state.flipped(to)))
    setBusy(false)
    // The store has put the rules back, so the switch is where it was.
    if (!saved.ok) setProblem(`The switch was not changed. ${saved.reason}`)
  }

  // While reminders go out without asking, which rules are on is the owner's to decide too.
  const rulesLocked = state.automatic && !owner
  return (
    <Section title="Reminders">
      <div>
        <SettingRow
          label="Send reminders automatically"
          caption={
            <>
              {state.automatic ? AUTOMATIC_ON_LINE : AUTOMATIC_OFF_LINE}
              {!owner && <span className="block">{OWNER_ONLY}</span>}
              {owner && !state.anyOn && <span className="block">Turn on a rule below first.</span>}
              {problem && (
                <span role="alert" className="block text-bad">
                  {problem}
                </span>
              )}
            </>
          }
        >
          <Toggle label="Send reminders automatically" checked={state.automatic} disabled={!owner || busy || (!state.automatic && !state.anyOn)} onChange={(to) => void flip(to)} />
        </SettingRow>
        {rules.map((rule) => {
          const on = state.isOn(rule)
          return (
            <SettingRow key={rule.id} label={<span title={rule.description}>{rule.label}</span>} compact>
              {rule.id !== 'student_late' && rule.id !== 'parent_late' && (
                <label className={cx('text-caption flex items-center gap-2 text-muted', !on && 'opacity-45')}>
                  <input type="number" min={1} max={14} className={cx(inputBase, 'nums w-16 text-center')} value={rule.days} onChange={(e) => updateRule(rule.id, { days: Math.max(1, Number(e.target.value) || 1) })} aria-label={`Days for: ${rule.label}`} />
                  {rule.id === 'parent_escalation' ? 'days late' : 'days before'}
                </label>
              )}
              <Toggle label={rule.label} checked={on} disabled={rulesLocked} onChange={(next) => updateRule(rule.id, { mode: state.stored(next) })} />
            </SettingRow>
          )
        })}
        <SettingRow label={<label htmlFor="settings-weekly-day">Weekly text day</label>}>
          <select id="settings-weekly-day" className={inputBase} value={firm.weeklyTextDay} onChange={(e) => updateFirm({ weeklyTextDay: Number(e.target.value) })}>
            {WEEKDAYS.map((name, day) => (
              <option key={name} value={day}>
                {name}
              </option>
            ))}
          </select>
        </SettingRow>
      </div>
      <SkippedReminders />
    </Section>
  )
}
