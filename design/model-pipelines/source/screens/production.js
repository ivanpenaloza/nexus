// Logic of one screen: its state, and the values that its HTML reads as {{ name }}
class Component extends DCLogic {
  constructor(props) { super(props); this.state = { live: 2, asks: false, way: 'day', tries: 0, tell: true, again: false, customer: 'C-1042' }; }
  renderVals() {
    const s = this.state, G = {"auc":{"1":{"1":0.782,"2":0.795,"3":0.787},"2":{"1":0.792,"2":0.8,"3":0.796,"4":0.79,"5":0.791,"6":0.794,"7":0.791,"8":0.803},"3":{"6":0.796,"7":0.792,"8":0.808}},"ks":{"1":{"1":0.432,"2":0.454,"3":0.448},"2":{"1":0.448,"2":0.459,"3":0.459,"4":0.452,"5":0.449,"6":0.444,"7":0.445,"8":0.454},"3":{"6":0.453,"7":0.448,"8":0.474}},"shift":{"2":{"months":"July 2025 to November 2025","records":5000,"shift":{"credit_limit":0.0016,"card_use":0.0698,"payment_ratio":0.0276,"late_payments_6m":0.0007,"bureau_score":0.0027,"months_as_customer":0.0021,"monthly_income":0.0038,"cash_advances_3m":0.0003,"enquiries_6m":0.0001}},"3":{"months":"January 2026 to May 2026","records":12000,"shift":{"credit_limit":0.0016,"card_use":0.0108,"payment_ratio":0.0078,"late_payments_6m":0.0002,"bureau_score":0.001,"months_as_customer":0.0013,"monthly_income":0.0019,"cash_advances_3m":0.0001,"enquiries_6m":0.0001}}}}, set = (x) => this.setState(x);
    const pct = (v) => (v * 100).toFixed(1) + '%', X = (m) => 20 + (m - 1) * 74, Y = (v) => +((0.82 - v) * 2750).toFixed(1);
    const on = (is) => ({ pressed: is ? 'true' : 'false', fill: is ? '#003746' : '#FFFFFF', ink: is ? '#FFFFFF' : '#003746', edge: is ? '#003746' : '#BCD3DA' });
    const INK = { 1: '#00805A', 2: '#257DE0', 3: '#C2500B' };
    const other = s.live === 2 ? 3 : 2, shift = G.shift[s.live], last = Object.entries(shift.shift).sort((a, b) => b[1] - a[1]);
    return {
      live: s.live, other, name: 'Version ' + s.live, auc: pct(G.auc[s.live][8]), ks: pct(G.ks[s.live][8]), learned: shift.months, records: shift.records.toLocaleString('en-US'),
      swap: s.live === 2 ? 'Put version 3 in production' : 'Go back to version 2', isAsking: s.asks, isCalm: !s.asks, ask: () => set({ asks: true }), cancel: () => set({ asks: false }), yes: () => set({ live: other, asks: false, tries: 0 }),
      question: s.live === 2 ? 'Put version 3 in production? From now on it gives the scores.' : 'Go back to version 2? From now on it gives the scores.',
      lines: Object.entries(G.auc).map(([v, m]) => ({ key: v, name: 'Version ' + v, ink: INK[v], line: Object.entries(m).map(([k, a], i) => (i ? 'L' : 'M') + X(+k) + ' ' + Y(a)).join(''), dots: Object.entries(m).map(([k, a]) => 'M' + X(+k) + ' ' + Y(a) + 'h.01').join('') })),
      limit: 'M0 ' + Y(0.75) + 'H560',
      changes: last.map(([k, v]) => ({ key: k, name: k, value: v.toFixed(3), width: Math.max(0.6, (v / 0.12) * 100).toFixed(1) + '%' })),
      ways: [['day', 'Every day'], ['ask', 'One customer, with the API']].map(([id, name]) => ({ key: id, name, go: () => set({ way: id }), ...on(s.way === id) })), isDay: s.way === 'day', isApi: s.way === 'ask',
      customer: s.customer, setCustomer: (e) => set({ customer: e.target.value, tries: 0 }), tryIt: () => set({ tries: s.tries + 1 }), isAnswer: s.tries > 0,
      request: 'POST /models/card-default/score\n{ "customer": "' + s.customer + '" }', answer: '{\n  "customer": "' + s.customer + '",\n  "probability": 0.07,\n  "version": ' + s.live + '\n}',
      tell: { go: () => set({ tell: !s.tell }), ...on(s.tell) }, again: { go: () => set({ again: !s.again }), ...on(s.again) },
    };
  }
}
