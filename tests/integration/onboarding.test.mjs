const U = FAKE.DB.uid;
await mount({ finance_settings: [{ user_id: U, display_name: '', language: 'id', currency: 'IDR' }] });
await tick(300);
eq('control: wizard shows for new user', !!document.querySelector('.fc-wizard'), true);
