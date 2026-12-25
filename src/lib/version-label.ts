/**
 * Edition labels and the "not yet in force" state. Effective dates are stored as midnight UTC of
 * the effective day (the importer writes `<date>T00:00:00.000Z`), so an edition counts as in force
 * from that moment.
 */
export function isNotYetInForce(effectiveDate: Date | string | null, now: Date) {
  if (!effectiveDate) {
    return false;
  }

  const time = new Date(effectiveDate).getTime();
  return !Number.isNaN(time) && time > now.getTime();
}

/**
 * In force by its date while an older edition is still marked current. The operator switches the
 * current edition by hand (`docs/OPERATIONS.md`), so until then the reader must not call the new text
 * historical nor the old one current.
 */
export function awaitsSwitch(
  effectiveDate: Date | string | null,
  currentEffectiveDate: Date | string | null,
  now: Date,
) {
  return (
    effectiveDate !== null &&
    currentEffectiveDate !== null &&
    !isNotYetInForce(effectiveDate, now) &&
    new Date(effectiveDate).getTime() > new Date(currentEffectiveDate).getTime()
  );
}

export function formatVersionLabel(title: string, effectiveDate: Date | null, now: Date) {
  const titleDate = title.match(/ред\.\s+от\s+([^)]+)/i)?.[1];
  const effective = effectiveDate
    ? `, ${isNotYetInForce(effectiveDate, now) ? "вступает в силу" : "действует с"} ${formatShortDate(effectiveDate)}`
    : "";
  return titleDate ? `Ред. от ${titleDate}${effective}` : `${title}${effective}`;
}

/**
 * The earliest effective date still ahead of `now`: labels and "not yet in force" flags built at
 * `now` stay true until then, and no longer.
 */
export function getNextEffectiveTime(effectiveDates: Array<Date | string | null>, now: Date) {
  let next: number | null = null;
  for (const effectiveDate of effectiveDates) {
    if (!isNotYetInForce(effectiveDate, now)) {
      continue;
    }

    const time = new Date(effectiveDate as Date | string).getTime();
    if (next === null || time < next) {
      next = time;
    }
  }

  return next;
}

function formatShortDate(date: Date) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
