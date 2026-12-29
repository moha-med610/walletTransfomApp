import { AppLanguage } from '../domain/types';

export function formatCurrency(amount: number, lang: AppLanguage = 'ar', showCurrency = true): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(safe);

  if (!showCurrency) return formatted;
  return lang === 'ar' ? `${formatted} ج.م` : `${formatted} EGP`;
}

export function formatTimeCairo(isoDate: string, lang: AppLanguage = 'ar'): string {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      timeZone: 'Africa/Cairo',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(isoDate));
  } catch {
    return '';
  }
}

export function formatDateCairo(isoDate: string, lang: AppLanguage = 'ar'): string {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
      timeZone: 'Africa/Cairo',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(isoDate));
  } catch {
    return isoDate.slice(0, 10);
  }
}

export function formatDateTimeCairo(isoDate: string, lang: AppLanguage = 'ar'): string {
  return `${formatDateCairo(isoDate, lang)} • ${formatTimeCairo(isoDate, lang)}`;
}

export function getTodayCairoISO(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
    const m = parts.find((p) => p.type === 'month')?.value ?? '01';
    const d = parts.find((p) => p.type === 'day')?.value ?? '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function getGreetingKey(): 'goodMorning' | 'goodAfternoon' | 'goodEvening' {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Africa/Cairo',
      hour: 'numeric',
      hour12: false,
    }).format(new Date());
    const hour = Number(hourStr);
    if (hour < 12) return 'goodMorning';
    if (hour < 18) return 'goodAfternoon';
    return 'goodEvening';
  } catch {
    return 'goodMorning';
  }
}

export function maskPhone(phone: string): string {
  const clean = phone.trim();
  if (clean.length < 7) return clean;
  return `${clean.slice(0, 4)} ••• ${clean.slice(-4)}`;
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
