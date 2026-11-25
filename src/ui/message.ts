/** One message for a shown error, whether it came from a refusal or a thrown cause. */
export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
