'use strict';
const NAMA_STATUS = { H: 'Hadir', S: 'Sakit', I: 'Izin', A: 'Alpa' };
let presensi = { kunci: '', versi: 0, isi: {}, ubah: false, siap: false };
let siswaStatus = null;
let permintaan = 0; // mengabaikan balasan lama saat tanggal diganti cepat

function hariIni() {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

$('#tanggal').value = $('#tanggal').max = hariIni();
$('#bulan').value = hariIni().slice(0, 7);

async function bukaPresensi(paksa) {
  if (!kelasId) return;
  if (!$('#rekap').hidden) return muatRekap();
  const tanggal = $('#tanggal').value;
  const kunci = kelasId + tanggal;
  // Perubahan yang belum disimpan tidak ditimpa saat berpindah menu.
  if (!paksa && presensi.kunci === kunci && presensi.siap) return gambarAbsen();
  const nomor = ++permintaan;
  presensi = { kunci, versi: 0, isi: {}, ubah: false, siap: false };
  gambarAbsen();
  if (!tanggal) return;
  $('#info-presensi').textContent = 'Memuat…';
  try {
    const hasil = await api({ action: 'presensi.ambil', sesi, data: { kelas_id: kelasId, tanggal } });
    if (nomor !== permintaan) return;
    presensi.versi = hasil.versi;
    for (const p of hasil.daftar) presensi.isi[p.siswa_id] = { status: p.status, catatan: p.catatan };
    presensi.siap = true;
    gambarAbsen();
  } catch (e) {
    if (nomor === permintaan) $('#info-presensi').textContent = e.message;
  }
}

function isiSiswa(id) { return presensi.isi[id] || { status: 'H', catatan: '' }; }

function gambarAbsen() {
  const daftar = presensi.siap ? siswaKelas() : [];
  $('#absen').replaceChildren(...daftar.map((s) => {
    const li = document.createElement('li');
    const no = document.createElement('span');
    no.className = 'no';
    no.textContent = s.no_absen;
    const nama = document.createElement('span');
    nama.textContent = s.nama;
    const { status } = isiSiswa(s.siswa_id);
    const tombol = document.createElement('button');
    tombol.textContent = NAMA_STATUS[status];
    tombol.className = status === 'H' ? '' : 'tidak';
    tombol.setAttribute('aria-label', 'Status ' + s.nama + ': ' + NAMA_STATUS[status]);
    tombol.onclick = () => {
      siswaStatus = s.siswa_id;
      $('#nama-status').textContent = s.nama;
      $('#catatan').value = isiSiswa(s.siswa_id).catatan;
      $('#form-status').showModal();
    };
    li.append(no, nama, tombol);
    return li;
  }));
  const hadir = daftar.filter((s) => isiSiswa(s.siswa_id).status === 'H').length;
  $('#ringkas').textContent = daftar.length ? hadir + ' dari ' + daftar.length + ' hadir' : '';
  $('#simpan-presensi').disabled = !daftar.length || (!presensi.ubah && presensi.versi > 0);
  if (presensi.siap) {
    $('#info-presensi').textContent = !daftar.length ? 'Belum ada siswa.'
      : presensi.ubah ? 'Ada perubahan yang belum disimpan.'
      : presensi.versi ? 'Sudah tersimpan.' : 'Belum dicatat. Semua dianggap hadir.';
  }
}

document.querySelectorAll('[data-status]').forEach((b) => {
  b.onclick = () => {
    presensi.isi[siswaStatus] = {
      status: b.dataset.status,
      catatan: b.dataset.status === 'H' ? '' : $('#catatan').value.trim()
    };
    presensi.ubah = true;
    $('#form-status').close();
    gambarAbsen();
  };
});

$('#simpan-presensi').onclick = async () => {
  const tombol = $('#simpan-presensi');
  const ini = presensi;
  tombol.disabled = $('#tanggal').disabled = true;
  $('#info-presensi').textContent = 'Menyimpan…';
  try {
    const hasil = await tulis('presensi.simpan', {
      kelas_id: kelasId, tanggal: $('#tanggal').value, versi: ini.versi,
      daftar: siswaKelas().map((s) => ({ siswa_id: s.siswa_id, ...isiSiswa(s.siswa_id) }))
    });
    ini.versi = hasil.versi;
    ini.ubah = false;
    gambarAbsen();
  } catch (e) {
    $('#info-presensi').textContent = e.message;
    tombol.disabled = false;
  }
  $('#tanggal').disabled = false;
};

$('#tanggal').onchange = () => {
  if (presensi.ubah && !confirm('Perubahan belum disimpan. Tetap ganti tanggal?')) {
    $('#tanggal').value = presensi.kunci.slice(kelasId.length);
    return;
  }
  bukaPresensi(true);
};

async function muatRekap() {
  const bulan = $('#bulan').value;
  $('#ringkas').textContent = '';
  $('#isi-rekap').replaceChildren();
  if (!bulan) return;
  const nomor = ++permintaan;
  $('#info-rekap').textContent = 'Memuat…';
  try {
    const hasil = await api({ action: 'presensi.rekap', sesi, data: { kelas_id: kelasId, bulan } });
    if (nomor !== permintaan) return;
    $('#info-rekap').textContent = hasil.hari + ' hari tercatat.';
    $('#isi-rekap').replaceChildren(...siswaKelas().map((s) => {
      const r = hasil.rekap[s.siswa_id] || { H: 0, S: 0, I: 0, A: 0 };
      const tr = document.createElement('tr');
      tr.append(sel(s.no_absen), sel(s.nama), sel(r.H), sel(r.S), sel(r.I), sel(r.A));
      return tr;
    }));
  } catch (e) {
    if (nomor === permintaan) $('#info-rekap').textContent = e.message;
  }
}

function mode(rekap) {
  $('#harian').hidden = rekap;
  $('#rekap').hidden = !rekap;
  $('#mode-harian').setAttribute('aria-pressed', String(!rekap));
  $('#mode-rekap').setAttribute('aria-pressed', String(rekap));
  bukaPresensi();
}
$('#mode-harian').onclick = () => mode(false);
$('#mode-rekap').onclick = () => mode(true);
$('#bulan').onchange = muatRekap;

addEventListener('beforeunload', (e) => { if (presensi.ubah) e.preventDefault(); });
window.bukaPresensi = bukaPresensi;
if (location.hash === '#presensi') bukaPresensi();
