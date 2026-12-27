'use strict';
let buku = { mapel: '', penilaian: [], nilai: {}, siap: false };
let draf = {};            // "penilaian|siswa" -> { skor, versi }, belum terkirim
let sunting = null;       // penilaian yang sedang dibuka di formulir
let urut = { id: '', i: 0 };
let jeda = 0;
let mengirim = false;
let nomorNilai = 0;       // mengabaikan balasan lama saat mapel diganti cepat

try { draf = JSON.parse(simpanan('draf_nilai') || '{}'); } catch (e) { draf = {}; }
const simpanDraf = () => simpanan('draf_nilai', JSON.stringify(draf));

/** Mengembalikan angka 0-100, '' untuk kosong, atau null jika tidak sah. */
function bacaSkor(teks) {
  const t = String(teks).trim().replace(',', '.');
  if (t === '') return '';
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  return Number(t) <= 100 ? Number(t) : null;
}
const tampilAngka = (n) => (n === '' || n === undefined ? '' : String(Math.round(n * 10) / 10).replace('.', ','));
const tampilSkor = (n) => (n === '' || n === undefined ? '' : String(n).replace('.', ','));

function skorKini(p, s) {
  const k = p + '|' + s;
  if (draf[k]) return draf[k].skor;
  return buku.nilai[k] ? buku.nilai[k].skor : '';
}

function statusNilai(teks) {
  const n = Object.keys(draf).length;
  if (!teks && document.querySelector('#tabel-nilai input.salah')) teks = 'Ada isian di luar 0–100';
  $('#status-nilai').textContent = teks || (n ? n + ' nilai belum terkirim' : 'Semua tersimpan');
}

function catat(p, s, skor) {
  if (skor === skorKini(p, s)) return;
  const k = p + '|' + s;
  const versi = draf[k] ? draf[k].versi : (buku.nilai[k] ? buku.nilai[k].versi : 0);
  draf[k] = { skor, versi };
  simpanDraf();
  statusNilai();
  clearTimeout(jeda);
  jeda = setTimeout(kirimNilai, 2000);
}

async function kirimNilai() {
  clearTimeout(jeda);
  if (mengirim || !sesi || !Object.keys(draf).length) return;
  mengirim = true;
  statusNilai('Menyimpan…');
  let gagal = '';
  const bentrok = [];
  const perPenilaian = {};
  for (const [k, d] of Object.entries(draf)) {
    const [p, s] = k.split('|');
    (perPenilaian[p] = perPenilaian[p] || []).push({ siswa_id: s, skor: d.skor, versi: d.versi });
  }
  for (const [p, daftar] of Object.entries(perPenilaian)) {
    try {
      const hasil = await tulis('nilai.simpan', { penilaian_id: p, daftar: daftar.slice(0, 60) });
      for (const x of daftar.slice(0, 60)) {
        const k = p + '|' + x.siswa_id;
        const versi = hasil.versi[x.siswa_id];
        if (versi === undefined) continue;
        buku.nilai[k] = { skor: x.skor, versi };
        if (draf[k] && draf[k].skor === x.skor) delete draf[k];
        else if (draf[k]) draf[k].versi = versi; // diubah lagi selagi dikirim
      }
      for (const b of hasil.konflik) bentrok.push({ p, ...b });
    } catch (e) {
      gagal = e.message;
      if (e.message === PESAN.PENILAIAN_DIHAPUS) {
        for (const x of daftar) delete draf[p + '|' + x.siswa_id];
      }
    }
  }
  for (const b of bentrok) {
    const k = b.p + '|' + b.siswa_id;
    if (!draf[k]) continue;
    const s = data.siswa.find((x) => x.siswa_id === b.siswa_id);
    const pakai = confirm('Nilai ' + (s ? s.nama : 'siswa') + ' sudah diubah dari perangkat lain.\n' +
      'Di server: ' + (tampilSkor(b.skor) || 'kosong') + '\nDi perangkat ini: ' + (tampilSkor(draf[k].skor) || 'kosong') +
      '\n\nOK = pakai nilai perangkat ini. Batal = pakai nilai server.');
    buku.nilai[k] = { skor: b.skor, versi: b.versi };
    if (pakai) draf[k].versi = b.versi;
    else {
      delete draf[k];
      const kolom = document.querySelector('input[data-kunci="' + k + '"]');
      if (kolom) kolom.value = tampilSkor(b.skor);
    }
  }
  simpanDraf();
  mengirim = false;
  statusNilai(gagal);
  document.querySelectorAll('input[data-kunci]').forEach((el) => el.classList.toggle('tunda', !!draf[el.dataset.kunci]));
  if (!gagal && Object.keys(draf).length) jeda = setTimeout(kirimNilai, 500);
}

