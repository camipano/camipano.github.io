// EPC069-12 (SEPA SCT) karekod metni üretici — bağımlılıksız saf yardımcı.
// Belçika banka uygulamaları (KBC/CBC, BNP Paribas Fortis, ING, Belfius, Argenta, Payconiq) bu biçimi doğrudan okur.

const aksansiz = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function epcMetni({ iban, hesapAdi, bic = '', metin = 'Don / Bağış' }) {
  return [
    'BCD',
    '002',
    '1',
    'SCT',
    String(bic).replace(/\s+/g, '').toUpperCase(),
    aksansiz(String(hesapAdi).trim()).slice(0, 70),
    String(iban).replace(/\s+/g, '').toUpperCase(),
    '',
    '',
    '',
    String(metin),
  ].join('\n');
}
