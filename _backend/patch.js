// applied to the live Code.gs; every edit must match exactly once
window.__patch = s => {
  const R = [
    ["function notify_(b, kind) {\n", "function notify_(b, kind) {\n  if (b.source === 'test') return; // deposit tests don't alert the restaurant\n"],
    ["'leftAt', 'updated'];", "'leftAt', 'updated', 'deposit', 'payId', 'coId', 'payUrl', 'held'];"],
    ["b.getRange('A:O')", "b.getRange('A:T')"],
    ["function cell_(c, v) {\n", "function cell_(c, v) {\n  if (v == null) return '';\n"],
    ["|| !ACTIVE[r.status] || r.id === exceptId) return;", "|| !(ACTIVE[r.status] || holding_(r)) || r.id === exceptId) return;"],
    ["today: now.date, phone: CFG.phone });", "today: now.date, phone: CFG.phone, deposit: depositInfo_(p.test === '1') });"],
    ["name: r.name, status: r.status } });", "name: r.name, status: r.status, deposit: depState_(r) === 'paid' ? depAmount_(r) : 0, refund: refundable_(r), hours: DEP.refundHours } });"],
    ["    if (d.a === 'cancel') return json_(guestCancel_(d));\n", "    if (d.a === 'cancel') return json_(guestCancel_(d));\n    if (d.a === 'paid') return json_(checkPaid_(d));\n"],
    ["    if (slots_(date, size).indexOf(time) < 0)", "    var held = rows_().filter(function (r) { return r.email === email && r.date === date && r.time === time && +r.size === size && holding_(r); })[0];\n    if (held) return payAgain_(held);\n    if (slots_(date, size).indexOf(time) < 0)"],
    ["status: 'confirmed', source: 'online', leftAt: '', updated: nowLondon_().iso };", "status: 'confirmed', source: 'online', leftAt: '', updated: nowLondon_().iso };\n    if (depositOn_(d.test === true)) { if (depProp_('DEPOSIT_ON') === 'test') b.source = 'test'; b.status = 'pending'; b.deposit = 'due:' + size * DEP.perPerson; b.held = String(Date.now() + DEP.holdMins * 60000); }"],
    ["  guestEmail_(b);\n  notify_(b, 'new');\n  return { ok: true, id: b.id, when:", "  if (b.status === 'pending') return startPay_(b);\n  guestEmail_(b);\n  notify_(b, 'new');\n  return { ok: true, id: b.id, when:"],
    ["    if (r.status === 'cancelled') return { ok: true, already: true };\n", "    if (r.status === 'cancelled') return { ok: true, already: true };\n    if (r.status !== 'confirmed') return { ok: false, error: 'status' };\n    var back = refundable_(r), paid = depState_(r) === 'paid' ? depAmount_(r) : 0;\n"],
    ["  notify_(r, 'cancel');\n  return { ok: true };", "  var given = back && refund_(r);\n  notify_(rowById_(r.id) || r, 'cancel');\n  return { ok: true, deposit: paid, refunded: !!given, due: back };"],
    ["return r.date === date; }).map(", "return r.date === date && r.status !== 'pending' && r.status !== 'expired'; }).map("],
    ["    r.updated = nowLondon_().iso; writeRow_(r);\n  } finally { lock.releaseLock(); }\n  return { ok: true };\n}\nfunction staffAdd_", "    r.updated = nowLondon_().iso; writeRow_(r);\n  } finally { lock.releaseLock(); }\n  if (d.status === 'cancelled') refund_(r); // the restaurant cancelled, so the guest always gets it back\n  return { ok: true };\n}\nfunction staffAdd_"],
    ["    (b.notes ? '<p style=\"color:#535d4e\">Your note: '", "    (depState_(b) === 'paid' ? '<p>You paid a deposit of <b>£' + depAmount_(b) + '</b>, which comes off your bill. Cancel at least ' + DEP.refundHours + ' hours before and we will refund it. After that, or if you do not arrive, it is not refundable.</p>' : '') +\n    (b.notes ? '<p style=\"color:#535d4e\">Your note: '"],
    ["'\\nReference: ' + b.id + '\\n\\nCarlo Italia, 23", "'\\nReference: ' + b.id + (depState_(b) === 'paid' ? '\\nDeposit paid: £' + depAmount_(b) + ' (comes off your bill, refundable up to ' + DEP.refundHours + ' hours before)' : '') + '\\n\\nCarlo Italia, 23"],
    ["(b.notes ? '\\nNote: ' + b.notes : '') + '\\n\\nAll bookings", "(b.notes ? '\\nNote: ' + b.notes : '') + (b.deposit ? '\\nDeposit £' + depAmount_(b) + ' ' + depState_(b) + (depState_(b) === 'paid' && kind !== 'cancel' ? ', take it off the bill' : '') : '') + '\\n\\nAll bookings"]
  ];
  const bad = [];
  for (const [a, b] of R) { const n = s.split(a).length - 1; if (n !== 1) bad.push([n, a.slice(0, 60)]); else s = s.replace(a, () => b); }
  const n = s.split('leftAt: r.leftAt, created: r.created };').length - 1; if (n !== 2) bad.push([n, 'created']); s = s.replaceAll('leftAt: r.leftAt, created: r.created };', 'leftAt: r.leftAt, created: r.created, deposit: r.deposit };');
  return { s, bad };
};
