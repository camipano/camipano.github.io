// camiler.json okuyucu ve doğrulayıcı.
// Şema: { "surum": 1, "camiler": [ { camiId, adTr, adFr, ilce, ilceAdi, slug, saatDilimi, konum: { enlem, boylam }, cumaSaati } ] }
// Bozuk JSON, surum !== 1, bozuk alan ya da yinelenen camiId → Error (çağıran hiçbir şey yazmaz).

const CAMI_ID = /^[a-z0-9][a-z0-9-]{2,39}$/;
const ILCE = /^[0-9]{1,6}$/;
const SLUG = /^[a-z0-9-]{1,60}$/;
const SAAT = /^([01]\d|2[0-3]):[0-5]\d$/;
const IBAN_BICIM = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{8,30}$/;
const BIC_BICIM = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;
/** Camilere isteğe bağlı açılabilen resmî kampanya afişi kimlikleri (Ulu Camii duyurusu değil, genel Diyanet/TDV). */
export const IZINLI_KAMPANYALAR = new Set(['tdv-yurtdisi']);

const metin = (v) => typeof v === 'string' && v.trim() !== '';
const sayi = (v) => typeof v === 'number' && Number.isFinite(v);

/** ISO 7064 Mod-97 IBAN kontrol basamağı doğrulaması (yazım hatalı IBAN yayımlanmaz). */
export function ibanGecerliMi(ham) {
  if (typeof ham !== 'string') return false;
  const temiz = ham.replace(/\s+/g, '').toUpperCase();
  if (!IBAN_BICIM.test(temiz)) return false;
  const donus = temiz.slice(4) + temiz.slice(0, 4);
  let kalan = 0;
  for (const ch of donus) {
    const d = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const r of d) kalan = (kalan * 10 + Number(r)) % 97;
  }
  return kalan === 1;
}

const qrSvgGuvenli = (s) =>
  typeof s === 'string' && s.length < 200_000 && /^<svg[\s>]/.test(s) && /<\/svg>\s*$/.test(s)
  && !/<\s*(script|foreignObject|iframe|image|use|a)\b/i.test(s) && !/\son\w+\s*=/i.test(s) && !/(href|xlink)/i.test(s);

function bagisDogrula(b, etiket) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error(`${etiket}: bagis nesne olmalı`);
  if (!ibanGecerliMi(b.iban)) throw new Error(`${etiket}: bagis.iban geçersiz (${String(b.iban)})`);
  if (!metin(b.hesapAdi) || b.hesapAdi.trim().length > 70) throw new Error(`${etiket}: bagis.hesapAdi 1–70 karakter olmalı`);
  const bic = b.bic === undefined ? '' : b.bic;
  if (typeof bic !== 'string' || (bic !== '' && !BIC_BICIM.test(bic.replace(/\s+/g, '').toUpperCase()))) {
    throw new Error(`${etiket}: bagis.bic boş ya da geçerli BIC olmalı`);
  }
  const banka = b.banka === undefined ? '' : b.banka;
  if (typeof banka !== 'string') throw new Error(`${etiket}: bagis.banka metin olmalı`);
  if (!qrSvgGuvenli(b.qr)) throw new Error(`${etiket}: bagis.qr güvensiz ya da geçersiz SVG`);
  return {
    iban: b.iban.trim(),
    bic: bic.replace(/\s+/g, '').toUpperCase(),
    banka: banka.trim(),
    hesapAdi: b.hesapAdi.trim(),
    qr: b.qr,
  };
}

function camiDogrula(c, sira) {
  const ad = `camiler[${sira}]`;
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(`${ad}: nesne değil`);
  if (typeof c.camiId !== 'string' || !CAMI_ID.test(c.camiId)) throw new Error(`${ad}: geçersiz camiId (${String(c.camiId)})`);
  if (!metin(c.adTr)) throw new Error(`${ad} (${c.camiId}): adTr boş`);
  if (typeof c.adFr !== 'string') throw new Error(`${ad} (${c.camiId}): adFr metin değil`);
  if (typeof c.ilce !== 'string' || !ILCE.test(c.ilce)) throw new Error(`${ad} (${c.camiId}): geçersiz ilce (${String(c.ilce)})`);
  if (!metin(c.ilceAdi)) throw new Error(`${ad} (${c.camiId}): ilceAdi boş`);
  if (typeof c.slug !== 'string' || !SLUG.test(c.slug)) throw new Error(`${ad} (${c.camiId}): geçersiz slug (${String(c.slug)})`);
  if (c.saatDilimi !== 'Europe/Brussels') throw new Error(`${ad} (${c.camiId}): saatDilimi yalnız Europe/Brussels olabilir (${String(c.saatDilimi)})`);
  if (!c.konum || !sayi(c.konum.enlem) || !sayi(c.konum.boylam)) throw new Error(`${ad} (${c.camiId}): konum {enlem, boylam} sayı olmalı`);
  if (typeof c.cumaSaati !== 'string' || (c.cumaSaati !== '' && !SAAT.test(c.cumaSaati))) throw new Error(`${ad} (${c.camiId}): cumaSaati boş ya da SS:DD olmalı`);
  let kampanyalar = [];
  if (c.kampanyalar !== undefined) {
    if (!Array.isArray(c.kampanyalar)) throw new Error(`${ad} (${c.camiId}): kampanyalar dizi olmalı`);
    const gorulenK = new Set();
    kampanyalar = c.kampanyalar.map((k) => {
      if (typeof k !== 'string' || !IZINLI_KAMPANYALAR.has(k)) throw new Error(`${ad} (${c.camiId}): tanınmayan kampanya (${String(k)})`);
      if (gorulenK.has(k)) throw new Error(`${ad} (${c.camiId}): yinelenen kampanya (${k})`);
      gorulenK.add(k);
      return k;
    });
  }
  const bagis = c.bagis !== undefined ? bagisDogrula(c.bagis, `${ad} (${c.camiId})`) : undefined;
  return {
    camiId: c.camiId, adTr: c.adTr, adFr: c.adFr, ilce: c.ilce, ilceAdi: c.ilceAdi, slug: c.slug,
    saatDilimi: c.saatDilimi, konum: { enlem: c.konum.enlem, boylam: c.konum.boylam }, cumaSaati: c.cumaSaati,
    ...(kampanyalar.length > 0 ? { kampanyalar } : {}),
    ...(bagis !== undefined ? { bagis } : {}),
  };
}

/** camiler.json metnini ayrıştırır ve doğrular. */
export function camilerOku(metinGovde) {
  let j;
  try { j = JSON.parse(metinGovde); } catch (e) { throw new Error('camiler.json bozuk: ' + e.message); }
  if (!j || typeof j !== 'object' || j.surum !== 1) throw new Error(`camiler.json: surum 1 bekleniyor (${String(j?.surum)})`);
  if (!Array.isArray(j.camiler)) throw new Error('camiler.json: camiler dizi olmalı');
  const gorulen = new Set();
  return j.camiler.map((c, i) => {
    const d = camiDogrula(c, i);
    if (gorulen.has(d.camiId)) throw new Error(`camiler.json: yinelenen camiId (${d.camiId})`);
    gorulen.add(d.camiId);
    return d;
  });
}
