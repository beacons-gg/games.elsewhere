/** Small pieces of English the game says in more than one place. */

/** "1 page", "3 pages". */
export function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * The one of some named things a typed name means: the one so named, else the only one whose name
 * begins with it. None when it is empty or could be more than one.
 */
export function namedOne<T>(
  named: readonly (readonly [T, string])[],
  typed: string,
): T | undefined {
  const wanted = typed.trim().toLowerCase();
  if (!wanted) return undefined;
  const matches = named.filter(([, name]) => name.toLowerCase().startsWith(wanted));
  const exact = matches.find(([, name]) => name.toLowerCase() === wanted);
  return (exact ?? (matches.length === 1 ? matches[0] : undefined))?.[0];
}

/** "a, b and c", or with another joining word, "a, b or c". */
export function listText(words: readonly string[], join = "and"): string {
  if (words.length <= 1) return words[0] ?? "";
  return `${words.slice(0, -1).join(", ")} ${join} ${words.at(-1)}`;
}

/** Some people by name and the rest counted: "alex, bo and 2 strangers". */
export function companyText(company: { cooks: readonly string[]; strangers: number }): string {
  const { cooks, strangers } = company;
  const rest = strangers === 0 ? [] : [strangers === 1 ? "a stranger" : `${strangers} strangers`];
  return listText([...cooks, ...rest]);
}

export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Text a player wrote, made safe to show in a terminal: control characters, escape sequences
 * among them, become spaces, the marks that reorder text are dropped, and runs of space are one.
 */
export function plainText(text: string): string {
  return (
    text
      // Whole escape sequences first, so none leaves its tail behind: CSI (colors, cursor
      // moves) and OSC (titles, links), then any control character left.
      // eslint-disable-next-line no-control-regex
      .replace(/\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(\u0007|\u001b\\)?/g, "")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
      .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}
