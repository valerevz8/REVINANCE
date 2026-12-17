const U = FAKE.DB.uid;
const seed = { finance_settings: [{ user_id: U, display_name: 'Valere', language: 'id', currency: 'IDR', bank_name: 'VALERE Z' }], finance_accounts: [{ id: 'bca', user_id: U, name: 'BCA', type: 'bank', balance: 100, currency: 'IDR' }] };
await mount(seed, { 'finance_settings:select': true });
await tick(300);
eq('settings fail banner', !!document.querySelector('[data-testid=settings-fail]'), true);
eq('no onboarding wizard', /Mulai Sekarang|Selamat datang/i.test(document.body.textContent) && !!document.querySelector('.fc-wizard'), false);
eq('profile untouched', FAKE.DB.tables.finance_settings[0].display_name, 'Valere');
