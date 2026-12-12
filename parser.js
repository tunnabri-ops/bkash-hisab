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

  var CATEGORIES = [
    { id: 'food',      label: 'খাবার' },
    { id: 'transport', label: 'যাতায়াত' },
    { id: 'bills',     label: 'বিল' },
    { id: 'shopping',  label: 'কেনাকাটা' },
    { id: 'other',     label: 'অন্যান্য' }
  ];

  // Keyword hints for guessing a category from SMS / note text.
  // Checked in order, so "Pathao Food" lands in food, plain "Pathao" in transport.
  var CATEGORY_HINTS = [
    ['food', /foodpanda|pathao\s*food|hungrynaki|restaurant|biryani|burger|pizza|kfc|pizza\s*hut|dominos|grocery|supermarket|shwapno|meena\s*bazar|খাবার|বাজার|মুদি|হোটেল|রেস্টুরেন্ট|বিরিয়ানি|নাস্তা|চা\b/],
    ['transport', /pathao|uber|obhai|rickshaw|\bcng\b|\bbus\b|train|launch|petrol|octane|fuel|toll|যাতায়াত|রিকশা|ভাড়া|বাস\b|ট্রেন|লঞ্চ|সিএনজি/],
    ['bills', /desco|dpdc|nesco|wzpdcl|titas|wasa|electricity|broadband|internet|wifi|recharge|\bbill\b|বিদ্যুৎ|গ্যাস|পানির বিল|বিল\b|রিচার্জ|ইন্টারনেট/],
    ['shopping', /daraz|evaly|pickaboo|chaldal|amazon|alibaba|shop|store|mall|fashion|কেনাকাটা|জামা|পোশাক|জুতা|শপিং/]
  ];

  function detectCategory(text, type) {
    if (type === 'recharge') return 'bills';
    var t = String(text || '').toLowerCase();
    for (var i = 0; i < CATEGORY_HINTS.length; i++) {
      if (CATEGORY_HINTS[i][1].test(t)) return CATEGORY_HINTS[i][0];
    }
    return 'other';
  }

  function categoryLabel(id) {
    for (var i = 0; i < CATEGORIES.length; i++) {
      if (CATEGORIES[i].id === id) return CATEGORIES[i].label;
    }
    return 'অন্যান্য';
  }

  // Older saved entries have no category; guess one from their text.
  function entryCategory(e) {
    if (e.category && categoryLabel(e.category) && CATEGORIES.some(function (c) { return c.id === e.category; })) {
      return e.category;
    }
    return detectCategory([e.note, e.counterparty, e.raw, e.label].join(' '), e.type);
  }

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
      category: detectCategory(text, type),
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

  function categoryTotals(entries) {
    var byId = {};
    CATEGORIES.forEach(function (c) {
      byId[c.id] = { id: c.id, label: c.label, income: 0, expense: 0, count: 0 };
    });
    entries.forEach(function (e) {
      var row = byId[entryCategory(e)];
      if (e.direction === 'in') row.income += e.amount;
      else row.expense += e.amount;
      row.count++;
    });
    return CATEGORIES.map(function (c) {
      var row = byId[c.id];
      row.income = round2(row.income);
      row.expense = round2(row.expense);
      return row;
    });
  }

  // Entry dates look like "12/12/2026 10:30" or "01-12-2026" (day first).
  // Returns "2026-12", or null when there is no usable date.
  function monthKey(dateText) {
    var m = String(dateText || '').match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
    if (!m) return null;
    var month = parseInt(m[2], 10);
    var year = parseInt(m[3], 10);
    if (year < 100) year += 2000;
    if (month < 1 || month > 12) return null;
    return year + '-' + (month < 10 ? '0' : '') + month;
  }

  // Income vs expense grouped by month, oldest first. Entries without a
  // date are grouped at the end with month: null.
  function monthlyReport(entries) {
    var byMonth = {};
    entries.forEach(function (e) {
      var key = monthKey(e.dateText) || 'undated';
      if (!byMonth[key]) {
        byMonth[key] = { month: key === 'undated' ? null : key, income: 0, expense: 0, fees: 0, count: 0 };
      }
      var row = byMonth[key];
      if (e.direction === 'in') row.income += e.amount;
      else row.expense += e.amount;
      row.fees += e.fee || 0;
      row.count++;
    });
    return Object.keys(byMonth).sort(function (a, b) {
      if (a === 'undated') return 1;
      if (b === 'undated') return -1;
      return a < b ? -1 : 1;
    }).map(function (key) {
      var row = byMonth[key];
      row.income = round2(row.income);
      row.expense = round2(row.expense);
      row.fees = round2(row.fees);
      row.net = round2(row.income - row.expense - row.fees);
      return row;
    });
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  function toCsv(entries) {
    function esc(v) {
      var s = String(v == null ? '' : v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var rows = [['Type', 'Direction', 'Category', 'Amount (Tk)', 'Fee (Tk)', 'Balance (Tk)', 'Counterparty', 'Provider', 'TrxID', 'Date']];
    entries.forEach(function (e) {
      rows.push([e.label, e.direction === 'in' ? 'Income' : 'Expense', categoryLabel(entryCategory(e)), e.amount, e.fee || 0,
        e.balance == null ? '' : e.balance, e.counterparty || '', e.provider || '',
        e.trxId || '', e.dateText || '']);
    });
    return rows.map(function (r) { return r.map(esc).join(','); }).join('\n');
  }

  return {
    TYPES: TYPES,
    CATEGORIES: CATEGORIES,
    parseOne: parseOne,
    splitMessages: splitMessages,
    parseMessages: parseMessages,
    summarize: summarize,
    detectCategory: detectCategory,
    entryCategory: entryCategory,
    categoryLabel: categoryLabel,
    categoryTotals: categoryTotals,
    monthKey: monthKey,
    monthlyReport: monthlyReport,
    toCsv: toCsv
  };
});
