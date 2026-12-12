// Platform ekran sayfası yerleştirme: sitenin derlediği ekran paketi → cami başına sayfa.
// Akış: paket, şablonlar (cami listesinden bağımsız) ve cami listesi doğrulanır, her şey bellekte üretilir, yol çatışmaları
// denetlenir, SONRA yazılır (bozuk girdide kök hiç değişmez).
// Yazdığı yerler yalnız: ekran/{ekran.js,ekran.css,butce.json,fonts/*} ve her (referans olmayan) cami için
// c/<camiId>/{index.html,sw.js,icerik.json,akis.json,bilgi.json}. Paketin vakitler.json'u KOPYALANMAZ (Ulu Camii'nindir).
// Ulu Camii verisi cami sayfalarına sızmaz: duyurular boşaltılır, bilgi.json'dan yalnız camiden bağımsız dinî günler
// alınır (IBAN, iletişim, karekod, vaaz atılır), sayfa kimliği caminin kendisinden gelir.
//
// CLI: node arac/ekran/yerlestir.mjs --paket <dizin> [--kok <dizin = .>]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { camilerOku } from '../vakit/camiler.mjs';

/** Sayfası dernek sitesinde (ulucamii.be/ekran/) kalan cami: bu depoya yerleştirilmez. */
export const REFERANS_CAMILER = ['ulucamii-marche'];

/** Değişen yolların listesi: yayın adımı yalnız bu satırları ekler (c/ altında, git'e girmez). */
const YAZILAN_DOSYA = '.ekran-yazilan';
const YER_TUTUCU = '@@EKRAN_SURUM@@';
const SURUM = /^[0-9a-f]{16}$/;
/** Yayın adımındaki yol süzgeciyle uyumlu: harf/rakam başlar, `..` içermez. */
const FONT_ADI = /^[A-Za-z0-9](?!.*\.\.)[A-Za-z0-9._-]*$/;
const AFIS_ADI = /^[A-Za-z0-9](?!.*\.\.)[A-Za-z0-9._-]*\.svg$/;
const GORSEL_ADI = /^[A-Za-z0-9](?!.*\.\.)[A-Za-z0-9._-]*\.webp$/;
const VAKIF_SIMGELER = new Set(['yurtdisi', 'kuyu', 'kurban', 'bdv']);
const IZINLI_VAKIF_ALANLAR = new Set(['tdv.org', 'www.tdv.org', 'bagis.tdv.org', 'diyanet.be', 'www.diyanet.be', 'bagis.diyanet.be']);
const KAMPANYA_TANIMLARI = {
  'tdv-yurtdisi': {
    id: 'kampanya-tdv-yurtdisi',
    afis: 'tdv-yurtdisi.svg',
    baslangic: '2026-01-01',
    son: '2027-12-31',
    gorselOran: 1080 / 1620,
    hedef: [],
    tr: { baslik: 'TDV Yurt Dışı Hizmetleri', metin: 'Su kuyusu, kurban ve insani yardım · Bilgi' },
    fr: { baslik: 'TDV · Actions humanitaires', metin: 'Puits d’eau, sacrifice et aide · Infos' },
  },
};
/** Şablonun #ekran-veri anahtarları: sayfa verisi bunlardan yeniden kurulur (ilce şablonda olmayabilir: eski iskelet). */
const VERI_ANAHTARLARI = ['cami', 'vakit', 'gps', 'cumaSaati', 'ilce'];
/** Şablon sınaması için uydurma geçerli cami: cami listesi boş ya da yalnız referans olsa da şablonlar doğrulanır. */
const SINAMA_CAMISI = {
  camiId: 'sinama-cami', adTr: 'Sınama Camii', adFr: 'Mosquée de sinama', ilce: '1', ilceAdi: 'SINAMA', slug: 'sinama',
  saatDilimi: 'Europe/Brussels', konum: { enlem: 0, boylam: 0 }, cumaSaati: '',
};

const nesne = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

function jsonOku(govde, ad) {
  try { return JSON.parse(govde); } catch (e) { throw new Error(`${ad} bozuk: ${e.message}`); }
}

// ------------------------------------------------------------------ sayfa

