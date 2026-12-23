import { shallowRef } from 'vue'

type Options = { efforts: string[]; defaultEffort: string; fast?: boolean }
type Row = {
  id?: string
  model?: string
  supportedReasoningEfforts?: { reasoningEffort?: string }[]
  defaultReasoningEffort?: string
  serviceTiers?: { id: string }[]
  additionalSpeedTiers?: string[]
}

const catalogue = shallowRef(new Map<string, Options>())

export function updateModelOptions(rows: Row[]): void {
  const next = new Map<string, Options>()
  for (const row of rows) {
    const id = row.id || row.model
    if (!id) continue
    const efforts = [...new Set((row.supportedReasoningEfforts ?? [])
      .map(option => option.reasoningEffort?.trim()).filter((v): v is string => Boolean(v)))]
    const tiers = row.serviceTiers?.map(tier => tier.id) ?? row.additionalSpeedTiers
    const preferred = row.defaultReasoningEffort ?? ''
    next.set(id, {
      efforts,
      defaultEffort: efforts.includes(preferred) ? preferred : efforts[0] ?? '',
      fast: tiers?.some(tier => tier === 'fast' || tier === 'priority'),
    })
  }
  catalogue.value = next
}

export function modelOptionsFor(id: string): Options | undefined {
  return catalogue.value.get(id)
}

export function resolveEffort(model: string, requested: string): string {
  const options = modelOptionsFor(model)
  if (!options?.efforts.length || options.efforts.includes(requested)) return requested
  return options.defaultEffort
}
