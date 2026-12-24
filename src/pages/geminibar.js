// The strip above Gemini in the side panel: one-press actions for the open page.
$('#spark').innerHTML = GEMINI_SVG.replace('<svg', '<svg class="spark"');
const ACTS = [
  ['Sayfayı özetle', 'summarize'],
  ['Videoyu özetle', 'video'],
  ['Sayfayı çevir', 'translate'],
  ['Basitçe anlat', 'simple'],
  ['Sınav soruları', 'quiz'],
  ['Sekmelerimi özetle', 'tabs'],
];
for (const [label, task] of ACTS) {
  const b = el('button', {}, label);
  b.onclick = async () => {
    const all = document.querySelectorAll('#acts button');
    for (const x of all) x.disabled = true;
    await rota.call('gemini:do', task).catch(() => {});
    for (const x of all) x.disabled = false;
  };
  $('#acts').append(b);
}
$('#acts').addEventListener('wheel', (e) => ($('#acts').scrollLeft += e.deltaY), { passive: true });
$('#new').onclick = () => rota.call('gemini:do', 'new');
