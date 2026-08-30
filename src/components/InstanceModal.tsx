import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { BackendApiKind, BackendInstance, BackendKind } from '../types'
import { Button, IconButton, Input, Select } from './Ui'

const empty: Omit<BackendInstance, 'id'> = {
  label: '',
  kind: 'clash',
  api: 'clashapi',
  protocol: 'http',
  host: '',
  port: '',
  basePath: '',
  token: '',
  description: '',
}

export function InstanceModal({
  initial,
  onClose,
  onSave,
}: {
  initial?: BackendInstance | null
  onClose: () => void
  onSave: (value: Omit<BackendInstance, 'id'> & { id?: string }) => void
}) {
  const [form, setForm] = useState(empty)
  const [validationError, setValidationError] = useState('')

  useEffect(() => {
    if (initial) {
      setForm({
        label: initial.label,
        kind: initial.kind,
        api: initial.api ?? 'clashapi',
        protocol: initial.protocol,
        host: initial.host,
        port: initial.port,
        basePath: initial.basePath,
        token: initial.token,
        description: initial.description ?? '',
      })
    } else {
      setForm(empty)
    }
  }, [initial])

  const save = () => {
    if (!form.host.trim()) {
      setValidationError('Host is required.')
      return
    }
    if (form.port.trim() && !/^\d{1,5}$/.test(form.port.trim())) {
      setValidationError('Port must be a number between 1 and 65535.')
      return
    }
    if (form.port.trim() && (Number(form.port) < 1 || Number(form.port) > 65535)) {
      setValidationError('Port must be a number between 1 and 65535.')
      return
    }
    setValidationError('')
    onSave({
      ...(initial?.id ? { id: initial.id } : {}),
      ...form,
      host: form.host.trim(),
      port: form.port.trim(),
      basePath: form.basePath.trim(),
      token: form.token.trim(),
    })
  }

  const title = useMemo(() => (initial ? 'Edit instance' : 'New instance'), [initial])

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Portal>
        <div className="modal-layer">
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content className="modal">
            <header className="panel__head">
              <Dialog.Title asChild><h2>{title}</h2></Dialog.Title>
              <Dialog.Close asChild><IconButton label="Close instance editor" icon={<X size={16} />} onClick={onClose} /></Dialog.Close>
            </header>
        <div className="modal__body">
          <Input label="Label" value={form.label} onChange={(value) => setForm((current) => ({ ...current, label: value }))} />
          <Select
            label="Backend"
            value={form.kind}
            onChange={(value) => setForm((current) => ({
              ...current,
              kind: value as BackendKind,
              api: value === 'singbox' ? current.api : 'clashapi',
            }))}
            options={[
              { value: 'clash', label: 'Clash' },
              { value: 'mihomo', label: 'Mihomo' },
              { value: 'singbox', label: 'sing-box' },
            ]}
          />
          {form.kind === 'singbox' ? (
            <Select
              label="API"
              value={form.api ?? 'clashapi'}
              onChange={(value) => setForm((current) => ({ ...current, api: value as BackendApiKind }))}
              options={[
                { value: 'clashapi', label: 'Clash API compatibility' },
                { value: 'singbox', label: 'sing-box API' },
              ]}
            />
          ) : null}
          <Select
            label="Protocol"
            value={form.protocol}
            onChange={(value) => setForm((current) => ({ ...current, protocol: value as 'http' | 'https' }))}
            options={[
              { value: 'http', label: 'http' },
              { value: 'https', label: 'https' },
            ]}
          />
          <Input label="Host" value={form.host} onChange={(value) => setForm((current) => ({ ...current, host: value }))} />
          <Input label="Port" value={form.port} onChange={(value) => setForm((current) => ({ ...current, port: value }))} />
          <Input label="Base path" value={form.basePath} onChange={(value) => setForm((current) => ({ ...current, basePath: value }))} placeholder="/ui" />
          <Input label="Token" value={form.token} onChange={(value) => setForm((current) => ({ ...current, token: value }))} />
          <Input label="Note" value={form.description ?? ''} onChange={(value) => setForm((current) => ({ ...current, description: value }))} />
          {validationError ? <p className="form-error" role="alert">{validationError}</p> : null}
        </div>
        <footer className="modal__foot">
          <Dialog.Close asChild><Button tone="neutral" onClick={onClose}>Cancel</Button></Dialog.Close>
          <Button
            tone="primary"
            onClick={save}
          >
            Save
          </Button>
        </footer>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
