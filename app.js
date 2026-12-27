'use strict';
const $ = (s) => document.querySelector(s);
const SHEETJS = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';

let sesi = simpanan('sesi');
let data = { kelas: [], mapel: [], siswa: [] };
let kelasId = null;
let dipilih = null;       // siswa yang sedang diisi di formulir
let impor = [];
const mutasi = new Map(); // isi kiriman -> mutationId, agar coba ulang tidak menggandakan

function simpanan(kunci, nilai) {
  try {
    if (nilai === undefined) return localStorage.getItem(kunci);
    if (nilai === null) localStorage.removeItem(kunci);
    else localStorage.setItem(kunci, nilai);
  } catch (e) { /* penyimpanan diblokir: sesi hanya selama halaman terbuka */ }
  return nilai;
}

const PESAN = {
  AKUN_TIDAK_TERDAFTAR: 'Akun ini belum terdaftar di tab Pengguna.',
  TOKEN_TIDAK_SAH: 'Login Google tidak sah. Coba masuk lagi.',
  SESI_TIDAK_SAH: 'Sesi berakhir. Silakan masuk lagi.',
  SESI_KEDALUWARSA: 'Sesi berakhir. Silakan masuk lagi.',
  NIS_SUDAH_DIPAKAI: 'NIS sudah dipakai siswa lain',
  KONFLIK: 'Data ini sudah diubah dari tempat lain. Tutup lalu buka lagi.',
  KONFLIK_PRESENSI: 'Presensi tanggal ini sudah diubah dari perangkat lain. Pilih ulang tanggalnya.',
  PENILAIAN_DIHAPUS: 'Penilaian ini sudah dihapus.',
  SUDAH_DIHAPUS: 'Siswa ini sudah dihapus.',
  DATA_TIDAK_SAH: 'Data tidak sah',
  SERVER_SIBUK: 'Server sibuk. Coba lagi.',
  JARINGAN: 'Tidak bisa menghubungi server. Periksa internet lalu coba lagi.'
};

async function api(body) {
  $('#status').textContent = 'Memuat…';
  let hasil;
  try {
    const res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // menghindari preflight
      body: JSON.stringify(body)
    });
    hasil = await res.json();
  } catch (e) {
    hasil = { ok: false, kode: 'JARINGAN' };
  }
  $('#status').textContent = hasil.ok ? 'Tersinkron' : 'Gagal';
  if (!hasil.ok) {
    const galat = new Error((PESAN[hasil.kode] || 'Terjadi kesalahan (' + hasil.kode + ')') +
      (typeof hasil.detail === 'string' ? ': ' + hasil.detail : ''));
    if (/^SESI_|AKUN_/.test(hasil.kode)) keluar(galat.message);
    throw galat;
  }
  return hasil;
}

async function tulis(action, isi) {
  const kunci = action + JSON.stringify(isi);
  if (!mutasi.has(kunci)) mutasi.set(kunci, crypto.randomUUID());
  const hasil = await api({ action, sesi, mutationId: mutasi.get(kunci), data: isi });
  mutasi.delete(kunci);
  return hasil;
}

/* ---------- Masuk dan keluar ---------- */

function keluar(pesan) {
  sesi = simpanan('sesi', null);
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  $('#aplikasi').hidden = true;
  $('#masuk').hidden = false;
  $('#pesan-masuk').textContent = pesan || '';
  tombolGoogle();
}

function tombolGoogle() {
  if (!window.google) { setTimeout(tombolGoogle, 200); return; }
  google.accounts.id.initialize({
    client_id: CONFIG.CLIENT_ID,
    callback: async (r) => {
      $('#pesan-masuk').textContent = 'Memeriksa akun…';
      try {
        const hasil = await api({ action: 'login', idToken: r.credential });
        sesi = simpanan('sesi', hasil.sesi);
        await muat();
      } catch (e) { $('#pesan-masuk').textContent = e.message; }
    }
  });
  google.accounts.id.renderButton($('#tombol-google'), { theme: 'outline', size: 'large' });
}

