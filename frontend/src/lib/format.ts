/** Moments as people read them, in British English: day first, on a 24-hour clock. */

import { moment as format } from "@jmerhar/jigkit/format";

/** The Intl locale every date and time in the interface is written in. */
const LOCALE = "en-GB";

/** A moment in the reader's own time zone: "18 Oct 2026, 14:05". */
export const moment = (iso: string): string => format(iso, LOCALE);