const KACIS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const htmlKacis = (s) => s.replace(/[&<>"']/g, (c) => KACIS[c]);

const TITLE = /<title>[\s\S]*?<\/title>/g;
const VERI = /(<script\b[^>]*\bid="ekran-veri"[^>]*>)([\s\S]*?)(<\/script>)/g;
const LOGO = /<img\b[^>]*\bclass="logo\b[^"]*"[^>]*>/g;
const NOINDEX = /<meta\b[^>]*\bname="robots"[^>]*noindex[^>]*>/g;
const CSS_BAGI = /\bhref="\/ekran\/ekran\.css"/g;
const JS_BAGI = /\bsrc="\/ekran\/ekran\.js"/g;

/** İşaretçi tam `beklenen` kez bulunmalı; yoksa hangisi olduğu yazılı Error. */
function isaretciDene(html, desen, ad, beklenen = 1) {
  const n = [...html.matchAll(desen)].length;
  if (n !== beklenen) throw new Error(`sayfa işaretçisi ${beklenen} kez bulunmalı, ${n} kez bulundu: ${ad}`);
}

/** Tek cami kaydını camiler.json şemasıyla doğrular (aynı kurallar, tek kaynak). */
function camiDogrula(cami) {
  return camilerOku(JSON.stringify({ surum: 1, camiler: [cami] }))[0];
}

/** Sitenin ekran iskeletinden bir caminin sayfasını üretir: başlık, #ekran-veri, logolar. */
export function sayfaUret(indexHtml, cami) {
  if (typeof indexHtml !== 'string') throw new Error('index.html metin olmalı');
  const c = camiDogrula(cami);
  isaretciDene(indexHtml, TITLE, '<title>');
  isaretciDene(indexHtml, VERI, '#ekran-veri');
  isaretciDene(indexHtml, LOGO, 'logo <img class="logo …">', 2);
  isaretciDene(indexHtml, NOINDEX, 'noindex (robots)');
  isaretciDene(indexHtml, CSS_BAGI, '/ekran/ekran.css bağlantısı');
  isaretciDene(indexHtml, JS_BAGI, '/ekran/ekran.js bağlantısı');
  const sablon = jsonOku([...indexHtml.matchAll(VERI)][0][2], '#ekran-veri');
  if (!nesne(sablon) || !nesne(sablon.vakit)) throw new Error('#ekran-veri: vakit sözlüğü yok');
  // Veri sıfırdan kurulur: tanınmayan şablon anahtarı sessizce düşmesin (sitenin yeni alanı fark edilsin).
  for (const k of Object.keys(sablon)) {
    if (!VERI_ANAHTARLARI.includes(k)) throw new Error(`#ekran-veri: tanınmayan anahtar "${k}" (sayfaya taşınmaz; önce yerlestir.mjs güncellenmeli)`);
  }

  const veri = {
    cami: { tr: c.adTr, fr: c.adFr.trim() === '' ? c.adTr : c.adFr },
    vakit: sablon.vakit,
    gps: { enlem: c.konum.enlem, boylam: c.konum.boylam },
    cumaSaati: c.cumaSaati,
    ilce: c.ilce,
  };
  // Değiştirme işlevleri: addaki `$&`, `$1` gibi desenler yorumlanmasın. Başlık EN SON yazılır (kaçışlıdır, yine de).
  const json = JSON.stringify(veri).replace(/</g, '\\u003c');
  return indexHtml
    .replace(LOGO, () => '')
    .replace(VERI, (_t, ac, _g, kapa) => ac + json + kapa)
    .replace(TITLE, () => `<title>${htmlKacis(c.adTr)} · Ekran</title>`);
}

// ------------------------------------------------------------------ veri akışları

const DINI_TURLER = new Set(['kandil', 'bayram', 'gun']);
const TARIH_ISO = /^\d{4}-\d{2}-\d{2}$/;

const qrSvgGuvenliMi = (s) =>
  typeof s === 'string' && s.length < 200_000 && /^<svg[\s>]/.test(s) && /<\/svg>\s*$/.test(s)
  && !/<\s*(script|foreignObject|iframe|image|use|a)\b/i.test(s) && !/\son\w+\s*=/i.test(s) && !/(href|xlink)/i.test(s);

const afisSvgGuvenliMi = (s) =>
  typeof s === 'string' && s.length > 0 && s.length < 500_000 && /^<svg[\s>]/.test(s.trimStart()) && /<\/svg>\s*$/.test(s)
  && !/<\s*(script|foreignObject|iframe|image|a)\b/i.test(s) && !/\son\w+\s*=/i.test(s)
  && !/(?:xlink:)?href\s*=\s*["']\s*(?!#)/i.test(s) && !/javascript:|data:/i.test(s) && !/url\(\s*['"]?\s*(?!#)/i.test(s);

const webpGuvenliMi = (b) =>
  Buffer.isBuffer(b) && b.length >= 16 && b.length <= 500_000
  && b.subarray(0, 4).toString('ascii') === 'RIFF'
  && b.subarray(8, 12).toString('ascii') === 'WEBP';

/** Beyaz listeyle Diyanet/TDV/BDV hayır hizmetlerini doğrular; yabancı/camiye özgü alan adları reddedilir. */
function vakifHizmetleriTemizle(liste, ad) {
  if (!Array.isArray(liste)) throw new Error(`${ad}: vakifHizmetleri dizi olmalı`);
  return liste.map((v, i) => {
    if (!nesne(v)) throw new Error(`${ad}: vakifHizmetleri[${i}] nesne olmalı`);
    if (typeof v.id !== 'string' || v.id.trim() === '') throw new Error(`${ad}: vakifHizmetleri[${i}].id geçersiz`);
    if (!VAKIF_SIMGELER.has(v.simge)) throw new Error(`${ad}: vakifHizmetleri[${i}].simge geçersiz`);
    if (!nesne(v.ad) || typeof v.ad.tr !== 'string' || typeof v.ad.fr !== 'string') throw new Error(`${ad}: vakifHizmetleri[${i}].ad geçersiz`);
    if (!nesne(v.aciklama) || typeof v.aciklama.tr !== 'string' || typeof v.aciklama.fr !== 'string') throw new Error(`${ad}: vakifHizmetleri[${i}].aciklama geçersiz`);
    if (typeof v.alan !== 'string' || v.alan.trim() === '') throw new Error(`${ad}: vakifHizmetleri[${i}].alan geçersiz`);
    let u;
    try { u = new URL(v.adres); } catch { throw new Error(`${ad}: vakifHizmetleri[${i}].adres geçersiz`); }
    if (u.protocol !== 'https:' || !IZINLI_VAKIF_ALANLAR.has(u.hostname.toLowerCase())) {
      throw new Error(`${ad}: vakifHizmetleri[${i}].adres izinli Diyanet/TDV alanında değil (${u.hostname})`);
    }
    if (!qrSvgGuvenliMi(v.qr)) throw new Error(`${ad}: vakifHizmetleri[${i}].qr güvensiz`);
    return {
      id: v.id,
      simge: v.simge,
      ad: { tr: v.ad.tr, fr: v.ad.fr },
      aciklama: { tr: v.aciklama.tr, fr: v.aciklama.fr },
      alan: v.alan,
      adres: v.adres,
      qr: v.qr,
    };
  });
}

function kampanyaDuyurulariKur(kampanyalar, afisOzetleri) {
  if (!Array.isArray(kampanyalar) || kampanyalar.length === 0) return [];
  return kampanyalar.map((k) => {
    const t = KAMPANYA_TANIMLARI[k];
    if (!t) throw new Error(`akis.json: tanınmayan kampanya (${String(k)})`);
    const ozet = afisOzetleri && afisOzetleri[t.afis];
    return {
      id: t.id,
      baslangic: t.baslangic,
      son: t.son,
      gorsel: ozet ? `/ekran/afis/${t.afis}?v=${ozet}` : `/ekran/afis/${t.afis}`,
      gorselOran: t.gorselOran,
      hedef: t.hedef.slice(),
      tr: { baslik: t.tr.baslik, metin: t.tr.metin },
      fr: { baslik: t.fr.baslik, metin: t.fr.metin },
    };
  });
}

/** Beyaz listeyle dinî gün girdisini doğrular ve yalnız izinli alanları kopyalar (Ulu Camii'ye özgü alan sızamaz). */
function diniGunleriTemizle(liste, ad, { hicriZorunlu = false } = {}) {
  if (!Array.isArray(liste)) throw new Error(`${ad}: diniGunler dizi olmalı`);
  return liste.map((d, i) => {
    if (!nesne(d)) throw new Error(`${ad}: diniGunler[${i}] nesne olmalı`);
    if (typeof d.tarih !== 'string' || !TARIH_ISO.test(d.tarih)) throw new Error(`${ad}: diniGunler[${i}].tarih geçersiz`);
    if (d.bitis !== undefined && (typeof d.bitis !== 'string' || !TARIH_ISO.test(d.bitis))) throw new Error(`${ad}: diniGunler[${i}].bitis geçersiz`);
    if (!DINI_TURLER.has(d.tur)) throw new Error(`${ad}: diniGunler[${i}].tur geçersiz`);
    if (!nesne(d.ad) || typeof d.ad.tr !== 'string' || typeof d.ad.fr !== 'string') throw new Error(`${ad}: diniGunler[${i}].ad geçersiz`);
    if (hicriZorunlu && (typeof d.hicri !== 'string' || d.hicri === '')) throw new Error(`${ad}: diniGunler[${i}].hicri geçersiz`);
    if (d.hicri !== undefined && typeof d.hicri !== 'string') throw new Error(`${ad}: diniGunler[${i}].hicri metin olmalı`);
    const o = { tarih: d.tarih };
    if (d.bitis !== undefined) o.bitis = d.bitis;
    if (d.hicri !== undefined) o.hicri = d.hicri;
    o.tur = d.tur;
    o.ad = { tr: d.ad.tr, fr: d.ad.fr };
    return o;
  });
}

/** Sitenin akis.json'undan caminin akışı: `ayar` ve varsa `diniGunler` siteden, `duyurular` varsayılan olarak boş
 *  (Ulu Camii duyurusu asla sızmaz); caminin `kampanyalar` listesi doluysa yalnız izinli resmî Diyanet/TDV afiş
 *  duyuruları eklenir. Eski dosyanın ayarı + dinî günleri + duyuruları aynıysa eski metin aynen döner. */
export function akisUret(siteAkis, eski, { kampanyalar = [], afisOzetleri = {} } = {}) {
  const site = jsonOku(siteAkis, 'akis.json');
  if (!nesne(site)) throw new Error('akis.json: nesne bekleniyor');
  if (!nesne(site.ayar) || !nesne(site.ayar.slayt)) throw new Error('akis.json: ayar.slayt yok');
  if (!Array.isArray(site.duyurular)) throw new Error('akis.json: duyurular dizi olmalı');
  const diniGunler = site.diniGunler === undefined ? undefined : diniGunleriTemizle(site.diniGunler, 'akis.json');
  const duyurular = kampanyaDuyurulariKur(kampanyalar, afisOzetleri);
  if (typeof eski === 'string') {
    try {
      const e = JSON.parse(eski);
      if (
        nesne(e)
        && Array.isArray(e.duyurular)
        && isDeepStrictEqual(e.duyurular, duyurular)
        && isDeepStrictEqual(e.ayar, site.ayar)
        && isDeepStrictEqual(e.diniGunler, diniGunler)
      ) return eski;
    } catch { /* bozuk eski dosya: yeniden üretilir */ }
  }
  return JSON.stringify({
    ...(typeof site.derleme === 'string' ? { derleme: site.derleme } : {}),
    ayar: site.ayar,
    duyurular,
    ...(diniGunler !== undefined ? { diniGunler } : {}),
  });
}

/** Sitenin bilgi.json'undan platform camisi bilgi akışı: camiden bağımsız `diniGunler` ve (varsa) beyaz listeli resmî
 *  Diyanet/TDV `vakifHizmetleri` korunur; Ulu Camii'ye özgü bütün alanlar (`iletisim`, `bagis`/IBAN, `karekodlar`, `vaaz`)
 *  sıfırlanır. Caminin camiler.json'da kendi doğrulanmış `bagis` kaydı varsa (ve Ulu Camii IBAN'ı değilse) yalnız o yazılır. */
export function bilgiUret(siteBilgi, eski, { bagis = null } = {}) {
  const site = jsonOku(siteBilgi, 'bilgi.json');
  if (!nesne(site)) throw new Error('bilgi.json: nesne bekleniyor');
  const diniGunler = diniGunleriTemizle(site.diniGunler, 'bilgi.json', { hicriZorunlu: true });
  const vakifHizmetleri = site.vakifHizmetleri === undefined ? undefined : vakifHizmetleriTemizle(site.vakifHizmetleri, 'bilgi.json');
  let camiBagis = null;
  if (bagis !== null && bagis !== undefined) {
    if (!nesne(bagis) || typeof bagis.iban !== 'string' || typeof bagis.hesapAdi !== 'string' || !qrSvgGuvenliMi(bagis.qr)) {
      throw new Error('bilgi.json: cami bagis kaydı geçersiz');
    }
    const siteIban = nesne(site.bagis) && typeof site.bagis.iban === 'string' ? site.bagis.iban.replace(/\s+/g, '').toUpperCase() : '';
    const camiIban = bagis.iban.replace(/\s+/g, '').toUpperCase();
    if (siteIban && camiIban === siteIban) throw new Error('bilgi.json: platform camisi referans caminin IBAN bilgisini kullanamaz');
    camiBagis = {
      iban: bagis.iban,
      bic: typeof bagis.bic === 'string' ? bagis.bic : '',
      banka: typeof bagis.banka === 'string' ? bagis.banka : '',
      hesapAdi: bagis.hesapAdi,
      qr: bagis.qr,
    };
  }
  if (typeof eski === 'string') {
    try {
      const e = JSON.parse(eski);
      if (
        nesne(e)
        && e.iletisim === null
        && isDeepStrictEqual(e.bagis, camiBagis)
        && Array.isArray(e.karekodlar)
        && e.karekodlar.length === 0
        && e.vaaz === null
        && isDeepStrictEqual(e.diniGunler, diniGunler)
        && isDeepStrictEqual(e.vakifHizmetleri, vakifHizmetleri)
      ) return eski;
    } catch { /* bozuk eski dosya: yeniden üretilir */ }
  }
  return JSON.stringify({
    ...(typeof site.derleme === 'string' ? { derleme: site.derleme } : {}),
    iletisim: null,
    bagis: camiBagis,
    karekodlar: [],
    vaaz: null,
    diniGunler,
    ...(vakifHizmetleri !== undefined ? { vakifHizmetleri } : {}),
  });
}

/** Sitenin icerik.json'u: `derleme` dışında eskisiyle aynıysa eski metin aynen (150 KB × cami şişmesin), yoksa site metni. */
export function icerikUret(siteIcerik, eski) {
  const site = jsonOku(siteIcerik, 'icerik.json');
  if (!nesne(site)) throw new Error('icerik.json: nesne bekleniyor');
  for (const alan of ['ayetler', 'hadisler']) if (!Array.isArray(site[alan])) throw new Error(`icerik.json: ${alan} dizi olmalı`);
  for (const alan of ['dualar', 'kartlar']) if (site[alan] !== undefined && !Array.isArray(site[alan])) throw new Error(`icerik.json: ${alan} dizi olmalı`);
  if (typeof eski === 'string') {
    try {
      const e = JSON.parse(eski);
      const { derleme: _a, ...eskiGovde } = nesne(e) ? e : {};
      const { derleme: _b, ...siteGovde } = site;
      if (nesne(e) && isDeepStrictEqual(eskiGovde, siteGovde)) return eski;
    } catch { /* bozuk eski dosya: site metni yazılır */ }
  }
  return siteIcerik;
}

// ------------------------------------------------------------------ sürüm ve service worker

/** [ad, bayt] çiftlerinden 16 haneli onaltılık SHA-256 özeti. Sitenin ekran damgasıyla aynı kural
 *  (scripts/ekran-damga.mjs → ekranDamgasi): ada göre sıralanır; ad ve bayt uzunluğu da özete girer. */
export function surumHesapla(dosyalar) {
  const ozet = createHash('sha256');
  for (const [ad, icerik] of [...dosyalar].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const bayt = Buffer.from(icerik);
    ozet.update(`${ad}\0${bayt.length}\0`);
    ozet.update(bayt);
  }
  return ozet.digest('hex').slice(0, 16);
}

/** SW şablonundaki yer tutucuyu (tam bir kez) caminin sürümüyle değiştirir. */
export function swUret(swJs, surum) {
  if (typeof surum !== 'string' || !SURUM.test(surum)) throw new Error(`sw.js sürümü 16 küçük onaltılık hane olmalı (${String(surum)})`);
  const n = String(swJs).split(YER_TUTUCU).length - 1;
  if (n !== 1) throw new Error(`sw.js: ${YER_TUTUCU} tam bir kez bulunmalı, ${n} kez bulundu`);
  return swJs.replace(YER_TUTUCU, () => surum);
}

// ------------------------------------------------------------------ paket

function paketOku(paket) {
  if (typeof paket !== 'string' || !existsSync(paket) || !statSync(paket).isDirectory()) throw new Error('paket dizini yok');
  const dosya = (ad) => {
    const y = join(paket, ad);
    if (!existsSync(y) || !statSync(y).isFile()) throw new Error(`paket eksik: ${ad}`);
    const b = readFileSync(y);
    if (b.length === 0) throw new Error(`paket dosyası boş: ${ad}`);
    return b;
  };
  const butce = dosya('butce.json');
  if (!nesne(jsonOku(butce.toString('utf8'), 'butce.json'))) throw new Error('butce.json: nesne bekleniyor');
  const fontDizin = join(paket, 'fonts');
  if (!existsSync(fontDizin) || !statSync(fontDizin).isDirectory()) throw new Error('paket eksik: fonts/');
  const fontlar = readdirSync(fontDizin, { withFileTypes: true }).map((e) => {
    if (!e.isFile()) throw new Error(`fonts/ içinde dosya olmayan girdi: ${e.name}`);
    if (!FONT_ADI.test(e.name)) throw new Error(`fonts/ içinde güvensiz dosya adı: ${e.name}`);
    return [e.name, readFileSync(join(fontDizin, e.name))];
  }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (fontlar.length === 0) throw new Error('fonts/ boş');
  const afisDizin = join(paket, 'afis');
  let afisler = [];
  if (existsSync(afisDizin)) {
    if (!statSync(afisDizin).isDirectory()) throw new Error('paket: afis dizin olmalı');
    afisler = readdirSync(afisDizin, { withFileTypes: true }).map((e) => {
      if (!e.isFile()) throw new Error(`afis/ içinde dosya olmayan girdi: ${e.name}`);
      if (!AFIS_ADI.test(e.name)) throw new Error(`afis/ içinde güvensiz dosya adı: ${e.name}`);
      const b = readFileSync(join(afisDizin, e.name));
      if (!afisSvgGuvenliMi(b.toString('utf8'))) throw new Error(`afis/ içinde güvensiz SVG: ${e.name}`);
      return [e.name, b];
    }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }
  const gorselDizin = join(paket, 'gorsel');
  let gorseller = [];
  if (existsSync(gorselDizin)) {
    if (!statSync(gorselDizin).isDirectory()) throw new Error('paket: gorsel dizin olmalı');
    gorseller = readdirSync(gorselDizin, { withFileTypes: true }).map((e) => {
      if (!e.isFile()) throw new Error(`gorsel/ içinde dosya olmayan girdi: ${e.name}`);
      if (!GORSEL_ADI.test(e.name)) throw new Error(`gorsel/ içinde güvensiz dosya adı: ${e.name}`);
      const b = readFileSync(join(gorselDizin, e.name));
      if (!webpGuvenliMi(b)) throw new Error(`gorsel/ içinde geçersiz WebP: ${e.name}`);
      return [e.name, b];
    }).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }
  return {
    index: dosya('index.html').toString('utf8'),
    ekranJs: dosya('ekran.js'),
    ekranCss: dosya('ekran.css'),
    sw: dosya('sw.js').toString('utf8'),
    akis: dosya('akis.json').toString('utf8'),
    icerik: dosya('icerik.json').toString('utf8'),
    bilgi: dosya('bilgi.json').toString('utf8'),
    butce,
    fontlar,
    afisler,
    gorseller,
  };
}

// ------------------------------------------------------------------ yerleştirme

const yolu = (kok, goreli) => join(kok, ...goreli.split('/'));
const sirali = (d) => [...d].sort();

/** Yazımdan önce yol çatışması denetimi: hedef var olan bir dizin olmamalı, üst yollarından hiçbiri dosya olmamalı
 *  (yoksa yazım yarıda kalır). `yol`: kök'e göre `/` ayraçlı yol. */
function yolCatismasiDene(kok, yol) {
  const parcalar = yol.split('/');
  let ust = '';
  for (const parca of parcalar.slice(0, -1)) {
    ust = ust === '' ? parca : `${ust}/${parca}`;
    const y = yolu(kok, ust);
    if (!existsSync(y)) break; // üstü olmayanın altı da yoktur
    if (!statSync(y).isDirectory()) throw new Error(`hedef yolun üst dizini dosya: ${ust} (${yol})`);
  }
  const y = yolu(kok, yol);
  if (existsSync(y) && statSync(y).isDirectory()) throw new Error(`hedef yol bir dizin: ${yol}`);
}

/** Paketi `kok` altına yerleştirir. Önce her şey doğrulanıp bellekte üretilir; hata olursa hiçbir şey yazılmaz.
 *  Dönüş: `yazilan` (değişen yollar), `silinen` (paketle gelmeyen eski yazı tipleri), `atlanan` (referans cami kimlikleri). */
export async function yerlestir({ paket, kok, camiler }) {
  const liste = camilerOku(JSON.stringify({ surum: 1, camiler }));
  if (typeof kok !== 'string' || !existsSync(kok) || !statSync(kok).isDirectory()) throw new Error('kök dizini yok');
  const p = paketOku(paket);
  swUret(p.sw, '0'.repeat(16)); // şablonu baştan sına: yer tutucu tam bir kez
  // Şablonlar cami listesinden bağımsız sınanır: liste boş ya da yalnız referans cami olsa da ortak ekran/ dosyaları
  // yazılacağı için bozuk paket yazıma varmamalı.
  sayfaUret(p.index, SINAMA_CAMISI);
  akisUret(p.akis, null);
  icerikUret(p.icerik, null);
  bilgiUret(p.bilgi, null);

  /** hedef yol → bayt (yalnız izin verilen yerler) */
  const hedefler = new Map([
    ['ekran/ekran.js', p.ekranJs],
    ['ekran/ekran.css', p.ekranCss],
    ['ekran/butce.json', p.butce],
  ]);
  const fontlar = p.fontlar.map(([ad, bayt]) => [`ekran/fonts/${ad}`, bayt]);
  for (const [yol, bayt] of fontlar) hedefler.set(yol, bayt);
  const gorseller = p.gorseller.map(([ad, bayt]) => [`ekran/gorsel/${ad}`, bayt]);
  for (const [yol, bayt] of gorseller) hedefler.set(yol, bayt);
  const afisOzetleri = {};
  for (const [ad, bayt] of p.afisler) {
    hedefler.set(`ekran/afis/${ad}`, bayt);
    afisOzetleri[ad] = createHash('sha256').update(bayt).digest('hex').slice(0, 8);
  }

  const atlanan = [];
  for (const c of liste) {
    if (REFERANS_CAMILER.includes(c.camiId)) { atlanan.push(c.camiId); continue; }
    for (const k of c.kampanyalar ?? []) {
      const afis = KAMPANYA_TANIMLARI[k]?.afis;
      if (afis && !afisOzetleri[afis]) throw new Error(`paket eksik: afis/${afis} (${c.camiId} kampanyası: ${k})`);
    }
    const dizin = `c/${c.camiId}`;
    const index = sayfaUret(p.index, c);
    // Cami sürümü: motor + yazı tipleri + paylaşılan görseller + SW şablonu + o caminin sayfası + kapsam yolu. Veri akışları girmez.
    const surum = surumHesapla([
      ['ekran/ekran.js', p.ekranJs], ['ekran/ekran.css', p.ekranCss], ...fontlar, ...gorseller,
      ['sw.js', p.sw], ['index.html', index], ['kapsam', `/${dizin}/`],
    ]);
    const eskiOku = (ad) => {
      const y = yolu(kok, `${dizin}/${ad}`);
      return existsSync(y) && statSync(y).isFile() ? readFileSync(y, 'utf8') : null;
    };
    hedefler.set(`${dizin}/index.html`, Buffer.from(index, 'utf8'));
    hedefler.set(`${dizin}/sw.js`, Buffer.from(swUret(p.sw, surum), 'utf8'));
    hedefler.set(`${dizin}/icerik.json`, Buffer.from(icerikUret(p.icerik, eskiOku('icerik.json')), 'utf8'));
    hedefler.set(`${dizin}/akis.json`, Buffer.from(akisUret(p.akis, eskiOku('akis.json'), { kampanyalar: c.kampanyalar ?? [], afisOzetleri }), 'utf8'));
    hedefler.set(`${dizin}/bilgi.json`, Buffer.from(bilgiUret(p.bilgi, eskiOku('bilgi.json'), { bagis: c.bagis ?? null }), 'utf8'));
  }

  // Değişenler (bayt farkı); eski yazı tipleri ve afişlerden paketle gelmeyenler silinecek.
  const yazilacak = [];
  for (const [yol, bayt] of hedefler) {
    const y = yolu(kok, yol);
    if (existsSync(y) && statSync(y).isFile() && readFileSync(y).equals(bayt)) continue;
    yazilacak.push([yol, y, bayt]);
  }
  const silinecek = [];
  const fontKok = yolu(kok, 'ekran/fonts');
  if (existsSync(fontKok) && statSync(fontKok).isDirectory()) {
    for (const e of readdirSync(fontKok, { withFileTypes: true })) {
      const yol = `ekran/fonts/${e.name}`;
      if (e.isFile() && FONT_ADI.test(e.name) && !hedefler.has(yol)) silinecek.push(yol);
    }
  }
  const afisKok = yolu(kok, 'ekran/afis');
  if (existsSync(afisKok) && statSync(afisKok).isDirectory()) {
    for (const e of readdirSync(afisKok, { withFileTypes: true })) {
      const yol = `ekran/afis/${e.name}`;
      if (e.isFile() && AFIS_ADI.test(e.name) && !hedefler.has(yol)) silinecek.push(yol);
    }
  }
  const gorselKok = yolu(kok, 'ekran/gorsel');
  if (existsSync(gorselKok) && statSync(gorselKok).isDirectory()) {
    for (const e of readdirSync(gorselKok, { withFileTypes: true })) {
      const yol = `ekran/gorsel/${e.name}`;
      if (e.isFile() && GORSEL_ADI.test(e.name) && !hedefler.has(yol)) silinecek.push(yol);
    }
  }

  // Yol çatışmaları (dizin üstüne dosya, dosya altına dizin) ilk yazımdan ÖNCE yakalanır; yarım yazım kalmaz.
  for (const [yol] of yazilacak) yolCatismasiDene(kok, yol);
  yolCatismasiDene(kok, `c/${YAZILAN_DOSYA}`);

  // Doğrulama bitti: yazım.
  for (const [, y, bayt] of yazilacak) {
    mkdirSync(dirname(y), { recursive: true });
    writeFileSync(y, bayt);
  }
  for (const yol of silinecek) unlinkSync(yolu(kok, yol));

  const yazilan = sirali(yazilacak.map(([yol]) => yol));
  const silinen = sirali(silinecek);
  mkdirSync(yolu(kok, 'c'), { recursive: true });
  writeFileSync(yolu(kok, `c/${YAZILAN_DOSYA}`), [...yazilan, ...silinen].map((s) => s + '\n').join(''));
  return { yazilan, silinen, atlanan };
}

// ------------------------------------------------------------------ CLI

function argumanlar(argv) {
  const s = { paket: null, kok: '.' };
  for (let i = 0; i < argv.length; i += 2) {
    const ad = argv[i];
    const deger = argv[i + 1];
    if ((ad !== '--paket' && ad !== '--kok') || deger === undefined || deger.startsWith('--')) throw new Error(`geçersiz argüman: ${String(ad)}`);
    s[ad.slice(2)] = deger;
  }
  if (!s.paket) throw new Error('kullanım: node arac/ekran/yerlestir.mjs --paket <dizin> [--kok <dizin>]');
  return s;
}

async function cli(argv) {
  try {
    const { paket, kok } = argumanlar(argv);
    let camilerMetni;
    try { camilerMetni = readFileSync(join(kok, 'camiler.json'), 'utf8'); } catch { throw new Error('camiler.json okunamadı'); }
    const sonuc = await yerlestir({ paket, kok, camiler: camilerOku(camilerMetni) });
    for (const y of sonuc.yazilan) console.log(`+ ${y}`);
    for (const y of sonuc.silinen) console.log(`- ${y}`);
    console.log(`yerleştirme tamam: ${sonuc.yazilan.length} yazıldı, ${sonuc.silinen.length} silindi, referans atlanan: ${sonuc.atlanan.join(', ') || '-'}`);
    return 0;
  } catch (e) {
    console.error(`yerlestir: ${e.message}`);
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  process.exitCode = await cli(process.argv.slice(2));
}