async function muat() {
  $('#masuk').hidden = true;
  $('#aplikasi').hidden = false;
  rute();
  const hasil = await api({ action: 'bootstrap', sesi });
  data = hasil;
  kelasId = data.kelas[0] && data.kelas[0].kelas_id;
  $('#nama-kelas').textContent = data.kelas[0] ? data.kelas[0].nama : 'Belum ada kelas';
  gambar();
  rute();
}

/* ---------- Tampilan ---------- */

function rute() {
  const hal = location.hash.slice(1) || 'siswa';
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.hash === '#' + hal) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $('#hal-siswa').hidden = hal !== 'siswa';
  $('#hal-presensi').hidden = hal !== 'presensi';
  $('#hal-nilai').hidden = hal !== 'nilai';
  $('#hal-lain').hidden = ['siswa', 'presensi', 'nilai'].includes(hal);
  const tautan = $('nav a[href="#' + hal + '"]');
  $('#judul-lain').textContent = tautan ? tautan.textContent : '';
  $('#keluar').hidden = hal !== 'lainnya';
  if (hal === 'presensi' && window.bukaPresensi) bukaPresensi();
  if (hal === 'nilai' && window.bukaNilai) bukaNilai();
}

function siswaKelas() {
  return data.siswa
    .filter((s) => s.kelas_id === kelasId)
    .sort((a, b) => (Number(a.no_absen) || 999) - (Number(b.no_absen) || 999) || a.nama.localeCompare(b.nama, 'id'));
}

function sel(teks, kelas) {
  const td = document.createElement('td');
  if (kelas) td.className = kelas;
  td.textContent = teks;
  return td;
}

function gambar() {
  const semua = siswaKelas();
  const q = $('#cari').value.trim().toLowerCase();
  const tampil = semua.filter((s) => !q || s.nama.toLowerCase().includes(q) || String(s.nis).includes(q));
  $('#jumlah').textContent = semua.length + ' siswa';
  $('#daftar').replaceChildren(...tampil.map((s) => {
    const tr = document.createElement('tr');
    const tombol = document.createElement('button');
    tombol.textContent = s.nama;
    tombol.onclick = () => bukaForm(s);
    const nama = document.createElement('td');
    nama.append(tombol);
    tr.append(sel(s.no_absen), nama, sel(s.nis, 'lebar'), sel(s.nisn, 'lebar'), sel(s.jk, 'lebar'));
    return tr;
  }));
  $('#kosong').hidden = tampil.length > 0;
  $('#kosong').textContent = semua.length ? 'Tidak ada yang cocok.' : 'Belum ada siswa. Tambahkan satu atau impor dari Excel.';
}

/* ---------- Tambah, ubah, hapus ---------- */

function bukaForm(siswa) {
  const form = $('#isian');
  form.reset();
  const nomor = siswaKelas().reduce((n, s) => Math.max(n, Number(s.no_absen) || 0), 0) + 1;
  dipilih = siswa || { siswa_id: 'SIS-' + crypto.randomUUID(), versi: 0, no_absen: nomor <= 99 ? nomor : '' };
  for (const k of ['nama', 'no_absen', 'nis', 'nisn', 'jk']) form.elements[k].value = dipilih[k] ?? '';
  $('#judul-form').textContent = siswa ? 'Ubah siswa' : 'Tambah siswa';
  $('#hapus').hidden = !siswa;
  form.querySelector('.galat').textContent = '';
  $('#form-siswa').showModal();
}

async function jalankan(dialog, tombol, kerja) {
  const galat = dialog.querySelector('.galat');
  galat.textContent = '';
  tombol.disabled = true;
  try { await kerja(); }
  catch (e) { galat.textContent = e.message; }
  tombol.disabled = false;
}

$('#isian').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = ev.target.elements;
  jalankan($('#form-siswa'), ev.submitter || $('#isian .utama'), async () => {
    await tulis('siswa.simpan', {
      kelas_id: kelasId, siswa_id: dipilih.siswa_id, versi: dipilih.versi,
      nama: f.nama.value.trim(), no_absen: f.no_absen.value,
      nis: f.nis.value.trim(), nisn: f.nisn.value.trim(), jk: f.jk.value
    });
    $('#form-siswa').close();
    await muat();
  });
});

