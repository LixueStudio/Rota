// Strict HTTPS: shown when a site only works without encryption.
const target = new URLSearchParams(location.search).get('url') || '';
$('#ic').innerHTML = icon('warn', 64);
$('#url').textContent = target;
$('#back').onclick = () => (history.length > 1 ? history.back() : (location.href = 'rota://newtab/'));
$('#go').onclick = async () => {
  if (!/^http:\/\//.test(target)) return;
  await rota.call('https:allow', target);
  location.href = target;
};
