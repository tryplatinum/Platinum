// The box Cmd+K and the toolbar's Link open: one address for the selected
// words. The editor refuses anything that is not https, http or mailto.

import { useState } from 'react'
import { Button, Field, Modal, ModalFooter, inputClass } from '../../../components/ui'

export function LinkDialog({ current, onSet, onClose }: { current?: string; onSet: (href: string | undefined) => boolean; onClose: () => void }) {
  const [href, setHref] = useState(current ?? '')
  const [bad, setBad] = useState(false)
  return (
    <Modal title="Link" onClose={onClose}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const value = href.trim()
          if (onSet(/^(https?:|mailto:)/i.test(value) ? value : `https://${value}`)) onClose()
          else setBad(true)
        }}
      >
        <Field label="Address" hint={bad ? 'That address cannot be linked.' : undefined}>
          <input className={inputClass} placeholder="https://" value={href} onChange={(e) => (setHref(e.target.value), setBad(false))} data-autofocus />
        </Field>
        <ModalFooter>
          {current && (
            <Button variant="text" className="mr-auto" onClick={() => (onSet(undefined), onClose())}>
              Remove link
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!href.trim()}>
            Link
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
