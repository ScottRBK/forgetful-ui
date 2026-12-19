/**
 * The nine provenance fields every writable record type carries, rendered
 * once here so document, file, code-artifact, task, plan and memory forms
 * cannot drift apart. Values are the corresponding slice of each form's
 * flat field-values object.
 */
export interface ProvenanceValues {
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

export interface ProvenanceRecordLike {
  source_repo?: string | null
  source_files?: string[] | null
  source_url?: string | null
  confidence?: number | null
  encoding_agent?: string | null
  encoding_version?: string | null
  agent_id?: string | null
  agent_version?: string | null
  agent_model?: string | null
}

export function provenanceValuesFromRecord(record: ProvenanceRecordLike): ProvenanceValues {
  return {
    sourceRepo: record.source_repo ?? '',
    sourceFiles: (record.source_files ?? []).join(', '),
    sourceUrl: record.source_url ?? '',
    confidence:
      record.confidence === null || record.confidence === undefined
        ? ''
        : String(record.confidence),
    encodingAgent: record.encoding_agent ?? '',
    encodingVersion: record.encoding_version ?? '',
    agentId: record.agent_id ?? '',
    agentVersion: record.agent_version ?? '',
    agentModel: record.agent_model ?? '',
  }
}

const labelClass = 'block text-[11px] font-medium text-ink-soft'

export function ProvenanceFields({
  values,
  onChange,
  disabled,
}: {
  values: ProvenanceValues
  onChange: (patch: Partial<ProvenanceValues>) => void
  disabled: boolean
}) {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Source repo
          <input
            className="field mt-1 w-full"
            value={values.sourceRepo}
            onChange={(event) => onChange({ sourceRepo: event.target.value })}
            disabled={disabled}
            placeholder="owner/repo"
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Source files
          <input
            className="field mt-1 w-full"
            value={values.sourceFiles}
            onChange={(event) => onChange({ sourceFiles: event.target.value })}
            disabled={disabled}
            placeholder="src/a.ts, src/b.ts"
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Source URL
          <input
            className="field mt-1 w-full"
            value={values.sourceUrl}
            onChange={(event) => onChange({ sourceUrl: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className={labelClass}>
          Confidence
          <input
            className="field mt-1 w-24"
            type="number"
            min="0"
            max="1"
            step="any"
            value={values.confidence}
            onChange={(event) => onChange({ confidence: event.target.value })}
            disabled={disabled}
            placeholder="0.8"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Encoding agent
          <input
            className="field mt-1 w-full"
            value={values.encodingAgent}
            onChange={(event) => onChange({ encodingAgent: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className={labelClass}>
          Encoding version
          <input
            className="field mt-1 w-32"
            value={values.encodingVersion}
            onChange={(event) => onChange({ encodingVersion: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Agent id
          <input
            className="field mt-1 w-full"
            value={values.agentId}
            onChange={(event) => onChange({ agentId: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className={labelClass}>
          Agent version
          <input
            className="field mt-1 w-32"
            value={values.agentVersion}
            onChange={(event) => onChange({ agentVersion: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className={`min-w-40 flex-1 ${labelClass}`}>
          Agent model
          <input
            className="field mt-1 w-full"
            value={values.agentModel}
            onChange={(event) => onChange({ agentModel: event.target.value })}
            disabled={disabled}
          />
        </label>
      </div>
    </>
  )
}

/** Put changed provenance fields onto an update/create body. */
export function putProvenance(
  input: Record<string, unknown>,
  values: ProvenanceValues,
  base: ProvenanceRecordLike,
): void {
  const text = (key: string, value: string, baseValue: string | null | undefined): void => {
    const next = value.trim()
    if (next !== (baseValue ?? '').trim() && next !== '') input[key] = next
  }
  text('source_repo', values.sourceRepo, base.source_repo)
  text('source_url', values.sourceUrl, base.source_url)
  text('encoding_agent', values.encodingAgent, base.encoding_agent)
  text('encoding_version', values.encodingVersion, base.encoding_version)
  text('agent_id', values.agentId, base.agent_id)
  text('agent_version', values.agentVersion, base.agent_version)
  text('agent_model', values.agentModel, base.agent_model)
  const sourceFiles = values.sourceFiles
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  const baseFiles = base.source_files ?? []
  if (
    sourceFiles.length !== baseFiles.length ||
    sourceFiles.some((item, index) => item !== baseFiles[index])
  ) {
    if (sourceFiles.length > 0) input.source_files = sourceFiles
  }
  const trimmed = values.confidence.trim()
  if (trimmed !== '') {
    const parsed = Number(trimmed)
    if (
      Number.isFinite(parsed) &&
      parsed >= 0 &&
      parsed <= 1 &&
      parsed !== (base.confidence ?? null)
    ) {
      input.confidence = parsed
    }
  }
}

/** Refuse-by-name message for a cleared/invalid confidence, or null when fine. */
export function provenanceConfidenceProblem(
  confidence: string,
  stored: number | null | undefined,
): string | null {
  const trimmed = confidence.trim()
  if (trimmed === '') {
    return stored !== null && stored !== undefined
      ? 'Confidence cannot be cleared once set; leave the stored value or enter a new one from 0 to 1.'
      : null
  }
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 1
    ? null
    : `Confidence ${JSON.stringify(trimmed)} is not a number from 0 to 1.`
}