async function bukaNilai(paksa) {
  if (!kelasId) return;
  const pilih = $('#mapel');
  if (!pilih.options.length) {
    const urutan = [...data.mapel].sort((a, b) => a.urutan - b.urutan);
    pilih.replaceChildren(...urutan.map((m) => new Option(m.nama, m.mapel_id)));
  }
  if (!$('#rata').hidden) return muatRata();
  if (!paksa && buku.siap && buku.mapel === pilih.value) return gambarNilai();
  const nomor = ++nomorNilai;
  const mapel = pilih.value;
  buku = { mapel, penilaian: [], nilai: {}, siap: false };
  gambarNilai();
  statusNilai('Memuat…');
  try {
    const hasil = await api({ action: 'nilai.ambil', sesi, data: { kelas_id: kelasId, mapel_id: mapel } });
    if (nomor !== nomorNilai) return;
    buku.penilaian = hasil.penilaian;
    for (const n of hasil.nilai) buku.nilai[n.penilaian_id + '|' + n.siswa_id] = { skor: n.skor, versi: n.versi };
    buku.siap = true;
    gambarNilai();
    statusNilai();
    kirimNilai();
  } catch (e) {
    if (nomor === nomorNilai) statusNilai(e.message);
  }
}

function teksRata(siswaId) {
  const isi = buku.penilaian.map((p) => skorKini(p.penilaian_id, siswaId)).filter((v) => v !== '');
  return isi.length ? tampilAngka(isi.reduce((a, b) => a + b, 0) / isi.length) : '';
}

function elemen(tag, teks) {
  const el = document.createElement(tag);
  if (teks !== undefined) el.textContent = teks;
  return el;
}

function gambarNilai() {
  const tabel = $('#tabel-nilai');
  $('#urut').disabled = !buku.penilaian.length;
  $('#tambah-penilaian').disabled = !buku.siap;
  if (!buku.siap) { tabel.replaceChildren(); return; }
  const kepala = elemen('tr');
  kepala.append(elemen('th', 'Nama'));
  for (const p of buku.penilaian) {
    const th = elemen('th');
    const tombol = elemen('button', p.judul);
    tombol.onclick = () => bukaPenilaian(p);
    th.append(tombol);
    kepala.append(th);
  }
  kepala.append(elemen('th', 'Rata-rata'));
  const baris = siswaKelas().map((s, i) => {
    const tr = elemen('tr');
    const nama = elemen('td', s.nama);
    const rata = elemen('td', teksRata(s.siswa_id));
    tr.append(nama);
    buku.penilaian.forEach((p, j) => {
      const td = elemen('td');
      const input = elemen('input');
      const kunci = p.penilaian_id + '|' + s.siswa_id;
      input.value = tampilSkor(skorKini(p.penilaian_id, s.siswa_id));
      input.inputMode = 'decimal';
      input.dataset.kunci = kunci;
      input.dataset.baris = i;
      input.dataset.kolom = j;
      input.setAttribute('aria-label', p.judul + ' ' + s.nama);
      input.classList.toggle('tunda', !!draf[kunci]);
      input.oninput = () => {
        const skor = bacaSkor(input.value);
        input.classList.toggle('salah', skor === null);
        if (skor === null) return statusNilai();
        catat(p.penilaian_id, s.siswa_id, skor);
        statusNilai();
        input.classList.toggle('tunda', !!draf[kunci]);
        rata.textContent = teksRata(s.siswa_id);
      };
      input.onkeydown = (e) => {
        const arah = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!arah) return;
        e.preventDefault();
        const tuju = tabel.querySelector('[data-baris="' + (i + arah) + '"][data-kolom="' + j + '"]');
        if (tuju) { tuju.focus(); tuju.select(); }
      };
      input.onpaste = (e) => {
        const teks = e.clipboardData.getData('text').replace(/\r/g, '').replace(/\n$/, '');
        if (!teks.includes('\n')) return;
        e.preventDefault();
        teks.split('\n').forEach((nilai, n) => {
          const tuju = tabel.querySelector('[data-baris="' + (i + n) + '"][data-kolom="' + j + '"]');
          if (tuju) { tuju.value = nilai.split('\t')[0]; tuju.oninput(); }
        });
      };
      td.append(input);
      tr.append(td);
    });
    tr.append(rata);
    return tr;
  });
  tabel.replaceChildren(kepala, ...baris);
}

/* ---------- Penilaian (kolom) ---------- */

function bukaPenilaian(p) {
  sunting = p || { penilaian_id: 'NLA-' + crypto.randomUUID(), judul: '', versi: 0 };
  $('#judul-penilaian').textContent = p ? 'Ubah penilaian' : 'Penilaian baru';
  $('#nama-penilaian').value = sunting.judul;
  $('#hapus-penilaian').hidden = $('#isi-kolom').hidden = !p;
  $('#form-penilaian .galat').textContent = '';
  $('#form-penilaian').showModal();
}

$('#tambah-penilaian').onclick = () => bukaPenilaian(null);

$('#simpan-penilaian').onclick = () => jalankan($('#form-penilaian'), $('#simpan-penilaian'), async () => {
  await tulis('penilaian.simpan', {
    kelas_id: kelasId, mapel_id: buku.mapel, penilaian_id: sunting.penilaian_id,
    judul: $('#nama-penilaian').value.trim(), versi: sunting.versi
  });
  $('#form-penilaian').close();
  await bukaNilai(true);
});

