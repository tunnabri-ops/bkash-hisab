/*
 * bKash Hisab — SMS parser
 * Parses bKash / Nagad transaction SMS text into ledger entries.
 * Works in the browser (window.BkashHisab) and in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.BkashHisab = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TYPES = {
    received:  { label: 'টাকা পেয়েছি', direction: 'in'  },
    addmoney:  { label: 'অ্যাড মানি',   direction: 'in'  },
    cashout:   { label: 'ক্যাশ আউট',   direction: 'out' },
    sendmoney: { label: 'সেন্ড মানি',  direction: 'out' },
    payment:   { label: 'পেমেন্ট',     direction: 'out' },
    recharge:  { label: 'মোবাইল রিচার্জ', direction: 'out' },
    manual:    { label: 'হাতে লেখা',   direction: 'out' }
  };

  function toNumber(s) {
    if (s == null) return null;
    var n = parseFloat(String(s).replace(/,/g, ''));
    return isNaN(n) ? null : n;
  }

  // "Tk 1,234.56" / "BDT 500" / "৳500" capture helper
  var MONEY = '(?:Tk\\.?|BDT|৳)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)';

  function moneyAfter(text, labelPattern) {
    var re = new RegExp(labelPattern + '[^0-9]{0,12}?' + MONEY, 'i');
    var m = text.match(re);
    return m ? toNumber(m[1]) : null;
  }

  function detectType(text) {
    var t = text.toLowerCase();
    if (/mobile\s*recharge|recharge\s*(successful|tk)/.test(t)) return 'recharge';
    if (/cash\s*out/.test(t)) return 'cashout';
    if (/send\s*money/.test(t)) return 'sendmoney';
    if (/add\s*money/.test(t)) return 'addmoney';
    if (/you have received|money received|received tk|received bdt/.test(t)) return 'received';
    if (/payment/.test(t)) return 'payment';
    if (/received/.test(t)) return 'received';
    return null;
  }

  function detectProvider(text) {
    var t = text.toLowerCase();
    if (/nagad|txnid/.test(t)) return 'Nagad';
    if (/bkash|trxid/.test(t)) return 'bKash';
    return '';
  }

  function findAmount(text, type) {
    // Nagad style: "Amount: Tk 500.00"
    var labeled = moneyAfter(text, 'amount\\s*:');
    if (labeled != null) return labeled;
    // Type-anchored: "Cash Out Tk 1,000.00", "received Tk 500", ...
    var anchors = {
      received:  'received',
      addmoney:  'add\\s*money',
      cashout:   'cash\\s*out',
      sendmoney: 'send\\s*money',
      payment:   'payment',
      recharge:  '(?:mobile\\s*)?recharge'
    };
    if (type && anchors[type]) {
      var anchored = moneyAfter(text, anchors[type]);
      if (anchored != null) return anchored;
    }
    // Fallback: first money value that is not labelled Fee/Charge/Balance.
    var re = new RegExp(MONEY, 'gi');
    var m;
    while ((m = re.exec(text)) !== null) {
      var before = text.slice(Math.max(0, m.index - 14), m.index).toLowerCase();
      if (/(fee|charge|balance)\s*:?\s*$/.test(before)) continue;
      return toNumber(m[1]);
    }
    return null;
  }

  function findCounterparty(text) {
    var phone = text.match(/\b01[3-9]\d{8}\b/);
    if (phone) return phone[0];
    var named = text.match(/(?:to|from|merchant|sender|receiver|agent)\s*:?\s*([A-Za-z][A-Za-z0-9 .&'-]{1,40}?)(?:\s+successful|\.|,|\n|$)/i);
    if (named) {
      var name = named[1].trim();
      if (name && !/^(successful|tk|bdt)$/i.test(name)) return name;
    }
    return '';
  }

  function parseOne(raw) {
    var text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    var type = detectType(text);
    if (!type) return null;
    var amount = findAmount(text, type);
    if (amount == null || amount <= 0) return null;

    var fee = moneyAfter(text, '\\b(?:fee|charge)\\s*:?');
    var balance = moneyAfter(text, 'balance\\s*:?');
    var trx = text.match(/(?:trx\s?id|txn\s?id|transaction\s?id)\s*:?\s*([A-Za-z0-9]{5,})/i);
    var date = text.match(/(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}(?:\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)?)/i);

    return {
      type: type,
      label: TYPES[type].label,
      direction: TYPES[type].direction,
      amount: amount,
      fee: fee == null ? 0 : fee,
      balance: balance,
      trxId: trx ? trx[1].toUpperCase() : '',
      counterparty: findCounterparty(text),
      provider: detectProvider(text),
      dateText: date ? date[1] : '',
      raw: text
    };
  }

  // Split pasted text into individual SMS messages. Messages may be separated
  // by blank lines, or simply concatenated one after another.
  function splitMessages(input) {
    var text = String(input || '').trim();
    if (!text) return [];
    var startRe = /(you have received|money received|cash\s*out|send\s*money|add\s*money|mobile\s*recharge|payment\s+(?:tk|bdt|successful))/gi;
    var starts = [];
    var m;
    while ((m = startRe.exec(text)) !== null) starts.push(m.index);
    if (starts.length <= 1) {
      return text.split(/\n\s*\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    }
    var parts = [];
    for (var i = 0; i < starts.length; i++) {
      var end = i + 1 < starts.length ? starts[i + 1] : text.length;
      parts.push(text.slice(starts[i], end).trim());
    }
    return parts.filter(Boolean);
  }

  function parseMessages(input) {
    var entries = [];
    var failed = [];
    splitMessages(input).forEach(function (chunk) {
      var entry = parseOne(chunk);
      if (entry) entries.push(entry);
      else if (chunk.trim()) failed.push(chunk.trim());
    });
    return { entries: entries, failed: failed };
  }

  function summarize(entries) {
    var income = 0, expense = 0, fees = 0;
    entries.forEach(function (e) {
      if (e.direction === 'in') income += e.amount;
      else expense += e.amount;
      fees += e.fee || 0;
    });
    return {
      income: round2(income),
      expense: round2(expense),
      fees: round2(fees),
      net: round2(income - expense - fees),
      count: entries.length
    };
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  function toCsv(entries) {
    function esc(v) {
      var s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var rows = [['Type', 'Direction', 'Amount (Tk)', 'Fee (Tk)', 'Balance (Tk)', 'Counterparty', 'Provider', 'TrxID', 'Date']];
    entries.forEach(function (e) {
      rows.push([e.label, e.direction === 'in' ? 'Income' : 'Expense', e.amount, e.fee || 0,
        e.balance == null ? '' : e.balance, e.counterparty || '', e.provider || '',
        e.trxId || '', e.dateText || '']);
    });
    return rows.map(function (r) { return r.map(esc).join(','); }).join('\n');
  }

  return {
    TYPES: TYPES,
    parseOne: parseOne,
    splitMessages: splitMessages,
    parseMessages: parseMessages,
    summarize: summarize,
    toCsv: toCsv
  };
});
