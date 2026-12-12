'use strict';
const assert = require('node:assert');
const P = require('../parser.js');

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('ok -', name); }
  catch (e) { failed++; console.log('FAIL -', name, '\n   ', e.message); }
}

const cases = [
  {
    name: 'bKash received with fee/balance/trx/date',
    sms: 'You have received Tk 500.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,234.56. TrxID 9AB1CD2EF3 at 12/12/2026 10:30',
    expect: { type: 'received', direction: 'in', amount: 500, fee: 0, balance: 1234.56, counterparty: '01712345678', trxId: '9AB1CD2EF3', provider: 'bKash' }
  },
  {
    name: 'bKash received, comma amount, no decimals',
    sms: 'You have received Tk 12,500 from 01987654321. Balance Tk 20,000. TrxID 8XYZ9876AB',
    expect: { type: 'received', amount: 12500, balance: 20000, counterparty: '01987654321' }
  },
  {
    name: 'bKash cash out with fee',
    sms: 'Cash Out Tk 1,000.00 from Agent 01812345678 successful. Fee Tk 18.50. Balance Tk 500.25. TrxID 7QWE4567RT at 01/12/2026 09:15',
    expect: { type: 'cashout', direction: 'out', amount: 1000, fee: 18.5, balance: 500.25, counterparty: '01812345678' }
  },
  {
    name: 'bKash send money with fee',
    sms: 'Send Money Tk 300.00 to 01612345678 successful. Fee Tk 5.00. Balance Tk 695.00. TrxID 6ASD3456FG',
    expect: { type: 'sendmoney', amount: 300, fee: 5, balance: 695, counterparty: '01612345678' }
  },
  {
    name: 'bKash send money, zero fee, decimal amount',
    sms: 'Send Money Tk 250.50 to 01512345678 successful. Fee Tk 0.00. Balance Tk 100.00. TrxID 5ZXC2345BN',
    expect: { type: 'sendmoney', amount: 250.5, fee: 0 }
  },
  {
    name: 'bKash payment to merchant name',
    sms: 'Payment Tk 450.00 to Daraz successful. Fee Tk 0.00. Balance Tk 2,050.00. TrxID 4MNB1234VC',
    expect: { type: 'payment', amount: 450, fee: 0, balance: 2050, counterparty: 'Daraz' }
  },
  {
    name: 'bKash payment, large comma amount',
    sms: 'Payment Tk 15,999.99 to Gadget Shop successful. Fee Tk 0.00. Balance Tk 40,000.01. TrxID 3LKJ0987HG',
    expect: { type: 'payment', amount: 15999.99, balance: 40000.01 }
  },
  {
    name: 'bKash mobile recharge',
    sms: 'Mobile Recharge Tk 100.00 to 01712345678 successful. Fee Tk 0.00. Balance Tk 900.00. TrxID 2POI8765UY',
    expect: { type: 'recharge', amount: 100, counterparty: '01712345678' }
  },
  {
    name: 'bKash add money from bank',
    sms: 'Add Money Tk 5,000.00 from Bank successful. Fee Tk 0.00. Balance Tk 5,500.00. TrxID 1TRE7654WQ',
    expect: { type: 'addmoney', direction: 'in', amount: 5000, balance: 5500 }
  },
  {
    name: 'Nagad money received (labelled, multiline)',
    sms: 'Money Received.\nAmount: Tk 750.00\nSender: 01712345678\nTxnID: 71ABC12345\nBalance: Tk 1,750.00',
    expect: { type: 'received', direction: 'in', amount: 750, balance: 1750, counterparty: '01712345678', trxId: '71ABC12345', provider: 'Nagad' }
  },
  {
    name: 'Nagad cash out with charge',
    sms: 'Cash Out Successful.\nAmount: Tk 2,000.00\nAgent: 01812345678\nCharge: Tk 25.00\nBalance: Tk 3,000.00\nTxnID: 72DEF67890',
    expect: { type: 'cashout', amount: 2000, fee: 25, balance: 3000, provider: 'Nagad' }
  },
  {
    name: 'Nagad send money',
    sms: 'Send Money Successful. Amount: Tk 600.00 Receiver: 01912345678 Charge: Tk 0.00 Balance: Tk 400.00 TxnID: 73GHI11223',
    expect: { type: 'sendmoney', amount: 600, fee: 0, counterparty: '01912345678' }
  },
  {
    name: 'Nagad payment',
    sms: 'Payment Successful. Amount: Tk 320.75 Merchant: Foodpanda Charge: Tk 0.00 Balance: Tk 679.25 TxnID: 74JKL44556',
    expect: { type: 'payment', amount: 320.75, balance: 679.25 }
  },
  {
    name: 'Nagad mobile recharge',
    sms: 'Mobile Recharge Successful. Amount: Tk 50.00 Number: 01612345678 Balance: Tk 150.00 TxnID: 75MNO77889',
    expect: { type: 'recharge', amount: 50, counterparty: '01612345678' }
  },
  {
    name: 'BDT instead of Tk',
    sms: 'You have received BDT 1,200.00 from 01312345678. Fee BDT 0.00. Balance BDT 3,200.00. TrxID 9ZZZ1111AA',
    expect: { type: 'received', amount: 1200, balance: 3200 }
  },
  {
    name: 'amount with lakh comma grouping',
    sms: 'Cash Out Tk 1,00,000.00 from Agent 01712345678 successful. Fee Tk 1,850.00. Balance Tk 5,000.00. TrxID 8YYY2222BB',
    expect: { type: 'cashout', amount: 100000, fee: 1850 }
  },
  {
    name: 'no fee/balance fields at all',
    sms: 'Send Money Tk 200 to 01412345678 successful. TrxID 7XXX3333CC',
    expect: { type: 'sendmoney', amount: 200, fee: 0, balance: null }
  },
  {
    name: 'OTP / non-transaction SMS is rejected',
    sms: 'Your bKash verification code is 123456. Do not share it with anyone.',
    expect: null
  },
  {
    name: 'empty string is rejected',
    sms: '   ',
    expect: null
  }
];

