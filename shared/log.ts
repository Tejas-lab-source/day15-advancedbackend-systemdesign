/** Every log line starts with a short tag, so the logs read like a story. */
export function log(tag: string, message: string): void {
  console.log(`${`[${tag}]`.padEnd(10)} ${message}`);
}
