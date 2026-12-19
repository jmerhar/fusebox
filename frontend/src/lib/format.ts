/** Moments and lists as people read them, in British English: day first, on a 24-hour clock. */

import { moment as format } from "@jmerhar/jigkit/format";

/** The Intl locale every date and time in the interface is written in. */
const LOCALE = "en-GB";

/** A moment in the reader's own time zone: "18 Oct 2026, 14:05". */
export const moment = (iso: string): string => format(iso, LOCALE);

/**
 * Labels in order as a short list, three or more consecutive numbers with the same prefix
 * written as a range: ["1", "2", "3", "5", "B1", "B2"] reads "1–3, 5, B1, B2".
 */
export function ranges(labels: string[]): string {
  const parsed = labels.map((label) => {
    const match = /^([A-Za-z]*)(\d+)$/.exec(label);
    return match ? { prefix: match[1]!, number: Number(match[2]), label } : { prefix: label, number: NaN, label };
  });
  const out: string[] = [];
  for (let start = 0; start < parsed.length; ) {
    let end = start;
    while (
      end + 1 < parsed.length &&
      parsed[end + 1]!.prefix === parsed[start]!.prefix &&
      parsed[end + 1]!.number === parsed[end]!.number + 1
    )
      end++;
    const run = parsed.slice(start, end + 1).map((item) => item.label);
    out.push(end - start >= 2 ? `${run[0]}–${run.at(-1)}` : run.join(", "));
    start = end + 1;
  }
  return out.join(", ");
}

/** Words as a list in a sentence: "a", "a and b", "a, b and c". */
export function sentenceList(words: string[]): string {
  if (words.length < 2) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}
