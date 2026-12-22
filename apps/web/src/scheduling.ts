import type { components } from './generated/api';
import type { Translate } from './useProtectedRequest';
export type Venue = components['schemas']['Venue'];
export type ClassType = components['schemas']['ClassType'];
export type ClassSession = components['schemas']['ClassSession'];
export type ClassSeries = components['schemas']['ClassSeries'];
export type AdminUser = components['schemas']['AdminUser'];
export type SchedulingSettings = components['schemas']['SchedulingSettings'];
export type ClassStudent = components['schemas']['ClassStudent'];
export type VacancyStatus = 'open' | 'low' | 'full';
export type ClassVacancy = { booked: number; capacity: number; remaining: number; status: VacancyStatus };
export const regionNames = (t: Translate): Record<Venue['region'], string> => ({ 'hk-island': t('Hong Kong Island', '香港島'), 'nt-west-islands': t('NT West / Islands', '新界西／離島'), 'kowloon-east': t('Kowloon East', '九龍東'), 'nt-east': t('NT East', '新界東'), 'kowloon-west': t('Kowloon West', '九龍西') });
export function hkDate(value = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value); }
export function hkTime(value: string) { return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Hong_Kong', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)); }
export function rangeEnd(from: string) { const day = new Date(`${from}T12:00:00+08:00`); day.setUTCDate(day.getUTCDate() + 6); return hkDate(day); }
export function shiftHkDate(isoDate: string, days: number) {
  const day = new Date(`${isoDate}T12:00:00+08:00`);
  day.setUTCDate(day.getUTCDate() + days);
  return hkDate(day);
}
export function hkWeekStart(isoDate: string) {
  const day = new Date(`${isoDate}T12:00:00+08:00`);
  const mondayOffset = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - mondayOffset);
  return hkDate(day);
}
export function hkWeekDays(startDate: string) {
  return Array.from({ length: 7 }, (_, i) => shiftHkDate(startDate, i));
}
export function formatWeekRange(start: string, end: string, t: Translate) {
  const fmt = new Intl.DateTimeFormat(t('en-GB', 'zh-HK'), { day: 'numeric', month: 'short', timeZone: 'Asia/Hong_Kong' });
  return `${fmt.format(Date.parse(`${start}T12:00:00+08:00`))} – ${fmt.format(Date.parse(`${end}T12:00:00+08:00`))}`;
}
export function shortLevelLabel(value: string, t: Translate) {
  switch (value.trim().toLowerCase()) {
    case 'elementary': case '初級': case '初班': return t('Elem', '初');
    case 'advanced': case '高級': case '高班': return t('Adv', '高');
    case 'beginner': case '入門': return t('Beg', '入門');
    case 'intermediate': case '中級': case '中班': return t('Int', '中');
    default: return value.slice(0, 4);
  }
}
export function classVacancy(session: Pick<ClassSession, 'capacity' | 'reserved'>): ClassVacancy | undefined {
  if (session.reserved === undefined) return undefined;
  const booked = Math.max(0, session.reserved);
  const remaining = Math.max(0, session.capacity - booked);
  const status: VacancyStatus = remaining === 0 ? 'full' : remaining <= 2 ? 'low' : 'open';
  return { booked, capacity: session.capacity, remaining, status };
}
export function vacancyLabel(vacancy: ClassVacancy, t: Translate) {
  if (vacancy.remaining === 0) return t('Full', '額滿');
  if (vacancy.remaining === 1) return t('1 seat left', '餘 1 位');
  return t(`${vacancy.remaining} seats left`, `餘 ${vacancy.remaining} 位`);
}

export function classLabel(value: Pick<ClassSession, 'startsAt' | 'endsAt' | 'classTypeName' | 'venueName' | 'coachName'>) {
  const day = hkDate(new Date(value.startsAt));
  const endDay = hkDate(new Date(value.endsAt));
  const end = day === endDay ? hkTime(value.endsAt) : `${endDay} ${hkTime(value.endsAt)}`;
  return `${day} ${hkTime(value.startsAt)}–${end} · ${value.classTypeName} · ${value.venueName} · ${value.coachName}`;
}

export function bookingCreditCovers(expiresOn: string | null, lesson: ClassSession, rule: "lesson_start" | "lesson_end") {
  if (!expiresOn) return true;
  const cutoff = Date.parse(`${expiresOn}T00:00:00+08:00`) + 86_400_000;
  if (Date.now() >= cutoff) return false;
  if (rule === 'lesson_start') return Date.parse(lesson.startsAt) < cutoff;
  const end = Date.parse(lesson.endsAt);
  // Date.parse truncates precision below a millisecond.
  return end < cutoff || (end === cutoff && !/\.\d{3}\d*[1-9]\d*(?:Z|[+-])/.test(lesson.endsAt));
}

export type PoolClosure = components['schemas']['PoolClosure'];
export function closureReason(reason: PoolClosure['reason'], t: Translate) {
  return { holiday: t('Public holiday','公眾假期'), weather: t('Severe weather','惡劣天氣'), event: t('Special event','特別活動'), maintenance: t('Maintenance', '保養'), cleaning: t('Cleaning', '清潔'), repair: t('Repair', '維修'), open: t('Reopen', '重新開放') }[reason];
}

export function levelCapacity(level: string | undefined, fallback: number) {
  switch (level?.trim().toLowerCase()) {
    case 'elementary': case '初班': case '初級': return 3;
    case 'advanced': case '高班': case '高級': return 8;
    default: return fallback;
  }
}
