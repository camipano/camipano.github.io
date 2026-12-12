// camiler.mjs testleri — şema doğrulama.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { camilerOku, ibanGecerliMi } from '../camiler.mjs';

const cami = (ek = {}) => ({
  camiId: 'ornek-cami', adTr: 'Örnek Cami', adFr: 'Mosquée Exemple', ilce: '12345', ilceAdi: 'ORNEK', slug: 'ornek',
  saatDilimi: 'Europe/Brussels', konum: { enlem: 50.1, boylam: 5.2 }, cumaSaati: '', ...ek,
});
const dosya = (camiler, surum = 1) => JSON.stringify({ surum, camiler });

test('depodaki camiler.json geçerlidir ve referans camiyi içerir', () => {
  const liste = camilerOku(readFileSync(new URL('../../../camiler.json', import.meta.url), 'utf8'));
  // ikinci cami eklenince bozulmaz: uzunluk değil, referans caminin varlığı denetlenir
  const referans = liste.find((c) => c.camiId === 'ulucamii-marche');
  assert.ok(referans, 'referans cami ulucamii-marche camiler.json içinde olmalı');
  assert.equal(referans.ilce, '11890');
  assert.equal(referans.slug, 'mfamenne');
});

test('geçerli giriş okunur; cumaSaati dolu olabilir', () => {
  const l = camilerOku(dosya([cami(), cami({ camiId: 'baska-cami', cumaSaati: '13:05' })]));
  assert.equal(l.length, 2);
  assert.equal(l[1].cumaSaati, '13:05');
  assert.deepEqual(camilerOku(dosya([])), []);
});

test('bozuk JSON, yanlış sürüm ve dizi olmayan camiler hata verir', () => {
  assert.throws(() => camilerOku('{bozuk'), /bozuk/);
  assert.throws(() => camilerOku(dosya([cami()], 2)), /surum/);
  assert.throws(() => camilerOku('{"camiler":[]}'), /surum/);
  assert.throws(() => camilerOku('null'), /surum/);
  assert.throws(() => camilerOku('{"surum":1,"camiler":{}}'), /dizi/);
});

test('yinelenen camiId hata verir', () => {
  assert.throws(() => camilerOku(dosya([cami(), cami({ adTr: 'Başka' })])), /yinelenen camiId \(ornek-cami\)/);
});

test('alan kuralları: camiId, ilce, slug, saatDilimi, cumaSaati, konum', () => {
  for (const kotu of [
    { camiId: 'Ab' }, { camiId: 'ab' }, { camiId: '-abc' }, { camiId: 'ABC-def' }, { camiId: 'a'.repeat(41) },
    { ilce: '' }, { ilce: '1234567' }, { ilce: '12a45' }, { ilce: 11890 },
    { slug: '' }, { slug: 'Büyük' }, { slug: 'a b' }, { slug: 'a'.repeat(61) },
    { saatDilimi: 'Europe/Paris' }, { saatDilimi: undefined },
    { cumaSaati: '25:00' }, { cumaSaati: '1:05' }, { cumaSaati: undefined },
    { konum: undefined }, { konum: { enlem: '50', boylam: 5 } },
    { adTr: '' }, { adFr: undefined }, { ilceAdi: ' ' },
  ]) {
    assert.throws(() => camilerOku(dosya([cami(kotu)])), Error, JSON.stringify(kotu));
  }
  // sınırlar kabul edilir
  assert.doesNotThrow(() => camilerOku(dosya([cami({ camiId: 'abc' }), cami({ camiId: 'a' + 'b'.repeat(39) }), cami({ camiId: 'c' + '1'.repeat(2), ilce: '1' }), cami({ camiId: 'x-y-z', ilce: '123456' })])));
});

test('cami nesnesi olmayan eleman hata verir', () => {
  assert.throws(() => camilerOku(dosya([null])), /nesne değil/);
  assert.throws(() => camilerOku(dosya(['x'])), /nesne değil/);
});

test('kampanyalar: isteğe bağlı izinli dizi; tanınmayan ya da yinelenen kampanya hata verir', () => {
  const [c] = camilerOku(dosya([cami({ kampanyalar: ['tdv-yurtdisi'] })]));
  assert.deepEqual(c.kampanyalar, ['tdv-yurtdisi']);
  const [bos] = camilerOku(dosya([cami({ kampanyalar: [] })]));
  assert.equal(bos.kampanyalar, undefined);
  assert.throws(() => camilerOku(dosya([cami({ kampanyalar: 'tdv-yurtdisi' })])), /kampanyalar dizi/);
  assert.throws(() => camilerOku(dosya([cami({ kampanyalar: ['bilinmeyen'] })])), /tanınmayan kampanya/);
  assert.throws(() => camilerOku(dosya([cami({ kampanyalar: ['tdv-yurtdisi', 'tdv-yurtdisi'] })])), /yinelenen kampanya/);
});

test('bagis: geçerli IBAN (Mod-97) ve güvenli QR kabul edilir; hatalı IBAN veya güvensiz QR reddedilir', () => {
  assert.equal(ibanGecerliMi('BE68 5390 0754 7034'), true);
  assert.equal(ibanGecerliMi('BE69 5390 0754 7034'), false);
  const qr = '<svg viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/></svg>';
  const [c] = camilerOku(dosya([cami({ bagis: { iban: 'BE68 5390 0754 7034', hesapAdi: 'Ornek Cami ASBL', qr } })]));
  assert.equal(c.bagis.iban, 'BE68 5390 0754 7034');
  assert.equal(c.bagis.bic, '');
  assert.equal(c.bagis.banka, '');
  assert.throws(() => camilerOku(dosya([cami({ bagis: { iban: 'BE00 0000 0000 0000', hesapAdi: 'X', qr } })])), /bagis\.iban/);
  assert.throws(() => camilerOku(dosya([cami({ bagis: { iban: 'BE68 5390 0754 7034', hesapAdi: '', qr } })])), /bagis\.hesapAdi/);
  assert.throws(() => camilerOku(dosya([cami({ bagis: { iban: 'BE68 5390 0754 7034', hesapAdi: 'X', qr: '<svg onload="x()"></svg>' } })])), /bagis\.qr/);
});
