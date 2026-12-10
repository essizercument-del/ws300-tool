// basit.html hesap çekirdeğinin testleri: /*CORE-BEGIN*/ … /*CORE-END*/ arası
// olduğu gibi çıkarılıp Node'da çalıştırılır. Çalıştırma: `npm test`
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'basit.html'), 'utf8');
const core = src.slice(src.indexOf('/*CORE-BEGIN*/'), src.indexOf('/*CORE-END*/'));
const ctx = vm.createContext({ Math, Number, Array, Object, Set, Float64Array, Int16Array, console });
vm.runInContext(core + ';this.api = { spectrum, velocityOf, bandRms, detrend, analyzeMeasurement, makeTestSignal, selfTest, qualityCheck, TEST_SCENARIOS, FAULT_KEYS, isoLimits, isoZone };', ctx);
const api = ctx.api;
const FS = 6510, N = 12826;
const sine = (f, aRms) => Float64Array.from({ length: N }, (_, i) => aRms*Math.SQRT2*Math.sin(2*Math.PI*f*i/FS));

test('Parseval: spektrum bant toplamı = zaman RMS', () => {
  const x = sine(123.4, 1).map((v, i) => v + 0.3*Math.SQRT2*Math.sin(2*Math.PI*1000.3*i/FS));
  const sp = api.spectrum(api.detrend(x), FS);
  assert.ok(Math.abs(api.bandRms(sp, 0, FS/2) - Math.sqrt(1.09)) < 1e-3);
});

test('g → mm/s: 25 Hz, 1 g RMS = 62,43 mm/s', () => {
  const v = api.bandRms(api.velocityOf(api.spectrum(sine(25, 1), FS)), 10, 1000);
  assert.ok(Math.abs(v - 9806.65/(2*Math.PI*25)) < 0.1, String(v));
});

test('ISO 20816-3 bölgeleri', () => {
  const L = api.isoLimits(55, 'rijit');
  assert.equal(api.isoZone(1.0, L), 'A'); assert.equal(api.isoZone(2.0, L), 'B');
  assert.equal(api.isoZone(4.0, L), 'C'); assert.equal(api.isoZone(5.0, L), 'D');
  assert.equal(api.isoLimits(0), null);
});

test('Öz-test: bütün arıza senaryoları doğru teşhis ediliyor', () => {
  for(const r of api.selfTest()) assert.ok(r.ok, `${r.name}: bulunan=${r.found} eksik=${r.missing} fazla=${r.extra}`);
});

test('Farklı devir/gürültü/taşıyıcıda yanlış ya da eksik teşhis yok', () => {
  const bad = [];
  for(const rpm of [1480, 980, 2950, 500]) for(const seed of [3, 11]) for(const carrierHz of [2000, 0]){
    const poles = rpm > 2000 ? 2 : rpm < 600 ? 12 : rpm < 1200 ? 6 : 4;
    for(const [name, sc] of Object.entries(api.TEST_SCENARIOS)){
      const c = { fs: FS, rpm, poles, kw: 55, foundation: 'rijit', bearing: '6313', carrierHz, axialAxis: 'Z' };
      const keys = [...new Set(api.analyzeMeasurement(api.makeTestSignal(name, { ...c, seed }), c).findings.map(f => f.key))];
      const miss = sc.expect.filter(k => !keys.includes(k));
      const extra = keys.filter(k => api.FAULT_KEYS.includes(k) && !sc.expect.includes(k) && !(sc.allow || []).includes(k));
      if(miss.length || extra.length) bad.push(`${rpm}rpm s${seed} c${carrierHz} ${name}: eksik=${miss} fazla=${extra}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('Duran makine (yalnızca gürültü): arıza bulgusu yok', () => {
  const rnd = (() => { let s = 7; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s/4294967296 - 0.5; }; })();
  const ax = { X: Float64Array.from({ length: N }, () => 0.01*rnd()), Y: Float64Array.from({ length: N }, () => 0.01*rnd()), Z: Float64Array.from({ length: N }, () => 0.01*rnd()) };
  const r = api.analyzeMeasurement(ax, { fs: FS, rpm: 1480, poles: 4, kw: 55, bearing: '6313', carrierHz: 2000, axialAxis: 'Z' });
  assert.equal(r.findings.filter(f => api.FAULT_KEYS.includes(f.key)).map(f => f.key).join(','), '');
  assert.equal(r.verdict, 'iyi');
});

test('Kalite kontrolü: doyum ve sinyal yok', () => {
  const flat = new Int16Array(N), clip = Int16Array.from({ length: N }, (_, i) => i % 100 === 0 ? 32767 : (i % 7) * 50);
  const issues = api.qualityCheck({ X: flat, Y: clip });
  assert.ok(issues.some(s => s.startsWith('X:')) && issues.some(s => s.includes('doyum')));
});
