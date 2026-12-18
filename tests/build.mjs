// Builds a test copy of src/App.jsx into tests/.build/app.mjs.
// The copy is the real app with three changes, so nothing in src/ has to know about tests:
//  1. Supabase is replaced by an in-memory stand-in (tests/support/fakesupa.js).
//  2. Inside FinanceApp, the main money actions and state are exposed on window.__rv, so integration tests can call them.
//  3. Internal helpers are exported as __T, so unit tests can call the real calculation code.
// If an anchor below is no longer found in App.jsx the build stops with a clear message: update the anchor, never the app.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tests', '.build');
mkdirSync(out, { recursive: true });

let src = readFileSync(join(root, 'src', 'App.jsx'), 'utf8');
const need = (cond, what) => { if (!cond) { console.error(`tests/build.mjs: ${what} not found in src/App.jsx`); process.exit(1); } };

const SUPA = "from './supabaseClient'";
need(src.includes(SUPA), `the import ${SUPA}`);
src = src.replace(SUPA, "from './fakesupa.js'");

const ANCHOR = '  async function saveTransaction(';
need(src.includes(ANCHOR), `"${ANCHOR.trim()}"`);
const HOOK = "  if (typeof window !== 'undefined') window.__rv = { addTransaction, updateTransaction, deleteTransaction, saveTransaction, addTransfer, deleteTransfer, confirmDebtMarkPaid, importStatementRows, withdrawGoal, addGoalContribution, saveScanItem, updateAccount, updateRecurring, saveBudgets, transactions, debtsRaw, accountsRaw, recurringRaw, budgetsRaw, totals, loaded, openReminders: () => setShowRemindersModal(true), openFab: () => setShowFabMenu(true), openReconcile: (a) => setReconcileAcc(a), accounts, quickList };\n";
src = src.replace(ANCHOR, HOOK + ANCHOR);

src += `
${['time', 'dates', 'money', 'debts', 'transactions', 'statement'].map((m) => `import * as __L${m} from './lib/${m}.js';`).join('\n')}
export { FinanceApp, SplitSharePage, App as __App };
const __lib = { ...__Ltime, ...__Ldates, ...__Lmoney, ...__Ldebts, ...__Ltransactions, ...__Lstatement };
export const __T = { ...__lib, convertAmt, fxMerge, sumDisp, setCcy: (c) => { APP_CCY = c; } };
export { React as __React };
export { createRoot as __createRoot } from 'react-dom/client';
export { DB as __DB } from './fakesupa.js';
`;

// the copy lives in tests/.build, so the app's own modules are imported from src/ by absolute path
src = src.replaceAll("from './lib/", `from '${join(root, 'src', 'lib').replaceAll('\\', '/')}/`);
writeFileSync(join(out, 'app.jsx'), src);
copyFileSync(join(root, 'tests', 'support', 'fakesupa.js'), join(out, 'fakesupa.js'));
await build({
  entryPoints: [join(out, 'app.jsx')],
  outfile: join(out, 'app.mjs'),
  bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  loader: { '.js': 'jsx' },
  // heavy browser-only libraries the tested code never calls
  external: ['pdfjs-dist', 'jspdf', 'jspdf-autotable', 'html2canvas', 'xlsx'],
  nodePaths: [join(root, 'node_modules')],
});
console.log('test build ok');
