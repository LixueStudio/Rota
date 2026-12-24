// Shows a QR code for a page address so it can be opened on a phone.
const target = new URLSearchParams(location.search).get('u') || '';
$('#url').textContent = target;
$('#copy').onclick = async () => {
  await navigator.clipboard.writeText(target);
  flash('Adres kopyalandı');
};
if (/^https?:/.test(target)) {
  rota.call('qr:make', target).then((src) => {
    if (src) $('#img').src = src;
  });
}
