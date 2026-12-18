// "Recurring di Warning Home" off: bills that are not due yet stay hidden, but an overdue bill still shows on Home
// (bills are only logged once marked paid, so a hidden overdue bill would silently drop out of every total).
const U = FAKE.DB.uid;
const seed = (inHome) => ({
  finance_settings: [{ user_id: U, display_name: 'T', language: 'id', currency: 'IDR', recurring_in_home: inHome }],
  finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 1000000, currency: 'IDR' }],
  finance_recurring: [
    { id: 'pln', user_id: U, type: 'expense', category: 'utilities', amount: 213000, currency: 'IDR', account_id: 'bca', day_of_month: 1, next_due_date: '2026-12-01', active: true, reminders: [] },
    { id: 'nfx', user_id: U, type: 'expense', category: 'subscription', amount: 186000, currency: 'IDR', account_id: 'bca', day_of_month: 20, next_due_date: '2026-12-20', active: true, reminders: ['H-3'] }],
});
const homeText = (m) => [...m.el.querySelectorAll('.fc-upcoming-list')].map(e => e.textContent).join(' ');

const off = await mount(seed(false)); await tick(150);
const tOff = homeText(off);
eq('toggle off: overdue bill shown', tOff.includes('213.000'), true);
eq('toggle off: future bill hidden', tOff.includes('186.000'), false);
off.root.unmount();

const on = await mount(seed(true)); await tick(150);
const tOn = homeText(on);
eq('toggle on: both bills shown', [tOn.includes('213.000'), tOn.includes('186.000')], [true, true]);
