import { useEffect, useRef, useState } from 'react'
import {
  createEntity,
  createEntityRelationship,
  deleteEntity,
  deleteEntityRelationship,
  getEntity,
  isMemoryConflictError,
  isWritesDisabledError,
  linkEntityToMemory,
  type PluginWarning,
  unlinkEntityFromMemory,
  updateEntity,
  updateEntityRelationship,
} from '../api/client'
import {
  ENTITY_TYPE_OPTIONS,
  type EntityLinkedMemory,
  type EntityRecord,
  type EntityRelationshipRecord,
} from '../api/types'
import { useIdTitles } from '../hooks/useIdTitles'
import { invalidIdTokens, listFieldChanged, parseIds, splitList } from './MemoryFields'
import { useUnsavedWarning } from './ProjectWrite'
import {
  ProvenanceFields,
  type ProvenanceValues,
  provenanceConfidenceProblem,
  provenanceValuesFromRecord,
  putProvenance,
} from './ProvenanceFields'
import { canonicalJson } from './SkillWrite'
import { PluginWarnings, WriteError, writeFailureHint } from './WriteFeedback'

interface EntityValues extends ProvenanceValues {
  name: string
  entityType: string
  customType: string
  notes: string
  tags: string
  aka: string
  projectIds: string
}

function valuesFromRecord(record: EntityRecord): EntityValues {
  return {
    name: record.name,
    entityType: record.entity_type,
    customType: record.custom_type ?? '',
    notes: record.notes ?? '',
    tags: (record.tags ?? []).join(', '),
    aka: (record.aka ?? []).join(', '),
    projectIds: (record.project_ids ?? []).join(', '),
    ...provenanceValuesFromRecord(record),
  }
}

function emptyValues(): EntityValues {
  return {
    name: '',
    entityType: 'Organization',
    customType: '',
    notes: '',
    tags: '',
    aka: '',
    projectIds: '',
    ...provenanceValuesFromRecord({}),
  }
}

function projectIdsProblem(values: EntityValues): string | null {
  const invalid = invalidIdTokens(values.projectIds)
  return invalid.length > 0
    ? `Project ids ${invalid.map((t) => JSON.stringify(t)).join(', ')} are not whole numbers.`
    : null
}

function customTypeProblem(values: EntityValues): string | null {
  return values.entityType === 'Other' && values.customType.trim() === ''
    ? 'Custom type is required when the entity type is Other.'
    : null
}

function commaEntryProblem(
  values: EntityValues,
  base: EntityRecord,
  touched: ReadonlySet<string>,
): string | null {
  const fields: { key: 'tags' | 'aka'; label: string; baseline: string[] }[] = [
    { key: 'tags', label: 'Tags', baseline: base.tags ?? [] },
    { key: 'aka', label: 'Also known as', baseline: base.aka ?? [] },
  ]
  for (const { key, label, baseline } of fields) {
    const entry = baseline.find((item) => item.includes(','))
    if (entry === undefined || !touched.has(key)) continue
    if (listFieldChanged(values[key], baseline, true)) {
      return `Nothing was saved: ${label} contains ${JSON.stringify(entry)}, which includes a comma. Editing that field would split the entry into fragments, so leave it unchanged to save other edits, or remove the entry entirely first.`
    }
  }
  return null
}

function buildCreateBody(values: EntityValues): Parameters<typeof createEntity>[0] {
  const body: Parameters<typeof createEntity>[0] = {
    name: values.name.trim(),
    entity_type: values.entityType,
    tags: splitList(values.tags),
    aka: splitList(values.aka),
  }
  if (values.entityType === 'Other') body.custom_type = values.customType.trim()
  if (values.notes.trim() !== '') body.notes = values.notes.trim()
  const projectIds = parseIds(values.projectIds)
  if (projectIds.length > 0) body.project_ids = projectIds
  putProvenance(body as unknown as Record<string, unknown>, values, {})
  return body
}

