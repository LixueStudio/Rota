// A distracting site was opened during a focus session.
const target = new URLSearchParams(location.search).get('url') || '';
rota.call('focus:state').then((s) => {
  const m = Math.ceil(Math.max(0, s.endsAt - Date.now()) / 60000);
  $('#msg').textContent = `${target.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]} odak süren bitince açılacak (${m} dakika kaldı).`;
});
$('#back').onclick = () => (history.length > 1 ? history.back() : (location.href = 'rota://newtab/'));
$('#go').onclick = async () => {
  if (!/^https?:/.test(target)) return;
  await rota.call('focus:allow', target);
  location.href = target;
};
