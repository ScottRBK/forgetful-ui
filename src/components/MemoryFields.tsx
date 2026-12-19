import type { MemoryCreateInput, MemoryWriteInput } from '../api/client'
import type { MemoryRecord } from '../api/types'
import { ProvenanceFields } from './ProvenanceFields'

/**
 * The one field list for writing a memory. Create and edit render the same
 * fields from this module and build their requests with the helpers below, so
 * the server's field list (see MemoryRecord in src/api/types.ts) cannot drift
 * between the two forms: a field added here appears in both, and a create
 * cannot silently drop provenance that the editor would have shown.
 */
export interface MemoryFieldValues {
  title: string
  content: string
  context: string
  importance: string
  keywords: string
  tags: string
  projectIds: string
  codeArtifactIds: string
  documentIds: string
  fileIds: string
  skillIds: string
  sourceRepo: string
  sourceFiles: string
  sourceUrl: string
  confidence: string
  encodingAgent: string
  encodingVersion: string
  agentId: string
  agentVersion: string
  agentModel: string
}

export function emptyMemoryFieldValues(importance = '7'): MemoryFieldValues {
  return {
    title: '',
    content: '',
    context: '',
    importance,
    keywords: '',
    tags: '',
    projectIds: '',
    codeArtifactIds: '',
    documentIds: '',
    fileIds: '',
    skillIds: '',
    sourceRepo: '',
    sourceFiles: '',
    sourceUrl: '',
    confidence: '',
    encodingAgent: '',
    encodingVersion: '',
    agentId: '',
    agentVersion: '',
    agentModel: '',
  }
}

export function memoryFieldValuesFromRecord(memory: MemoryRecord): MemoryFieldValues {
  return {
    title: memory.title,
    content: memory.content,
    context: memory.context ?? '',
    importance: String(memory.importance),
    keywords: (memory.keywords ?? []).join(', '),
    tags: (memory.tags ?? []).join(', '),
    projectIds: (memory.project_ids ?? []).join(', '),
    codeArtifactIds: (memory.code_artifact_ids ?? []).join(', '),
    documentIds: (memory.document_ids ?? []).join(', '),
    fileIds: (memory.file_ids ?? []).join(', '),
    skillIds: (memory.skill_ids ?? []).join(', '),
    sourceRepo: memory.source_repo ?? '',
    sourceFiles: (memory.source_files ?? []).join(', '),
    sourceUrl: memory.source_url ?? '',
    confidence:
      memory.confidence === null || memory.confidence === undefined
        ? ''
        : String(memory.confidence),
    encodingAgent: memory.encoding_agent ?? '',
    encodingVersion: memory.encoding_version ?? '',
    agentId: memory.agent_id ?? '',
    agentVersion: memory.agent_version ?? '',
    agentModel: memory.agent_model ?? '',
  }
}