function changedBody(
  values: EntityValues,
  base: EntityRecord,
  touched: ReadonlySet<string>,
): Record<string, unknown> {
  const input: Record<string, unknown> = {}
  if (values.name.trim() !== base.name.trim()) input.name = values.name.trim()
  if (values.entityType !== base.entity_type) input.entity_type = values.entityType
  if (
    values.entityType === 'Other' &&
    values.customType.trim() !== (base.custom_type ?? '').trim()
  ) {
    input.custom_type = values.customType.trim()
  }
  if (values.notes.trim() !== (base.notes ?? '').trim()) input.notes = values.notes.trim()
  if (listFieldChanged(values.tags, base.tags ?? [], touched.has('tags'))) {
    input.tags = splitList(values.tags)
  }
  if (listFieldChanged(values.aka, base.aka ?? [], touched.has('aka'))) {
    input.aka = splitList(values.aka)
  }
  const projectIds = parseIds(values.projectIds)
  const baseProjectIds = base.project_ids ?? []
  if (
    projectIds.length !== baseProjectIds.length ||
    projectIds.some((id, index) => id !== baseProjectIds[index])
  ) {
    input.project_ids = projectIds
  }
  putProvenance(input, values, base)
  return input
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

function EntityFields({
  values,
  onChange,
  disabled,
}: {
  values: EntityValues
  onChange: (patch: Partial<EntityValues>) => void
  disabled: boolean
}) {
  return (
    <div className="space-y-2">
      <label className={labelClass}>
        Name
        <input
          className="field mt-1 w-full"
          value={values.name}
          onChange={(event) => onChange({ name: event.target.value })}
          disabled={disabled}
          required
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Entity type
          <select
            className="field mt-1 w-full"
            value={values.entityType}
            onChange={(event) => onChange({ entityType: event.target.value })}
            disabled={disabled}
            required
          >
            {ENTITY_TYPE_OPTIONS.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Custom type
          <input
            className="field mt-1 w-full"
            value={values.customType}
            onChange={(event) => onChange({ customType: event.target.value })}
            disabled={disabled}
            placeholder="Required when type is Other"
          />
        </label>
      </div>
      <label className={labelClass}>
        Notes
        <textarea
          className="field mt-1 min-h-16 w-full"
          value={values.notes}
          onChange={(event) => onChange({ notes: event.target.value })}
          disabled={disabled}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Tags
          <input
            className="field mt-1 w-full"
            value={values.tags}
            onChange={(event) => onChange({ tags: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Also known as
          <input
            className="field mt-1 w-full"
            value={values.aka}
            onChange={(event) => onChange({ aka: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Project ids
          <input
            className="field mt-1 w-full"
            value={values.projectIds}
            onChange={(event) => onChange({ projectIds: event.target.value })}
            disabled={disabled}
            placeholder="7, 12"
          />
        </label>
      </div>
      <ProvenanceFields values={values} onChange={onChange} disabled={disabled} />
    </div>
  )
}

type EntitySaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; warnings: PluginWarning[] }
  | { status: 'error'; message: string; hint: string }
  | { status: 'conflict' }

export function EntityEditor({
  entity,
  onSaved,
  onWriteRefused,
}: {
  entity: EntityRecord
  onSaved: () => void
  onWriteRefused: () => void
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState<EntityRecord>(entity)
  const [values, setValues] = useState<EntityValues>(() => valuesFromRecord(entity))
  const [state, setState] = useState<EntitySaveState>({ status: 'idle' })
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set())
  const valuesRef = useRef(values)
  valuesRef.current = values
  const baseRef = useRef(base)
  baseRef.current = base
  const touchedRef = useRef(touched)
  touchedRef.current = touched

  useEffect(() => {
    const body = changedBody(valuesRef.current, baseRef.current, touchedRef.current)
    if (Object.keys(body).length === 0) {
      setBase(entity)
      setValues(valuesFromRecord(entity))
      setTouched(new Set())
    }
  }, [entity])

  const saving = state.status === 'saving'
  const dirty = Object.keys(changedBody(values, base, touched)).length > 0
  useUnsavedWarning(dirty)

  function patch(next: Partial<EntityValues>): void {
    setValues((current) => ({ ...current, ...next }))
    setTouched((current) => new Set([...current, ...Object.keys(next)]))
  }

  async function reloadLatest(): Promise<void> {
    setState({ status: 'saving' })
    try {
      const fresh = await getEntity(entity.id)
      setBase(fresh)
      setValues(valuesFromRecord(fresh))
      setTouched(new Set())
      setState({ status: 'idle' })
    } catch (error) {
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The reload failed.',
        hint: 'Your edits are still in the form.',
      })
    }
  }

  async function save(): Promise<void> {
    const commaProblem = commaEntryProblem(values, base, touched)
    if (commaProblem !== null) {
      setState({
        status: 'error',
        message: commaProblem,
        hint: 'Your edits are still in the form.',
      })
      return
    }
    const confidenceIssue = provenanceConfidenceProblem(values.confidence, base.confidence)
    if (confidenceIssue !== null) {
      setState({
        status: 'error',
        message: confidenceIssue,
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    const customProblem = customTypeProblem(values)
    if (customProblem !== null && values.entityType !== base.entity_type) {
      setState({
        status: 'error',
        message: customProblem,
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    const projectProblem = projectIdsProblem(values)
    if (projectProblem !== null) {
      setState({
        status: 'error',
        message: projectProblem,
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    setState({ status: 'saving' })
    try {
      const fresh = await getEntity(entity.id)
      if (fresh.updated_at !== base.updated_at) {
        setState({ status: 'conflict' })
        return
      }
      const updated = await updateEntity(
        entity.id,
        changedBody(values, base, touched) as Parameters<typeof updateEntity>[1],
      )
      setBase(updated)
      setValues(valuesFromRecord(updated))
      setTouched(new Set())
      setState({ status: 'saved', warnings: updated.plugin_warnings ?? [] })
      onSaved()
    } catch (error) {
      if (isMemoryConflictError(error)) {
        setState({ status: 'conflict' })
        return
      }
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The save failed.',
        hint: writeFailureHint(
          error,
          'Nothing was changed. Your edits are still in the form.',
          'We could not confirm whether this was saved; it may have been saved before ' +
            'the response was lost. Your edits are still in the form, so check the ' +
            'entity before saving again.',
        ),
      })
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit entity
      </button>
    )
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="Edit entity"
      onSubmit={(event) => {
        event.preventDefault()
        if (!saving) void save()
      }}
    >
      <EntityFields values={values} onChange={patch} disabled={saving} />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={saving}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
        <button
          type="button"
          className="btn-compact"
          disabled={saving}
          onClick={() => setOpen(false)}
        >
          Close
        </button>
        {state.status === 'saved' && (
          <span className="text-[11px] text-teal-ink" role="status">
            Saved.
          </span>
        )}
      </div>
      {state.status === 'conflict' && (
        <div className="mt-3 rounded border border-warn-ink/25 bg-warn-soft p-3" role="alert">
          <p className="text-[12px] text-warn-ink">
            Someone else changed this entity since you opened it. Your text is still here, reload to
            see the current version.
          </p>
          <button type="button" className="btn-compact mt-2" onClick={() => void reloadLatest()}>
            Discard my edits and reload latest
          </button>
        </div>
      )}

      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
      {state.status === 'saved' && <PluginWarnings warnings={state.warnings} />}
    </form>
  )
}

type EntityDeleteState =
  | { status: 'idle' }
  | { status: 'confirming' }
  | { status: 'deleting' }
  | { status: 'error'; message: string; hint: string }

export function EntityDelete({
  entity,
  onDeleted,
  onWriteRefused,
}: {
  entity: EntityRecord
  onDeleted: () => void
  onWriteRefused: () => void
}) {
  const [state, setState] = useState<EntityDeleteState>({ status: 'idle' })

  async function remove(): Promise<void> {
    setState({ status: 'deleting' })
    try {
      await deleteEntity(entity.id)
      onDeleted()
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The delete failed.',
        hint: writeFailureHint(
          error,
          'Nothing was deleted.',
          'We could not confirm whether this was deleted; it may have been deleted ' +
            'before the response was lost. Check the list before trying again.',
        ),
      })
    }
  }

  if (state.status === 'idle') {
    return (
      <button
        type="button"
        className="btn-compact border border-danger-soft text-danger-ink"
        onClick={() => setState({ status: 'confirming' })}
      >
        Delete entity
      </button>
    )
  }

  return (
    <div className="rounded border border-danger-soft p-3">
      <p className="text-[12px] text-danger-ink">
        Delete entity “{entity.name}” permanently? This cannot be undone.
      </p>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          className="btn-compact border border-danger-soft text-danger-ink"
          disabled={state.status === 'deleting'}
          onClick={() => void remove()}
        >
          {state.status === 'deleting' ? 'Deleting…' : 'Delete permanently'}
        </button>
        <button
          type="button"
          className="btn-compact"
          disabled={state.status === 'deleting'}
          onClick={() => setState({ status: 'idle' })}
        >
          Keep entity
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </div>
  )
}

type EntityCreateState =
  | { status: 'idle' }
  | { status: 'creating' }
  | { status: 'error'; message: string; hint: string }

export function EntityCreateForm({
  onCreated,
  onWriteRefused,
}: {
  onCreated: (result: { id: number }) => void
  onWriteRefused: () => void
}) {
  const [values, setValues] = useState<EntityValues>(() => emptyValues())
  const [state, setState] = useState<EntityCreateState>({ status: 'idle' })
  const creating = state.status === 'creating'
  const dirty =
    values.name !== '' ||
    values.customType !== '' ||
    values.notes !== '' ||
    values.tags !== '' ||
    values.aka !== '' ||
    values.projectIds !== '' ||
    values.entityType !== 'Organization'
  useUnsavedWarning(dirty)

  function patch(next: Partial<EntityValues>): void {
    setValues((current) => ({ ...current, ...next }))
  }

  async function create(): Promise<void> {
    const customProblem = customTypeProblem(values)
    if (customProblem !== null) {
      setState({
        status: 'error',
        message: customProblem,
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    const confidenceIssue = provenanceConfidenceProblem(values.confidence, null)
    if (confidenceIssue !== null) {
      setState({
        status: 'error',
        message: confidenceIssue,
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    const projectProblem = projectIdsProblem(values)
    if (projectProblem !== null) {
      setState({
        status: 'error',
        message: projectProblem,
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    setState({ status: 'creating' })
    try {
      const result = await createEntity(buildCreateBody(values))
      onCreated(result)
    } catch (error) {
      if (isWritesDisabledError(error)) onWriteRefused()
      setState({
        status: 'error',
        message: error instanceof Error ? error.message : 'The create failed.',
        hint: writeFailureHint(
          error,
          'Nothing was created. Your entries are still in the form.',
          'We could not confirm whether this was created; it may have been created ' +
            'before the response was lost. Your entries are still in the form, so ' +
            'check the list before creating it again.',
        ),
      })
    }
  }

  return (
    <form
      className="rounded border border-line p-3"
      aria-label="New entity"
      onSubmit={(event) => {
        event.preventDefault()
        if (!creating) void create()
      }}
    >
      <EntityFields values={values} onChange={patch} disabled={creating} />
      <div className="mt-3 flex items-center gap-2">
        <button type="submit" className="btn-secondary" disabled={creating}>
          {creating ? 'Creating…' : 'Create entity'}
        </button>
      </div>
      {state.status === 'error' && <WriteError message={state.message} hint={state.hint} />}
    </form>
  )
}

export function EntityMemoryLinks({
  entity,
  memories,
  onChanged,
  onWriteRefused,
}: {
  entity: EntityRecord
  memories: readonly EntityLinkedMemory[]
  onChanged: () => void
  onWriteRefused: () => void
}) {
  const [input, setInput] = useState('')
  const [removingId, setRemovingId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; hint: string } | null>(null)
  const parsedId = /^\d+$/.test(input.trim()) ? Number(input.trim()) : null
  const previewTitles = useIdTitles('memory', parsedId !== null && parsedId > 0 ? [parsedId] : [])

  async function link(): Promise<void> {
    if (parsedId === null || parsedId <= 0 || invalidIdTokens(input).length > 0) {
      setError({
        message: 'Memory id must be a whole number.',
        hint: 'Nothing was linked. Your entry is still in the form.',
      })
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await linkEntityToMemory(entity.id, parsedId)
      if (!result.success) {
        setError({
          message: 'The server did not link this memory.',
          hint: 'Nothing was linked. Your entry is still in the form.',
        })
        return
      }
      setInput('')
      onChanged()
    } catch (caught) {
      if (isWritesDisabledError(caught)) onWriteRefused()
      setError({
        message: caught instanceof Error ? caught.message : 'The link failed.',
        hint: writeFailureHint(
          caught,
          'Nothing was linked. Your entry is still in the form.',
          'We could not confirm whether this was linked; it may have been linked ' +
            'before the response was lost. Check the linked memories before trying again.',
        ),
      })
    } finally {
      setBusy(false)
    }
  }

  async function unlink(memoryId: number): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await unlinkEntityFromMemory(entity.id, memoryId)
      setRemovingId(null)
      onChanged()
    } catch (caught) {
      if (isWritesDisabledError(caught)) onWriteRefused()
      setError({
        message: caught instanceof Error ? caught.message : 'The unlink failed.',
        hint: writeFailureHint(
          caught,
          'The link is still there. Try again.',
          'We could not confirm whether the link was removed; it may have been ' +
            'removed before the response was lost. Check the linked memories before trying again.',
        ),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="px-3 py-2">
      {memories.length > 0 && (
        <ul className="divide-y divide-line">
          {memories.map((memory) => (
            <li key={memory.id} className="flex items-center gap-2 py-1.5 text-[12px]">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{memory.title}</span>
                <span className="ml-2 text-[10px] text-muted">#{memory.id}</span>
              </span>
              {removingId === memory.id ? (
                <>
                  <button
                    type="button"
                    className="btn-compact border border-danger-soft text-danger-ink"
                    disabled={busy}
                    onClick={() => void unlink(memory.id)}
                  >
                    Confirm remove
                  </button>
                  <button
                    type="button"
                    className="btn-compact"
                    disabled={busy}
                    onClick={() => setRemovingId(null)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn-compact"
                  disabled={busy}
                  aria-label={`Remove linked memory ${memory.title}`}
                  onClick={() => setRemovingId(memory.id)}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <label className="block min-w-40 flex-1 text-[11px] font-medium text-ink-soft">
          Memory id
          <input
            className="field mt-1 w-full"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            disabled={busy}
            placeholder="55"
          />
        </label>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void link()}>
          {busy ? 'Linking…' : 'Link memory'}
        </button>
      </div>
      {parsedId !== null && parsedId > 0 && (
        <p className="mt-1 text-[11px] text-muted" role="status">
          {previewTitles.get(parsedId) ?? `Memory #${parsedId}`}
          {previewTitles.has(parsedId) ? ` #${parsedId}` : ''}
        </p>
      )}
      {error !== null && <WriteError message={error.message} hint={error.hint} />}
    </div>
  )
}

function parseMetadataText(text: string): Record<string, unknown> | null | undefined {
  if (text.trim() === '') return undefined
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function parseOptionalRange(text: string, field: string): number | string {
  if (text.trim() === '') return Number.NaN
  const value = Number(text)
  if (!Number.isFinite(value) || value < 0 || value > 1) return field
  return value
}

export function RelationshipControls({
  relationship,
  onChanged,
  onWriteRefused,
  onSaved,
}: {
  relationship: EntityRelationshipRecord
  onChanged: () => void
  onSaved?: (warnings: PluginWarning[]) => void
  onWriteRefused: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [type, setType] = useState(relationship.relationship_type)
  const [strength, setStrength] = useState(
    relationship.strength === null || relationship.strength === undefined
      ? ''
      : String(relationship.strength),
  )
  const [confidence, setConfidence] = useState(
    relationship.confidence === null || relationship.confidence === undefined
      ? ''
      : String(relationship.confidence),
  )
  const [metadata, setMetadata] = useState(
    relationship.metadata ? JSON.stringify(relationship.metadata, null, 2) : '',
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; hint: string } | null>(null)

  async function save(): Promise<void> {
    if (type.trim() === '') {
      setError({
        message: 'Relationship type is required.',
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    const parsedStrength = parseOptionalRange(strength, 'Strength')
    if (typeof parsedStrength === 'string') {
      setError({
        message: 'Strength must be a number from 0 to 1.',
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    const parsedConfidence = parseOptionalRange(confidence, 'Confidence')
    if (typeof parsedConfidence === 'string') {
      setError({
        message: 'Confidence must be a number from 0 to 1.',
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    const parsedMetadata = parseMetadataText(metadata)
    if (parsedMetadata === null) {
      setError({
        message: 'Metadata must be a JSON object (for example {"role":"lead"}).',
        hint: 'Nothing was saved. Your edits are still in the form.',
      })
      return
    }
    const body: Record<string, unknown> = {}
    if (type.trim() !== relationship.relationship_type.trim()) {
      body.relationship_type = type.trim()
    }
    if (!Number.isNaN(parsedStrength) && parsedStrength !== (relationship.strength ?? null)) {
      body.strength = parsedStrength
    }
    if (!Number.isNaN(parsedConfidence) && parsedConfidence !== (relationship.confidence ?? null)) {
      body.confidence = parsedConfidence
    }
    if (
      parsedMetadata !== undefined &&
      canonicalJson(parsedMetadata) !== canonicalJson(relationship.metadata ?? null)
    ) {
      body.metadata = parsedMetadata
    }
    setBusy(true)
    setError(null)
    try {
      const result = await updateEntityRelationship(
        relationship.id,
        body as Parameters<typeof updateEntityRelationship>[1],
      )
      onSaved?.(result.plugin_warnings ?? [])
      setEditing(false)
      onChanged()
    } catch (caught) {
      if (isWritesDisabledError(caught)) onWriteRefused()
      setError({
        message: caught instanceof Error ? caught.message : 'The relationship was not saved.',
        hint: writeFailureHint(
          caught,
          'Nothing was saved. Your edits are still in the form.',
          'We could not confirm whether this was saved; it may have been saved before ' +
            'the response was lost. Your edits are still in the form, so check the ' +
            'relationships before saving again.',
        ),
      })
    } finally {
      setBusy(false)
    }
  }

  async function remove(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const result = await deleteEntityRelationship(relationship.id)
      onSaved?.(result.plugin_warnings ?? [])
      onChanged()
    } catch (caught) {
      if (isWritesDisabledError(caught)) onWriteRefused()
      setError({
        message: caught instanceof Error ? caught.message : 'The relationship was not deleted.',
        hint: writeFailureHint(
          caught,
          'Nothing was deleted.',
          'We could not confirm whether this was deleted; it may have been deleted ' +
            'before the response was lost. Check the relationships before trying again.',
        ),
      })
    } finally {
      setBusy(false)
    }
  }

  if (!editing) {
    return (
      <span className="mt-1 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-compact"
          disabled={busy}
          onClick={() => setEditing(true)}
        >
          Edit relationship
        </button>
        {confirmingDelete ? (
          <>
            <button
              type="button"
              className="btn-compact border border-danger-soft text-danger-ink"
              disabled={busy}
              onClick={() => void remove()}
            >
              Confirm delete
            </button>
            <button
              type="button"
              className="btn-compact"
              disabled={busy}
              onClick={() => setConfirmingDelete(false)}
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn-compact border border-danger-soft text-danger-ink"
            disabled={busy}
            onClick={() => setConfirmingDelete(true)}
          >
            Delete relationship
          </button>
        )}
        {error !== null && <WriteError message={error.message} hint={error.hint} />}
      </span>
    )
  }

  return (
    <span className="mt-2 block rounded border border-line p-3">
      <label className={labelClass}>
        Relationship type
        <input
          className="field mt-1 w-full"
          value={type}
          onChange={(event) => setType(event.target.value)}
          disabled={busy}
          required
        />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={`min-w-28 flex-1 ${labelClass}`}>
          Strength
          <input
            className="field mt-1 w-full"
            value={strength}
            onChange={(event) => setStrength(event.target.value)}
            disabled={busy}
            placeholder="0 to 1"
          />
        </label>
        <label className={`min-w-28 flex-1 ${labelClass}`}>
          Confidence
          <input
            className="field mt-1 w-full"
            value={confidence}
            onChange={(event) => setConfidence(event.target.value)}
            disabled={busy}
            placeholder="0 to 1"
          />
        </label>
      </div>
      <label className={`mt-2 ${labelClass}`}>
        Metadata
        <textarea
          className="field mt-1 min-h-16 w-full font-mono"
          value={metadata}
          onChange={(event) => setMetadata(event.target.value)}
          disabled={busy}
          placeholder='{"role":"lead"}'
        />
      </label>
      <span className="mt-2 flex items-center gap-2">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save relationship'}
        </button>
        <button
          type="button"
          className="btn-compact"
          disabled={busy}
          onClick={() => setEditing(false)}
        >
          Cancel
        </button>
      </span>
      {error !== null && <WriteError message={error.message} hint={error.hint} />}
    </span>
  )
}

export function EntityRelationshipCreateForm({
  entity,
  onChanged,
  onSaved,
  onWriteRefused,
}: {
  entity: EntityRecord
  onChanged: () => void
  onSaved?: (warnings: PluginWarning[]) => void
  onWriteRefused: () => void
}) {
  const [targetId, setTargetId] = useState('')
  const [type, setType] = useState('')
  const [strength, setStrength] = useState('')
  const [confidence, setConfidence] = useState('')
  const [metadata, setMetadata] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ message: string; hint: string } | null>(null)
  const [targetName, setTargetName] = useState<string | null>(null)
  const parsedTarget = /^\d+$/.test(targetId.trim()) ? Number(targetId.trim()) : null

  useEffect(() => {
    if (parsedTarget === null || parsedTarget <= 0) {
      setTargetName(null)
      return
    }
    const controller = new AbortController()
    let active = true
    getEntity(parsedTarget, controller.signal)
      .then((record) => {
        if (active) setTargetName(record.name)
      })
      .catch(() => {
        if (active) setTargetName(null)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [parsedTarget])

  async function create(): Promise<void> {
    if (parsedTarget === null || parsedTarget <= 0 || invalidIdTokens(targetId).length > 0) {
      setError({
        message: 'Target entity id must be a whole number.',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    if (parsedTarget === entity.id) {
      setError({
        message: 'A relationship cannot point at the entity itself.',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    if (type.trim() === '') {
      setError({
        message: 'Relationship type is required.',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    const parsedStrength = parseOptionalRange(strength, 'Strength')
    if (typeof parsedStrength === 'string') {
      setError({
        message: 'Strength must be a number from 0 to 1.',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    const parsedConfidence = parseOptionalRange(confidence, 'Confidence')
    if (typeof parsedConfidence === 'string') {
      setError({
        message: 'Confidence must be a number from 0 to 1.',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    const parsedMetadata = parseMetadataText(metadata)
    if (parsedMetadata === null) {
      setError({
        message: 'Metadata must be a JSON object (for example {"role":"lead"}).',
        hint: 'Nothing was created. Your entries are still in the form.',
      })
      return
    }
    setBusy(true)
    setError(null)
    try {
      const body: Parameters<typeof createEntityRelationship>[1] = {
        target_entity_id: parsedTarget,
        relationship_type: type.trim(),
      }
      if (!Number.isNaN(parsedStrength)) body.strength = parsedStrength
      if (!Number.isNaN(parsedConfidence)) body.confidence = parsedConfidence
      if (parsedMetadata !== undefined) body.metadata = parsedMetadata
      const result = await createEntityRelationship(entity.id, body)
      onSaved?.(result.plugin_warnings ?? [])
      setTargetId('')
      setType('')
      setStrength('')
      setConfidence('')
      setMetadata('')
      onChanged()
    } catch (caught) {
      if (isWritesDisabledError(caught)) onWriteRefused()
      setError({
        message: caught instanceof Error ? caught.message : 'The relationship was not created.',
        hint: writeFailureHint(
          caught,
          'Nothing was created. Your entries are still in the form.',
          'We could not confirm whether this was created; it may have been created ' +
            'before the response was lost. Check the relationships before trying again.',
        ),
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="mt-3 rounded border border-line p-3"
      aria-label="New relationship"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) void create()
      }}
    >
      <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-muted">
        Add a relationship
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Target entity id
          <input
            className="field mt-1 w-full"
            value={targetId}
            onChange={(event) => setTargetId(event.target.value)}
            disabled={busy}
            placeholder="12"
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Relationship type
          <input
            className="field mt-1 w-full"
            value={type}
            onChange={(event) => setType(event.target.value)}
            disabled={busy}
            required
            placeholder="works_at"
          />
        </label>
      </div>
      {targetName !== null && parsedTarget !== null && (
        <p className="mt-1 text-[11px] text-muted" role="status">
          {targetName} #{parsedTarget}
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <label className={`min-w-28 flex-1 ${labelClass}`}>
          Strength
          <input
            className="field mt-1 w-full"
            value={strength}
            onChange={(event) => setStrength(event.target.value)}
            disabled={busy}
            placeholder="0 to 1"
          />
        </label>
        <label className={`min-w-28 flex-1 ${labelClass}`}>
          Confidence
          <input
            className="field mt-1 w-full"
            value={confidence}
            onChange={(event) => setConfidence(event.target.value)}
            disabled={busy}
            placeholder="0 to 1"
          />
        </label>
      </div>
      <label className={`mt-2 ${labelClass}`}>
        Metadata
        <textarea
          className="field mt-1 min-h-16 w-full font-mono"
          value={metadata}
          onChange={(event) => setMetadata(event.target.value)}
          disabled={busy}
          placeholder='{"role":"lead"}'
        />
      </label>
      <div className="mt-2">
        <button type="submit" className="btn-secondary" disabled={busy}>
          {busy ? 'Adding…' : 'Add relationship'}
        </button>
      </div>
      {error !== null && <WriteError message={error.message} hint={error.hint} />}
    </form>
  )
}
