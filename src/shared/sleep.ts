/** Import-free delay shared by the lifecycle and server modules. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