export function splitList(value: string): string[] {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export function parseIds(value: string): number[] {
  const ids = new Set<number>()
  for (const part of value.split(/[\s,]+/)) {
    if (part.trim() === '') continue
    if (!/^\d+$/.test(part)) continue
    const parsed = Number(part)
    if (parsed > 0 && parsed <= 2147483647) ids.add(parsed)
  }
  return Array.from(ids)
}

/** Tokens in a free-text id list that are not plain decimal int4 ids. */
export function invalidIdTokens(value: string): string[] {
  const invalid: string[] = []
  for (const part of value.split(/[\s,]+/)) {
    const token = part.trim()
    if (token === '') continue
    if (!/^\d+$/.test(token) || Number(token) > 2147483647) invalid.push(token)
  }
  return invalid
}

const ID_FIELD_LABELS: {
  key: 'projectIds' | 'codeArtifactIds' | 'documentIds' | 'fileIds' | 'skillIds'
  label: string
}[] = [
  { key: 'projectIds', label: 'Project ids' },
  { key: 'codeArtifactIds', label: 'Code artifact ids' },
  { key: 'documentIds', label: 'Document ids' },
  { key: 'fileIds', label: 'File ids' },
  { key: 'skillIds', label: 'Skill ids' },
]

/**
 * Association id entries the server could never accept, named so the form
 * can reject them before submit instead of silently dropping them (the
 * previous parseIds behaviour) and writing a different association set
 * than the author typed.
 */
export function invalidIdValues(values: MemoryFieldValues): { label: string; token: string }[] {
  const invalid: { label: string; token: string }[] = []
  for (const { key, label } of ID_FIELD_LABELS) {
    for (const token of invalidIdTokens(values[key])) {
      invalid.push({ label, token })
    }
  }
  return invalid
}

/**
 * List entries containing a comma cannot survive an edit through this
 * comma-separated text field: the joined text is ambiguous, and sending the
 * re-split result would fragment the stored entry. When such an entry is
 * present and the field was genuinely changed, the save must refuse loudly
 * and name the entry rather than fragment it.
 */
export function commaEntryConflicts(
  values: MemoryFieldValues,
  base: MemoryRecord,
  touched: ReadonlySet<string>,
): { label: string; entry: string }[] {
  const fields: { key: 'keywords' | 'tags' | 'sourceFiles'; label: string; baseline: string[] }[] =
    [
      { key: 'keywords', label: 'Keywords', baseline: base.keywords ?? [] },
      { key: 'tags', label: 'Tags', baseline: base.tags ?? [] },
      { key: 'sourceFiles', label: 'Source files', baseline: base.source_files ?? [] },
    ]
  const conflicts: { label: string; entry: string }[] = []
  for (const { key, label, baseline } of fields) {
    const entry = baseline.find((item) => item.includes(','))
    if (entry === undefined || !touched.has(key)) continue
    const semanticallyChanged =
      splitList(values[key]).join('\u0000') !== splitList(baseline.join(', ')).join('\u0000')
    if (semanticallyChanged) conflicts.push({ label, entry })
  }
  return conflicts
}

/**
 * What clearing or mistyping Confidence means. The update contract has no
 * way to clear a stored confidence (absent and null both mean unchanged),
 * so clearing a stored value must be refused by name instead of silently
 * retaining it under a success message.
 */
export function confidenceProblem(
  values: MemoryFieldValues,
  stored: number | null | undefined,
): string | null {
  const trimmed = values.confidence.trim()
  if (trimmed === '') {
    return stored !== null && stored !== undefined
      ? 'Confidence cannot be cleared once set; leave the stored value or enter a new one from 0 to 1.'
      : null
  }
  return parseConfidence(values.confidence) === null
    ? `Confidence ${JSON.stringify(trimmed)} is not a number from 0 to 1.`
    : null
}

function parseConfidence(value: string): number | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : null
}

function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/**
 * Whether a comma-separated list field should be sent on update: only when
 * the author touched it and its parsed entries differ from the baseline's
 * parsed entries. Formatting-only touches and untouched fields never send,
 * so a stored entry containing a comma is never re-split by an unrelated
 * save. With no touched set (legacy callers) falls back to text comparison.
 */
export function listFieldChanged(current: string, baseline: string[], touched?: boolean): boolean {
  const semanticallyChanged =
    splitList(current).join('\u0000') !== splitList(baseline.join(', ')).join('\u0000')
  if (touched === undefined) return current !== baseline.join(', ')
  return touched && semanticallyChanged
}

/**
 * The full create body. The server requires title, content, context, keywords
 * and tags, so those are always sent: the validator accepts an empty context
 * and empty lists, but rejects a missing field. Every optional field (the
 * association lists and all nine provenance fields) is omitted when empty
 * rather than sent as a blank string or an empty list.
 */
