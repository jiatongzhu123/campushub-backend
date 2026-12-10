const dateTimePrefix: RegExp = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d/;
const fractionalSeconds: RegExp = /^\.\d+/;
const timeZone: RegExp = /^(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;

function parseReservationDateTime(value: unknown): Date | null {
  if (typeof value !== "string" || value.length > 64 || !dateTimePrefix.test(value)) {
    return null;
  }
  if (!timeZone.test(value.slice(19).replace(fractionalSeconds, ""))) {
    return null;
  }

  // Check the calendar date before the offset shifts it to a different UTC day.
  const calendarDate: string = value.slice(0, 10);
  const dateAtMidnight: Date = new Date(calendarDate + "T00:00:00Z");
  if (Number.isNaN(dateAtMidnight.getTime()) || dateAtMidnight.toISOString().slice(0, 10) !== calendarDate) {
    return null;
  }

  const dateTime: Date = new Date(value);
  return Number.isNaN(dateTime.getTime()) ? null : dateTime;
}

export = parseReservationDateTime;