$('#hapus').onclick = () => {
  if (!confirm('Hapus ' + dipilih.nama + ' dari daftar?')) return;
  jalankan($('#form-siswa'), $('#hapus'), async () => {
    await tulis('siswa.hapus', { siswa_id: dipilih.siswa_id, versi: dipilih.versi });
    $('#form-siswa').close();
    await muat();
  });
};

/* ---------- Impor Excel ---------- */

function muatSheetJS() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((ok, gagal) => {
    const s = document.createElement('script');
    s.src = SHEETJS;
    s.onload = ok;
    s.onerror = () => { s.remove(); gagal(new Error('Pustaka Excel tidak bisa dimuat. Periksa internet.')); };
    document.head.append(s);
  });
}

function bacaBaris(baris) {
  const kolom = {};
  for (const [k, v] of Object.entries(baris)) kolom[k.toLowerCase().replace(/[^a-z]/g, '')] = String(v).trim();
  let nisn = kolom.nisn || '';
  if (/^\d{8,9}$/.test(nisn)) nisn = nisn.padStart(10, '0'); // Excel sering membuang nol di depan
  return {
    siswa_id: 'SIS-' + crypto.randomUUID(),
    nama: kolom.nama || '', no_absen: kolom.noabsen || kolom.no || '',
    nis: kolom.nis || '', nisn, jk: (kolom.jk || kolom.lp || '').charAt(0).toUpperCase()
  };
}

$('#buka-impor').onclick = () => {
  impor = [];
  $('#berkas').value = '';
  $('#pratinjau').textContent = '';
  $('#form-impor .galat').textContent = '';
  $('#kirim-impor').disabled = true;
  $('#form-impor').showModal();
};

$('#templat').onclick = () => jalankan($('#form-impor'), $('#templat'), async () => {
  await muatSheetJS();
  const lembar = XLSX.utils.aoa_to_sheet([['No Absen', 'Nama', 'NIS', 'NISN', 'JK']]);
  const buku = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(buku, lembar, 'Siswa');
  XLSX.writeFile(buku, 'templat-siswa.xlsx');
});

$('#berkas').onchange = async (ev) => {
  const berkas = ev.target.files[0];
  const galat = $('#form-impor .galat');
  impor = [];
  galat.textContent = '';
  $('#pratinjau').textContent = '';
  $('#kirim-impor').disabled = true;
  if (!berkas) return;
  try {
    await muatSheetJS();
    const buku = XLSX.read(await berkas.arrayBuffer());
    const baris = XLSX.utils.sheet_to_json(buku.Sheets[buku.SheetNames[0]], { defval: '', raw: false });
    impor = baris.map(bacaBaris).filter((s) => s.nama);
    if (!impor.length) throw new Error('Tidak ada baris dengan kolom Nama.');
    if (impor.length > 200) throw new Error('Maksimal 200 siswa sekali impor.');
    $('#pratinjau').textContent = impor.length + ' siswa terbaca: ' + impor.slice(0, 3).map((s) => s.nama).join(', ') + (impor.length > 3 ? ', …' : '');
    $('#kirim-impor').disabled = false;
  } catch (e) {
    impor = [];
    galat.textContent = e.message;
  }
};

$('#kirim-impor').onclick = () => jalankan($('#form-impor'), $('#kirim-impor'), async () => {
  const hasil = await tulis('siswa.impor', { kelas_id: kelasId, daftar: impor });
  impor = [];
  $('#berkas').value = '';
  $('#pratinjau').textContent = hasil.ditambahkan + ' siswa ditambahkan.' +
    (hasil.dilewati.length ? ' Dilewati karena sudah ada: ' + hasil.dilewati.join(', ') : '');
  await muat();
}).then(() => { $('#kirim-impor').disabled = !impor.length; });

/* ---------- Mulai ---------- */

$('#tambah').onclick = () => bukaForm(null);
$('#cari').oninput = gambar;
$('#keluar').onclick = () => keluar('');
document.querySelectorAll('[data-tutup]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
addEventListener('hashchange', rute);

if (sesi) muat().catch((e) => { $('#status').textContent = e.message; });
else keluar('');