export function buildMemoryCreateBody(values: MemoryFieldValues): MemoryCreateInput {
  const body: MemoryCreateInput = {
    title: values.title.trim(),
    content: values.content,
    context: values.context.trim(),
    keywords: splitList(values.keywords),
    tags: splitList(values.tags),
  }
  const importance = Number(values.importance)
  if (Number.isInteger(importance) && importance >= 1 && importance <= 10) {
    body.importance = importance
  }
  const projectIds = parseIds(values.projectIds)
  if (projectIds.length > 0) body.project_ids = projectIds
  const codeArtifactIds = parseIds(values.codeArtifactIds)
  if (codeArtifactIds.length > 0) body.code_artifact_ids = codeArtifactIds
  const documentIds = parseIds(values.documentIds)
  if (documentIds.length > 0) body.document_ids = documentIds
  const fileIds = parseIds(values.fileIds)
  if (fileIds.length > 0) body.file_ids = fileIds
  const skillIds = parseIds(values.skillIds)
  if (skillIds.length > 0) body.skill_ids = skillIds

  const sourceRepo = values.sourceRepo.trim()
  if (sourceRepo !== '') body.source_repo = sourceRepo
  const sourceFiles = splitList(values.sourceFiles)
  if (sourceFiles.length > 0) body.source_files = sourceFiles
  const sourceUrl = values.sourceUrl.trim()
  if (sourceUrl !== '') body.source_url = sourceUrl
  const confidence = parseConfidence(values.confidence)
  if (confidence !== null) body.confidence = confidence
  const encodingAgent = values.encodingAgent.trim()
  if (encodingAgent !== '') body.encoding_agent = encodingAgent
  const encodingVersion = values.encodingVersion.trim()
  if (encodingVersion !== '') body.encoding_version = encodingVersion
  const agentId = values.agentId.trim()
  if (agentId !== '') body.agent_id = agentId
  const agentVersion = values.agentVersion.trim()
  if (agentVersion !== '') body.agent_version = agentVersion
  const agentModel = values.agentModel.trim()
  if (agentModel !== '') body.agent_model = agentModel
  return body
}

/**
 * Only the changed fields, for an update. The server replaces every field it
 * receives and leaves the rest alone, so an edit must not resend values the
 * author never touched (a keyword may legitimately contain a comma, and
 * resplitting it on every save would corrupt it).
 *
 * Empty optional strings are omitted rather than sent: the server requires
 * min_length=1 on the update fields it validates (context included), and for
 * provenance strings an empty value would mean "clear it", which the update
 * contract does not express. Clearing a stored value stays stored, exactly as
 * the editor already treated context. Association and list fields are the
 * exception: an emptied list is a real change and is sent as an empty list.
 */
export function buildMemoryUpdateBody(
  values: MemoryFieldValues,
  base: MemoryRecord,
  changedKeys?: ReadonlySet<string>,
): MemoryWriteInput {
  const input: MemoryWriteInput = {}
  if (values.title.trim() !== base.title.trim()) input.title = values.title.trim()
  if (values.content !== base.content) input.content = values.content
  const nextContext = values.context.trim()
  if (nextContext !== (base.context ?? '').trim() && nextContext !== '') {
    input.context = nextContext
  }
  if (Number(values.importance) !== base.importance) input.importance = Number(values.importance)
  // List fields are sent only when the author actually changed them, and
  // only when the parsed entries differ from the baseline's entries. A
  // comma inside one stored entry makes the joined text ambiguous, so an
  // untouched or merely reformatted field must never be re-split and sent.
  const listChanged = (key: string, current: string, baseline: string[]): boolean =>
    listFieldChanged(current, baseline, changedKeys?.has(key))
  if (listChanged('keywords', values.keywords, base.keywords ?? [])) {
    input.keywords = splitList(values.keywords)
  }
  if (listChanged('tags', values.tags, base.tags ?? [])) {
    input.tags = splitList(values.tags)
  }

  const projectIds = parseIds(values.projectIds)
  if (!sameIds(projectIds, base.project_ids ?? [])) input.project_ids = projectIds
  const codeArtifactIds = parseIds(values.codeArtifactIds)
  if (!sameIds(codeArtifactIds, base.code_artifact_ids ?? [])) {
    input.code_artifact_ids = codeArtifactIds
  }
  const documentIds = parseIds(values.documentIds)
  if (!sameIds(documentIds, base.document_ids ?? [])) input.document_ids = documentIds
  const fileIds = parseIds(values.fileIds)
  if (!sameIds(fileIds, base.file_ids ?? [])) input.file_ids = fileIds
  const skillIds = parseIds(values.skillIds)
  if (!sameIds(skillIds, base.skill_ids ?? [])) input.skill_ids = skillIds

  const sourceFiles = splitList(values.sourceFiles)
  if (listChanged('sourceFiles', values.sourceFiles, base.source_files ?? [])) {
    input.source_files = sourceFiles
  }

  putText(input, 'source_repo', values.sourceRepo, base.source_repo)
  putText(input, 'source_url', values.sourceUrl, base.source_url)
  putText(input, 'encoding_agent', values.encodingAgent, base.encoding_agent)
  putText(input, 'encoding_version', values.encodingVersion, base.encoding_version)
  putText(input, 'agent_id', values.agentId, base.agent_id)
  putText(input, 'agent_version', values.agentVersion, base.agent_version)
  putText(input, 'agent_model', values.agentModel, base.agent_model)

  const confidence = parseConfidence(values.confidence)
  const baseConfidence = base.confidence ?? null
  if (confidence !== baseConfidence && confidence !== null) input.confidence = confidence

  return input
}

