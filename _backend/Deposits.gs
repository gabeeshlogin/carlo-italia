/**
 * Card deposits for online bookings, taken through Whop.
 * Off until all three script properties are set, so nothing changes for guests before then:
 *   WHOP_KEY      API key for the Whop business that receives the deposits (keep it here only)
 *   WHOP_ACCOUNT  that business's ID, starts biz_
 *   DEPOSIT_ON    1 to switch deposits on, anything else is off
 * Optional: WHOP_PRODUCT (prod_...)
 * Add a time trigger for sweepDeposits every 5 minutes, so guests who pay and close the page are still confirmed.
 */
var DEP = { perPerson: 10, holdMins: 30, refundHours: 24, keepChecking: 24, retryHours: 6, alert: 'ismael@sitepilots.co.uk',
  // cards only: other methods are slower or awkward to refund
  cards: { enabled: ['card', 'apple_pay', 'google_pay'], disabled: [], include_platform_defaults: false } };

// while DEPOSIT_ON is 'test', everything runs on Whop's sandbox with WHOP_TEST_KEY and WHOP_TEST_ACCOUNT, so no real money can move
function depProp_(k) {
  var p = PropertiesService.getScriptProperties();
  if ((k === 'WHOP_KEY' || k === 'WHOP_ACCOUNT') && p.getProperty('DEPOSIT_ON') === 'test') k = k.replace('WHOP_', 'WHOP_TEST_');
  return p.getProperty(k) || '';
}
// DEPOSIT_ON 'test' = only bookings made from book.html?testdeposit=1 are asked to pay
function depositOn_(test) { var on = depProp_('DEPOSIT_ON'); return (on === '1' || (on === 'test' && test === true)) && !!depProp_('WHOP_KEY') && !!depProp_('WHOP_ACCOUNT'); }
function depositInfo_(test) { return depositOn_(test) ? { per: DEP.perPerson, hours: DEP.refundHours, hold: DEP.holdMins } : null; }
function depAmount_(r) { return +(String(r.deposit || '').split(':')[1] || 0); }
function depState_(r) { return String(r.deposit || '').split(':')[0]; }
// an unpaid booking keeps its table only until the hold runs out
function holding_(r) { return r.status === 'pending' && +r.held > Date.now(); }

