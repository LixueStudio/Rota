// Tab recording studio: the tab's picture and sound (or only the sound) to a file.
const tabId = Number(new URLSearchParams(location.search).get('tab'));
let rec = null;
let chunks = [];
let started = 0;
let timer = null;

rota.call('rec:target', tabId).then((t) => ($('#title').textContent = t ? `Kaydedilecek sekme: ${t.title}` : 'Sekme bulunamadı'));

function pickType(audioOnly) {
  const list = audioOnly
    ? ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm']
    : ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return list.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

$('#start').onclick = async () => {
  const audioOnly = $('#mode').value === 'a';
  await rota.call('rec:arm', tabId);
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
  } catch {
    return flash('Kayıt başlatılamadı');
  }
  if (audioOnly) {
    for (const t of stream.getVideoTracks()) t.stop();
    stream = new MediaStream(stream.getAudioTracks());
    if (!stream.getAudioTracks().length) return flash('Bu sekmede ses yok');
  }
  const type = pickType(audioOnly);
  rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 5_000_000 } : undefined);
  chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = async () => {
    for (const t of stream.getTracks()) t.stop();
    clearInterval(timer);
    $('#dot').classList.remove('rec');
    const blob = new Blob(chunks, { type: rec.mimeType });
    const ext = rec.mimeType.includes('mp4') ? (audioOnly ? 'm4a' : 'mp4') : audioOnly ? 'weba' : 'webm';
    const buf = new Uint8Array(await blob.arrayBuffer());
    let s = '';
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const file = await rota.call('rec:save', btoa(s), ext);
    flash(file ? 'Kayıt kaydedildi' : 'Kaydedilmedi');
    $('#start').disabled = false;
    $('#stop').disabled = true;
  };
  rec.start(1000);
  started = Date.now();
  $('#dot').classList.add('rec');
  $('#start').disabled = true;
  $('#stop').disabled = false;
  timer = setInterval(() => {
    const s2 = Math.floor((Date.now() - started) / 1000);
    $('#time').textContent = `${String(Math.floor(s2 / 60)).padStart(2, '0')}:${String(s2 % 60).padStart(2, '0')}`;
  }, 500);
};

$('#stop').onclick = () => rec && rec.state !== 'inactive' && rec.stop();
