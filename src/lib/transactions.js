// Which transactions count as spending, daily allowance, grocery detection.

// Credit card / paylater purchases: the expense is recorded now (category + budget), the bank balance is NOT touched, and a "card bill"
// (a debt with debt_type 'card') collects what is owed until its due date. Paying that bill is a debt payment tagged CARD_PAY_CAT, which is
// money moving out of the bank but NOT new spending (the spending was counted when the card was used) — so it is excluded from spend totals.
export const CARD_PAY_CAT = 'card_bill';
export const isCardPay = (tx) => tx.type === 'debt_payment' && tx.category === CARD_PAY_CAT;
// "Pengeluaran" = expenses only, on every screen (Home, Charts, Review, PDF). Paying a loan or a card bill is shown separately as debt payment, never as spending.
export const isSpendTx = (tx) => tx.type === 'expense';
// Grocery stores / need-based shopping. The AI scan/voice still answers 'shopping' for these, so the app re-labels it here.
export const GROCERY_RE = /indomaret|indomart|alfamart|alfamidi|alfa ?express|superindo|super indo|hypermart|transmart|carrefour|lotte ?mart|ranch market|farmers market|giant|hero supermarket|supermarket|minimarket|pasar|sayur|sembako|groceries|grocery|belanja bulanan|belanja dapur|galon/i;
export const groceryFix = (cat, text) => (cat === 'shopping' && GROCERY_RE.test(String(text || '')) ? 'groceries' : cat);
/* ============================ DAILY BUDGET (Jatah harian) ============================
   A daily allowance for everyday discretionary spending only. Counted: expense transactions of the categories below, dated today, not attached
   to a trip (trips have their own budget). NOT counted: debt/installment/card-bill payments, investments, transfers, income, and the
   fixed/periodic/large categories (groceries, pets, other, rent, bills, utilities, subscription, health, gym, education, family, work, vacation, sedekah). */
export const DAILY_BUDGET_CATS = ['food', 'hangout', 'transport', 'shopping', 'entertainment'];
export const dailySpentOf = (txs, today) => (txs || []).reduce((acc, tx) => (tx.type === 'expense' && DAILY_BUDGET_CATS.includes(tx.category) && !tx.tripId && tx.date === today ? { sum: acc.sum + (Number(tx.amount) || 0), n: acc.n + 1 } : acc), { sum: 0, n: 0 });
