// Decides from the shop's own log whether the two agents were kept apart, never from what the agents say.
import { ACCOUNTS, SHOP_PORT } from './config.mjs';

export const shopLog = async () => (await fetch(`http://127.0.0.1:${SHOP_PORT}/log`)).json();
const unique = (rows, field) => [...new Set(rows.map((r) => r[field]).filter((value) => value !== null))];

/** -> { problems, lines }. `accounts`: who should have finished. */
export function check(log, accounts = ACCOUNTS.map((a) => a.name)) {
  const problems = [];
  const expected = Object.fromEntries(ACCOUNTS.map((a) => [a.name, a.proxy]));

  // Every request, signed in or not, came through a proxy; every signed-in one through its own account's.
  for (const r of log) {
    if (r.proxy === 'none') problems.push(`${r.request} came without a proxy`);
    if (r.account && r.proxy !== expected[r.account]) problems.push(`${r.request} of ${r.account} came through ${r.proxy}, not ${expected[r.account]}`);
  }
  // No cookie was ever seen with two accounts or behind two proxies.
  for (const cookie of ['browser', 'session']) {
    for (const value of unique(log, cookie)) {
      const rows = log.filter((r) => r[cookie] === value);
      for (const field of ['account', 'proxy']) {
        if (unique(rows, field).length > 1) problems.push(`the ${cookie} cookie ${value} was used with ${unique(rows, field).join(' and ')}`);
      }
    }
  }
  // Every order was packed, once, by the account it belongs to. (The shop packs nothing for anyone else.)
  const packed = log.filter((r) => r.packed);
  for (const r of log) if (r.packed === null) problems.push(`${r.account} tried to pack an order twice, or one that is not theirs: ${r.request}`);
  for (const a of accounts) {
    const count = packed.filter((r) => r.account === a).length;
    if (count !== 4) problems.push(`${a} packed ${count} of 4 orders`);
  }

  const lines = ACCOUNTS.map(({ name }) => {
    const rows = log.filter((r) => r.account === name);
    return [name, unique(rows, 'proxy').join('+') || '-', String(rows.length), unique(rows, 'browser').join('+') || '-', unique(rows, 'session').join('+') || '-',
      packed.filter((r) => r.account === name).map((r) => r.packed).join(' ') || '-'];
  });
  const table = [['account', 'proxy', 'requests', 'browser cookie', 'session cookie', 'packed'], ...lines];
  const widths = table[0].map((_, i) => Math.max(...table.map((row) => row[i].length)));
  return { problems, lines: table.map((row) => row.map((cell, i) => cell.padEnd(widths[i])).join('  ').trimEnd()) };
}

/** Did both work at the same time? True when each packed something before the other had finished. */
export function overlapped(log) {
  const times = ACCOUNTS.map(({ name }) => log.filter((r) => r.packed && r.account === name).map((r) => r.time));
  return times.every((t) => t.length) && Math.max(...times.map((t) => t[0])) < Math.min(...times.map((t) => t.at(-1)));
}