type ProvenanceTextKey =
  | 'source_repo'
  | 'source_url'
  | 'encoding_agent'
  | 'encoding_version'
  | 'agent_id'
  | 'agent_version'
  | 'agent_model'

function putText(
  input: MemoryWriteInput,
  key: ProvenanceTextKey,
  value: string,
  baseValue: string | null | undefined,
): void {
  const next = value.trim()
  if (next !== (baseValue ?? '').trim() && next !== '') input[key] = next
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

/** Every writable memory field, shared by create and edit. See the module note above. */
export function MemoryFields({
  values,
  onChange,
  disabled,
}: {
  values: MemoryFieldValues
  onChange: (patch: Partial<MemoryFieldValues>) => void
  disabled: boolean
}) {
  return (
    <div className="space-y-2">
      <label className={labelClass}>
        Title
        <input
          className="field mt-1 w-full"
          value={values.title}
          onChange={(event) => onChange({ title: event.target.value })}
          disabled={disabled}
          required
        />
      </label>
      <label className={labelClass}>
        Content
        <textarea
          className="field mt-1 min-h-24 w-full"
          value={values.content}
          onChange={(event) => onChange({ content: event.target.value })}
          disabled={disabled}
          required
        />
      </label>
      <label className={labelClass}>
        Context
        <textarea
          className="field mt-1 min-h-16 w-full"
          value={values.context}
          onChange={(event) => onChange({ context: event.target.value })}
          disabled={disabled}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <label className={labelClass}>
          Importance
          <select
            className="field mt-1"
            value={values.importance}
            onChange={(event) => onChange({ importance: event.target.value })}
            disabled={disabled}
          >
            {Array.from({ length: 10 }, (_, index) => String(index + 1)).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Keywords
          <input
            className="field mt-1 w-full"
            value={values.keywords}
            onChange={(event) => onChange({ keywords: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Tags
          <input
            className="field mt-1 w-full"
            value={values.tags}
            onChange={(event) => onChange({ tags: event.target.value })}
            disabled={disabled}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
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
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Code artifact ids
          <input
            className="field mt-1 w-full"
            value={values.codeArtifactIds}
            onChange={(event) => onChange({ codeArtifactIds: event.target.value })}
            disabled={disabled}
            placeholder="21"
          />
        </label>
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Document ids
          <input
            className="field mt-1 w-full"
            value={values.documentIds}
            onChange={(event) => onChange({ documentIds: event.target.value })}
            disabled={disabled}
            placeholder="22"
          />
        </label>
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          File ids
          <input
            className="field mt-1 w-full"
            value={values.fileIds}
            onChange={(event) => onChange({ fileIds: event.target.value })}
            disabled={disabled}
            placeholder="23"
          />
        </label>
        <label className={`min-w-32 flex-1 ${labelClass}`}>
          Skill ids
          <input
            className="field mt-1 w-full"
            value={values.skillIds}
            onChange={(event) => onChange({ skillIds: event.target.value })}
            disabled={disabled}
            placeholder="24"
          />
        </label>
      </div>
      <ProvenanceFields values={values} onChange={onChange} disabled={disabled} />
    </div>
  )
}