$('#hapus-penilaian').onclick = () => {
  if (!confirm('Hapus "' + sunting.judul + '" beserta nilainya dari rata-rata?')) return;
  jalankan($('#form-penilaian'), $('#hapus-penilaian'), async () => {
    await tulis('penilaian.hapus', { penilaian_id: sunting.penilaian_id, versi: sunting.versi });
    for (const k of Object.keys(draf)) if (k.startsWith(sunting.penilaian_id + '|')) delete draf[k];
    simpanDraf();
    $('#form-penilaian').close();
    await bukaNilai(true);
  });
};

/* ---------- Isi berurutan ---------- */

function tampilUrut() {
  const daftar = siswaKelas();
  const s = daftar[urut.i];
  const p = buku.penilaian.find((x) => x.penilaian_id === urut.id);
  $('#info-urut').textContent = p.judul + ' · ' + (urut.i + 1) + ' dari ' + daftar.length;
  $('#nama-urut').textContent = s.nama;
  const input = $('#skor-urut');
  input.value = tampilSkor(skorKini(urut.id, s.siswa_id));
  input.classList.remove('salah');
  $('#form-urut .galat').textContent = '';
  $('#mundur').disabled = urut.i === 0;
  $('#maju').textContent = urut.i === daftar.length - 1 ? 'Simpan dan selesai' : 'Berikutnya';
  input.focus();
  input.select();
}

/** Mencatat isian yang sedang tampil. Mengembalikan false bila tidak sah. */
function catatUrut() {
  const skor = bacaSkor($('#skor-urut').value);
  if (skor === null) {
    $('#skor-urut').classList.add('salah');
    $('#form-urut .galat').textContent = 'Isi angka 0 sampai 100.';
    return false;
  }
  catat(urut.id, siswaKelas()[urut.i].siswa_id, skor);
  return true;
}

function mulaiUrut(id) {
  const daftar = siswaKelas();
  if (!daftar.length) return;
  const kosong = daftar.findIndex((s) => skorKini(id, s.siswa_id) === '');
  urut = { id, i: Math.max(kosong, 0) };
  $('#form-urut').showModal();
  tampilUrut();
}

function tutupUrut() { $('#form-urut').close(); }
$('#form-urut').addEventListener('close', () => { gambarNilai(); kirimNilai(); });
$('#maju').onclick = () => {
  if (!catatUrut()) return;
  if (urut.i === siswaKelas().length - 1) return tutupUrut();
  urut.i++;
  tampilUrut();
};
$('#mundur').onclick = () => { if (catatUrut()) { urut.i--; tampilUrut(); } };
$('#selesai').onclick = () => { if (catatUrut()) tutupUrut(); };
$('#skor-urut').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#maju').click(); } };
$('#urut').onclick = () => mulaiUrut(buku.penilaian[buku.penilaian.length - 1].penilaian_id);
$('#isi-kolom').onclick = () => { $('#form-penilaian').close(); mulaiUrut(sunting.penilaian_id); };

/* ---------- Rata-rata semua mapel ---------- */

async function muatRata() {
  const tabel = $('#tabel-rata');
  const nomor = ++nomorNilai;
  buku.siap = false;
  tabel.replaceChildren();
  statusNilai('Memuat…');
  try {
    await kirimNilai();
    const hasil = await api({ action: 'nilai.rekap', sesi, data: { kelas_id: kelasId } });
    if (nomor !== nomorNilai) return;
    const mapel = [...data.mapel].sort((a, b) => a.urutan - b.urutan);
    const kepala = elemen('tr');
    kepala.append(elemen('th', 'Nama'), ...mapel.map((m) => elemen('th', m.nama)), elemen('th', 'Rata-rata'));
    const baris = siswaKelas().map((s) => {
      const r = hasil.rata[s.siswa_id] || {};
      const isi = mapel.map((m) => r[m.mapel_id]).filter((v) => v !== undefined);
      const tr = elemen('tr');
      tr.append(elemen('td', s.nama), ...mapel.map((m) => elemen('td', tampilAngka(r[m.mapel_id]))),
        elemen('td', isi.length ? tampilAngka(isi.reduce((a, b) => a + b, 0) / isi.length) : ''));
      return tr;
    });
    tabel.replaceChildren(kepala, ...baris);
    statusNilai();
  } catch (e) {
    if (nomor === nomorNilai) statusNilai(e.message);
  }
}

function modeNilai(rata) {
  $('#isi').hidden = rata;
  $('#rata').hidden = !rata;
  $('#mode-isi').setAttribute('aria-pressed', String(!rata));
  $('#mode-rata').setAttribute('aria-pressed', String(rata));
  bukaNilai(true);
}
$('#mode-isi').onclick = () => modeNilai(false);
$('#mode-rata').onclick = () => modeNilai(true);
$('#mapel').onchange = () => bukaNilai(true);
$('#kirim-nilai').onclick = kirimNilai;
addEventListener('online', kirimNilai);

window.bukaNilai = bukaNilai;
if (location.hash === '#nilai') bukaNilai();
