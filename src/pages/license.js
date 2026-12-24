// Shows the GPL text Rota is distributed under.
const pre = el('pre', {}, 'Yükleniyor…');
$('#page').append(
  pageHead('Lisans'),
  el('p', { class: 'note' }, 'Rota özgür yazılımdır. Onu GNU Genel Kamu Lisansı sürüm 3 (veya sonrası) koşullarıyla kullanabilir, inceleyebilir, değiştirebilir ve paylaşabilirsin. © 2026 Lixue'),
  pre,
);
rota.call('app:license').then((text) => {
  pre.textContent = text || 'Lisans dosyası bulunamadı. Metni https://www.gnu.org/licenses/gpl-3.0.html adresinde okuyabilirsin.';
});