for (const c of cases) {
  check(c.name, () => {
    const got = P.parseOne(c.sms);
    if (c.expect === null) {
      assert.strictEqual(got, null, 'expected null, got ' + JSON.stringify(got));
      return;
    }
    assert.ok(got, 'expected an entry, got null');
    for (const [k, v] of Object.entries(c.expect)) {
      assert.strictEqual(got[k], v, `${k}: expected ${v}, got ${got[k]}`);
    }
  });
}

check('multiple SMS pasted together (blank-line separated)', () => {
  const input = [
    'You have received Tk 500.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,500.00. TrxID AAA1111111',
    '',
    'Cash Out Tk 1,000.00 from Agent 01812345678 successful. Fee Tk 18.50. Balance Tk 481.50. TrxID BBB2222222',
    '',
    'Payment Tk 200.00 to Daraz successful. Fee Tk 0.00. Balance Tk 281.50. TrxID CCC3333333'
  ].join('\n');
  const { entries, failed } = P.parseMessages(input);
  assert.strictEqual(entries.length, 3);
  assert.strictEqual(failed.length, 0);
  assert.deepStrictEqual(entries.map(e => e.type), ['received', 'cashout', 'payment']);
});

check('multiple SMS concatenated without blank lines', () => {
  const input = 'You have received Tk 500.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,500.00. TrxID AAA1111111 ' +
    'Send Money Tk 300.00 to 01612345678 successful. Fee Tk 5.00. Balance Tk 1,195.00. TrxID BBB2222222';
  const { entries } = P.parseMessages(input);
  assert.strictEqual(entries.length, 2);
  assert.strictEqual(entries[0].amount, 500);
  assert.strictEqual(entries[1].amount, 300);
});

check('unparseable chunk is reported as failed, good ones kept', () => {
  const input = 'Hello, how are you?\n\nYou have received Tk 100.00 from 01712345678. TrxID DDD4444444';
  const { entries, failed } = P.parseMessages(input);
  assert.strictEqual(entries.length, 1);
  assert.strictEqual(failed.length, 1);
});

check('summarize totals income/expense/fees/net', () => {
  const { entries } = P.parseMessages([
    'You have received Tk 1,000.00 from 01712345678. Fee Tk 0.00. Balance Tk 1,000.00. TrxID EEE5555555',
    'Cash Out Tk 400.00 from Agent 01812345678 successful. Fee Tk 7.40. Balance Tk 592.60. TrxID FFF6666666',
    'Mobile Recharge Tk 100.00 to 01712345678 successful. Fee Tk 0.00. Balance Tk 492.60. TrxID GGG7777777'
  ].join('\n\n'));
  const s = P.summarize(entries);
  assert.strictEqual(s.income, 1000);
  assert.strictEqual(s.expense, 500);
  assert.strictEqual(s.fees, 7.4);
  assert.strictEqual(s.net, 492.6);
  assert.strictEqual(s.count, 3);
});

check('CSV export has header + escaped rows', () => {
  const { entries } = P.parseMessages('Payment Tk 450.00 to Daraz successful. Fee Tk 0.00. Balance Tk 2,050.00. TrxID 4MNB1234VC');
  const csv = P.toCsv(entries);
  const lines = csv.split('\n');
  assert.strictEqual(lines.length, 2);
  assert.ok(lines[0].startsWith('Type,Direction,Amount'));
  assert.ok(lines[1].includes('450'));
  assert.ok(lines[1].includes('Daraz'));
});

console.log(`\n${passed} passed, ${failed} failed (${passed + failed} total)`);
process.exit(failed ? 1 : 0);
