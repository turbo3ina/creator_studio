export interface ScheduleEvaluation {
  value: string;
  date: Date | null;
  valid: boolean;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})$/;

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatLocalTime(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatLocalDateTime(date: Date): string {
  return `${formatLocalDate(date)}T${formatLocalTime(date)}`;
}

/**
 * Restores a valid future `YYYY-MM-DDTHH:MM` string, or defaults to
 * `now + 15 minutes` rounded up to the next whole minute.
 */
export function resolveInitialScheduleDate(
  when: string,
  nowMs: number = Date.now(),
): Date {
  if (when) {
    const [datePart = "", timePart = ""] = when.split("T");
    const evaluated = evaluateScheduleInput(datePart, timePart.slice(0, 5), nowMs);
    if (evaluated.valid && evaluated.date) {
      return evaluated.date;
    }
  }
  return new Date(Math.ceil((nowMs + 15 * 60_000) / 60_000) * 60_000);
}

/**
 * Strictly validates local date (`YYYY-MM-DD`) and time (`HH:MM`) strings
 * against calendar rollover, DST gaps, and the current timestamp.
 */
export function evaluateScheduleInput(
  dateStr: string,
  timeStr: string,
  nowMs: number = Date.now(),
): ScheduleEvaluation {
  const dateMatch = DATE_RE.exec(dateStr.trim());
  const timeMatch = TIME_RE.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    return { value: "", date: null, valid: false };
  }

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) {
    return { value: "", date: null, valid: false };
  }

  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  const matchesComponents =
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day &&
    date.getHours() === hour &&
    date.getMinutes() === minute;

  if (!matchesComponents) {
    return { value: "", date: null, valid: false };
  }

  const value = `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
  const valid = date.getTime() > nowMs;
  return { value, date, valid };
}
