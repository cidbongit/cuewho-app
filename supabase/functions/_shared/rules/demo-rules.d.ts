export function demoRules(today: string): {
  proposeNote(text: string): Record<string, unknown>
  relative(text: string): string
  restricted(text: string): boolean
  norm(text: unknown): string
  clean(text: unknown): string
  topics: string[]
}