function whop_(method, path, body, idem) {
  var base = depProp_('DEPOSIT_ON') === 'test' ? 'https://sandbox-api.whop.com/api/v1' : 'https://api.whop.com/api/v1';
  var h = { Authorization: 'Bearer ' + depProp_('WHOP_KEY'), 'Api-Version-Date': '2026-12-23' };
  if (idem) h['Idempotency-Key'] = idem;
  var o = { method: method, headers: h, muteHttpExceptions: true };
  if (body) { o.contentType = 'application/json'; o.payload = JSON.stringify(body); }
  var r = UrlFetchApp.fetch(base + path, o), code = r.getResponseCode();
  if (code < 200 || code > 299) throw new Error('Whop ' + code + ' ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText() || '{}');
}
function rowById_(id) { return rows_().filter(function (x) { return x.id === id; })[0] || null; }
function change_(id, fn) { // re-reads the row under a lock so two checks can't both act on it
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { var r = rowById_(id); if (!r) return null; var out = fn(r); if (out) { r.updated = nowLondon_().iso; writeRow_(r); SpreadsheetApp.flush(); } return out ? r : null; } finally { lock.releaseLock(); }
}

/* ---------- taking the payment ---------- */
function startPay_(b) {
  try {
    var amount = depAmount_(b), v = { account_id: depProp_('WHOP_ACCOUNT'), currency: 'gbp', billing_type: 'one_time', initial_price: amount,
      description: 'Deposit for ' + b.size + (+b.size === 1 ? ' guest' : ' guests') + ' at ' + CFG.name + ', ' + nice_(b.date, b.time) + '. It comes off your bill.' };
    v.override_tax_type = 'inclusive'; v.adaptive_pricing_enabled = false; // guests always pay exactly £10 each, in pounds, with no tax added on top
    if (depProp_('WHOP_PRODUCT')) v.product_id = depProp_('WHOP_PRODUCT');
    var c = whop_('post', '/checkout_configurations', { account_id: depProp_('WHOP_ACCOUNT'), mode: 'payment', variant: v, metadata: { booking: b.id }, payment_method_configuration: DEP.cards,
      redirect_url: CFG.site + '/book.html?dep=' + encodeURIComponent(b.id) + '&t=' + b.token }, 'dep-' + b.token);
    if (!c.purchase_url) throw new Error('no purchase_url');
    var url = /^https/.test(c.purchase_url) ? c.purchase_url : (depProp_('DEPOSIT_ON') === 'test' ? 'https://sandbox.whop.com' : 'https://whop.com') + c.purchase_url;
    change_(b.id, function (r) { r.coId = c.id; r.payUrl = url; return true; });
    return { ok: true, pay: url, id: b.id, t: b.token, amount: amount };
  } catch (e) {
    console.error(e);
    change_(b.id, function (r) { r.status = 'expired'; r.held = '0'; return true; }); // give the table back
    return { ok: false, error: 'pay', msg: 'We could not open the payment page just now. Please try again, or call us on ' + CFG.phone + '.' };
  }
}
function payAgain_(r) { return r.payUrl ? { ok: true, pay: r.payUrl, id: r.id, t: r.token, amount: depAmount_(r) } : { ok: false, error: 'busy', msg: 'We are still setting up your payment. Please try again in a moment.' }; }

function findPayment_(r) {
  var from = new Date(+r.held - (DEP.holdMins + 5) * 60000).toISOString();
  var res = whop_('get', '/payments?account_id=' + encodeURIComponent(depProp_('WHOP_ACCOUNT')) + '&status=paid&first=100&created_after=' + encodeURIComponent(from));
  return (res.data || []).filter(function (p) { return (p.metadata && p.metadata.booking === r.id) || (r.coId && p.checkout_configuration_id === r.coId); })[0] || null;
}
function settle_(r) { // returns 'confirmed', 'waiting', 'expired' or 'refunded'
  if (r.status !== 'pending') return r.status;
  var pay = findPayment_(r), result = 'waiting';
  if (!pay) {
    if (Date.now() > +r.held + DEP.keepChecking * 36e5) { change_(r.id, function (x) { if (x.status !== 'pending') return false; x.status = 'expired'; return true; }); return 'expired'; }
    return 'waiting';
  }
  var done = change_(r.id, function (x) {
    if (x.status !== 'pending') { result = x.status; return false; }
    x.payId = pay.id; x.deposit = 'paid:' + depAmount_(x);
    var busy = busy_(rows_(), x.date, x.id), s = toMins_(x.time), ids = x.tables.split('+');
    if (!free_(busy, ids, s, s + CFG.duration)) x.tables = allocate_(busy, +x.size, s); // paid after the hold ran out
    x.status = x.tables && dayStatus_(x.date, +x.size, true).open ? 'confirmed' : 'expired';
    result = x.status; return true;
  });
  if (!done) return result;
  if (result === 'confirmed') { guestEmail_(done); notify_(done, 'new'); return 'confirmed'; }
  refund_(done);
  try { MailApp.sendEmail({ to: done.email, subject: 'Your booking at ' + CFG.name, name: CFG.name, replyTo: CFG.notifyEmail,
    body: 'Hello ' + done.name + ',\n\nSorry, your payment reached us after your table was released and that time is now full, so you are not booked in. We are refunding your £' + depAmount_(done) + ' deposit.\n\nPlease pick another time at ' + CFG.site + '/book.html or call us on ' + CFG.phone + '.\n\n' + CFG.name }); } catch (e) { console.error(e); }
  return 'refunded';
}
function checkPaid_(d) { // the guest's page asks this after Whop sends them back
  var r = find_(d.id, d.t); if (!r) return { ok: false, error: 'notfound' };
  var s = settle_(r); r = rowById_(r.id);
  return { ok: true, state: s, id: r.id, when: nice_(r.date, r.time), size: r.size, amount: depAmount_(r), email: r.email, pay: s === 'waiting' && holding_(r) ? r.payUrl : '' };
}
function sweepDeposits() {
  if (!depProp_('WHOP_KEY')) return;
  var testing = depProp_('DEPOSIT_ON') === 'test';
  rows_().filter(function (r) { return (r.source === 'test') === testing; }).forEach(function (r) {
    try {
      if (r.status === 'pending') settle_(r);
      else if (depState_(r) === 'refund failed' && Date.now() > +r.held) refund_(r);
    } catch (e) { console.error(e); }
  });
}

/* ---------- giving it back ---------- */
function hoursLeft_(r) { var n = nowLondon_(); return (daysBetween_(n.date, r.date) * 1440 + toMins_(r.time) - n.mins) / 60; }
function refundable_(r) { return depState_(r) === 'paid' && hoursLeft_(r) >= DEP.refundHours; }
// Whop refunds out of the balance it has already released (about 4 days after a payment), so a refund can be turned down at first. Those are retried by sweepDeposits.
function refund_(r) {
  var first = depState_(r) === 'paid';
  if ((!first && depState_(r) !== 'refund failed') || !r.payId) return false;
  try {
    whop_('post', '/payments/' + encodeURIComponent(r.payId) + '/refund', {}, 'refund-' + r.payId + '-' + r.held); // new key for each try, or Whop would repeat its last answer
    change_(r.id, function (x) { x.deposit = 'refunded:' + depAmount_(x); return true; });
    return true;
  } catch (e) {
    console.error(e);
    if (/already.*refunded/i.test(e.message)) { change_(r.id, function (x) { x.deposit = 'refunded:' + depAmount_(x); return true; }); return true; }
    change_(r.id, function (x) { x.deposit = 'refund failed:' + depAmount_(x); x.held = String(Date.now() + DEP.retryHours * 36e5); return true; });
    if (first) try { MailApp.sendEmail({ to: DEP.alert, subject: 'Carlo Italia deposit refund waiting: ' + r.id, body: r.name + ' (' + r.email + ') is owed £' + depAmount_(r) + ' for booking ' + r.id + ', payment ' + r.payId + '. Whop would not refund it yet, so we will keep trying every ' + DEP.retryHours + ' hours. If the Whop balance is low, leave money in it or top it up. Whop said: ' + String(e.message || e).slice(0, 300) }); } catch (x) { console.error(x); }
    return false;
  }
}

/* Practice mode only: refunds the newest practice payment and prints Whop's reply. */
function testRefund() {
  if (depProp_('DEPOSIT_ON') !== 'test') throw new Error('Only runs in practice mode');
  var p = whop_('get', '/payments?account_id=' + encodeURIComponent(depProp_('WHOP_ACCOUNT')) + '&status=paid&first=1').data[0];
  console.log('Payment: ' + JSON.stringify({ id: p.id, status: p.status, sub: p.substatus, total: p.total, refundable: p.refundable, tax: p.tax_amount }));
  try { var r = whop_('post', '/payments/' + p.id + '/refund', {}); console.log('Refund worked: ' + r.status + ' ' + r.substatus + ' ' + r.refunded_amount); } catch (e) { console.log('Refund failed: ' + e.message); }
}

/* Run from the editor after adding WHOP_KEY and WHOP_ACCOUNT. Makes a £1 payment link and reads the payments list. Takes no money. */
function testWhop() {
  var c = whop_('post', '/checkout_configurations', { account_id: depProp_('WHOP_ACCOUNT'), mode: 'payment', metadata: { booking: 'TEST' }, payment_method_configuration: DEP.cards, redirect_url: CFG.site + '/book.html',
    variant: { account_id: depProp_('WHOP_ACCOUNT'), currency: 'gbp', billing_type: 'one_time', initial_price: 1, description: 'Test deposit' } });
  console.log('Payment link: ' + c.purchase_url);
  var p = whop_('get', '/payments?account_id=' + encodeURIComponent(depProp_('WHOP_ACCOUNT')) + '&status=paid&first=5');
  console.log('Payments list works, paid so far: ' + (p.data || []).length + (p.data && p.data[0] ? ', newest metadata: ' + JSON.stringify(p.data[0].metadata) : ''));
}
