// Time zone and "today": the user can pick a zone in Settings (null = follow the device). Every "today / this month / now"
// goes through nowInTz(), which returns a Date whose LOCAL fields show the wall-clock time in that zone.

// Local calendar date, not UTC — Date#toISOString() converts to UTC first, which for a
// UTC+7 user means the date wouldn't roll over until 7am local time. This reads the
// device's own year/month/day instead, so midnight local time is midnight here too.
export const todayISO = () => toLocalISO(nowInTz());
// ---- User timezone (Settings → Timezone). null = follow the device. All "today / this month / now" logic goes through nowInTz(),
// which returns a Date whose LOCAL fields show the wall-clock time in the chosen zone (so toLocalISO / monthKey keep working).
export let APP_TZ = null;
export const TZ_LS = 'rv_tz';
export const isValidTz = (z) => { if (!z || typeof z !== 'string') return false; try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch (e) { return false; } };
try { const z = localStorage.getItem(TZ_LS); if (isValidTz(z)) APP_TZ = z; } catch (e) { /* ignore */ }
export function nowInTz(base) {
  const d = base || new Date();
  if (!APP_TZ) return d;
  try {
    const p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: APP_TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(d).forEach(x => { p[x.type] = x.value; });
    return new Date(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  } catch (e) { return d; }
}
export const TZ_OPTIONS = ['Pacific/Honolulu', 'America/Anchorage', 'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York', 'America/Sao_Paulo', 'UTC', 'Europe/London', 'Europe/Paris', 'Europe/Athens', 'Europe/Moscow', 'Asia/Dubai', 'Asia/Karachi', 'Asia/Dhaka', 'Asia/Bangkok', 'Asia/Jakarta', 'Asia/Singapore', 'Asia/Makassar', 'Asia/Tokyo', 'Asia/Jayapura', 'Australia/Sydney', 'Pacific/Auckland'];
export const TZ_NAMES = { 'Pacific/Honolulu': 'Honolulu', 'America/Anchorage': 'Alaska', 'America/Los_Angeles': 'Los Angeles', 'America/Denver': 'Denver', 'America/Chicago': 'Chicago', 'America/New_York': 'New York', 'America/Sao_Paulo': 'São Paulo', 'UTC': 'UTC', 'Europe/London': 'London', 'Europe/Paris': 'Paris / Berlin', 'Europe/Athens': 'Athens / Cairo', 'Europe/Moscow': 'Moscow / Istanbul', 'Asia/Dubai': 'Dubai', 'Asia/Karachi': 'Karachi', 'Asia/Dhaka': 'Dhaka', 'Asia/Bangkok': 'Bangkok / Vietnam', 'Asia/Jakarta': 'Jakarta (WIB)', 'Asia/Singapore': 'Singapore / KL / Manila', 'Asia/Makassar': 'Makassar / Bali (WITA)', 'Asia/Tokyo': 'Tokyo / Seoul', 'Asia/Jayapura': 'Jayapura (WIT)', 'Australia/Sydney': 'Sydney', 'Pacific/Auckland': 'Auckland' };
export function tzOffsetLabel(z) {
  try {
    const x = new Intl.DateTimeFormat('en-US', { timeZone: z, timeZoneName: 'longOffset' }).formatToParts(new Date()).find(q => q.type === 'timeZoneName')?.value || 'GMT';
    const m = x.replace('GMT', 'UTC'); return m === 'UTC' ? 'UTC±0' : m.replace(/:00$/, '');
  } catch (e) { return 'UTC'; }
}
// Same fix, for any Date object (recurring due dates, week buckets, upcoming windows) —
// anywhere the app was building a Date from local Y/M/D and serializing it back with
// toISOString(), the round trip through UTC could shift the result a day backward.
export function toLocalISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Settings -> Timezone. An ES module binding cannot be reassigned from outside, so App.jsx calls this instead of "APP_TZ = ...".
export function setAppTz(z) { APP_TZ = z || null; }
