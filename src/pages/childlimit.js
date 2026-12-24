// Child mode: daily time is used up. A parent can add 30 minutes with the PIN.
$('#more').onclick = async () => {
  if (await rota.call('child:extend', $('#pin').value)) {
    flash('30 dakika eklendi');
    setTimeout(() => history.length > 1 ? history.back() : (location.href = 'rota://newtab/'), 800);
  } else {
    flash('PIN yanlış');
  }
};
