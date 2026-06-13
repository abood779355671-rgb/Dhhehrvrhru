const express = require('express');
const cors = require('cors');
const { exec, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const app = express();
const PORT = process.env.PORT || 3001;

// ── CORS: غيّر الدومين لدومينك الحقيقي في الإنتاج ──
app.use(cors({ origin: '*' }));
app.use(express.json());

// ── تحقق من وجود yt-dlp ──
function checkYtDlp() {
  return new Promise((resolve) => {
    exec('yt-dlp --version', (err, stdout) => {
      resolve(!err ? stdout.trim() : null);
    });
  });
}

// ── المنصات المدعومة ──
const SUPPORTED = [
  'youtube.com', 'youtu.be',
  'tiktok.com',
  'instagram.com',
  'facebook.com', 'fb.watch',
  'twitter.com', 'x.com',
  'vimeo.com',
  'dailymotion.com'
];

function isSupported(url) {
  try {
    const host = new URL(url).hostname.replace('www.', '');
    return SUPPORTED.some(s => host.includes(s));
  } catch { return false; }
}

// ════════════════════════════════════════
// GET /info?url=...  ← جلب معلومات الفيديو
// ════════════════════════════════════════
app.get('/info', async (req, res) => {
  const { url } = req.query;

  if (!url) return res.status(400).json({ error: 'URL مطلوب' });
  if (!isSupported(url)) return res.status(400).json({ error: 'المنصة غير مدعومة' });

  const args = [
    '--dump-json',
    '--no-playlist',
    '--no-warnings',
    '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    url
  ];

  exec(`yt-dlp ${args.map(a => `"${a}"`).join(' ')}`, { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) {
      console.error('yt-dlp error:', stderr);
      if (stderr.includes('Private video')) return res.status(403).json({ error: 'الفيديو خاص' });
      if (stderr.includes('not available')) return res.status(404).json({ error: 'الفيديو غير متاح' });
      return res.status(500).json({ error: 'فشل جلب بيانات الفيديو' });
    }

    try {
      const data = JSON.parse(stdout);

      // بناء قائمة الصيغ
      const videoFormats = [];
      const audioFormats = [];
      const seenV = new Set();
      const seenA = new Set();

      // الصيغ المرغوبة بالترتيب
      const wantedRes = ['2160', '1440', '1080', '720', '480', '360', '240'];
      const labelMap = { '2160':'4K', '1440':'2K', '1080':'1080p', '720':'720p', '480':'480p', '360':'360p', '240':'240p' };

      (data.formats || []).forEach(f => {
        if (f.vcodec && f.vcodec !== 'none' && f.acodec && f.acodec !== 'none') {
          const h = String(f.height || '');
          if (wantedRes.includes(h) && !seenV.has(h)) {
            seenV.add(h);
            videoFormats.push({
              format_id: f.format_id,
              quality: labelMap[h] || h + 'p',
              size: f.filesize ? formatSize(f.filesize) : '~',
              ext: f.ext || 'mp4',
              type: 'video'
            });
          }
        }
        if (f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none')) {
          const abr = Math.round(f.abr || 0);
          const key = abr > 0 ? String(abr) : f.format_id;
          if (!seenA.has(key) && audioFormats.length < 3) {
            seenA.add(key);
            audioFormats.push({
              format_id: f.format_id,
              quality: abr > 0 ? `${abr}kbps` : 'MP3',
              size: f.filesize ? formatSize(f.filesize) : '~',
              ext: 'mp3',
              type: 'audio'
            });
          }
        }
      });

      // fallback إذا لم تُوجد صيغ مدمجة
      if (videoFormats.length === 0) {
        videoFormats.push({ format_id: 'bestvideo+bestaudio/best', quality: 'أفضل جودة', size: '~', ext: 'mp4', type: 'video' });
      }
      if (audioFormats.length === 0) {
        audioFormats.push({ format_id: 'bestaudio', quality: 'MP3', size: '~', ext: 'mp3', type: 'audio' });
      }

      res.json({
        title: data.title || 'فيديو',
        thumbnail: data.thumbnail || '',
        duration: formatDuration(data.duration),
        channel: data.uploader || data.channel || '',
        views: data.view_count || 0,
        formats: [...videoFormats, ...audioFormats]
      });
    } catch (e) {
      res.status(500).json({ error: 'خطأ في تحليل البيانات' });
    }
  });
});

// ════════════════════════════════════════
// GET /download?url=...&format_id=...&ext=...
// ════════════════════════════════════════
app.get('/download', (req, res) => {
  const { url, format_id, ext, title } = req.query;

  if (!url || !format_id) return res.status(400).json({ error: 'بيانات ناقصة' });
  if (!isSupported(url)) return res.status(400).json({ error: 'المنصة غير مدعومة' });

  const isAudio = ext === 'mp3';
  const safeTitle = (title || 'video').replace(/[^\w\u0600-\u06FF\s-]/g, '').trim().slice(0, 60).replace(/\s+/g, '_');
  const fileName = `vidssave_${safeTitle}.${isAudio ? 'mp3' : 'mp4'}`;
  const tmpFile = path.join(os.tmpdir(), `vs_${Date.now()}_${Math.random().toString(36).slice(2)}.${isAudio ? 'mp3' : 'mp4'}`);

  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  res.setHeader('Content-Type', isAudio ? 'audio/mpeg' : 'video/mp4');

  const args = isAudio
    ? ['-x', '--audio-format', 'mp3', '--audio-quality', '0', '-f', format_id, '-o', tmpFile, '--no-playlist', url]
    : ['-f', format_id, '--merge-output-format', 'mp4', '-o', tmpFile, '--no-playlist', url];

  const ytdlp = spawn('yt-dlp', args);
  let errOutput = '';

  ytdlp.stderr.on('data', d => { errOutput += d.toString(); });

  ytdlp.on('close', (code) => {
    if (code !== 0 || !fs.existsSync(tmpFile)) {
      console.error('yt-dlp failed:', errOutput);
      if (!res.headersSent) res.status(500).json({ error: 'فشل التنزيل' });
      return;
    }

    const stat = fs.statSync(tmpFile);
    res.setHeader('Content-Length', stat.size);

    const stream = fs.createReadStream(tmpFile);
    stream.pipe(res);
    stream.on('end', () => { try { fs.unlinkSync(tmpFile); } catch {} });
    stream.on('error', () => { try { fs.unlinkSync(tmpFile); } catch {} });
    req.on('close', () => { try { fs.unlinkSync(tmpFile); } catch {} });
  });
});

// ════════════════════════════════════════
// GET /health  ← فحص سريع
// ════════════════════════════════════════
app.get('/health', async (req, res) => {
  const version = await checkYtDlp();
  res.json({ status: 'ok', yt_dlp: version || 'not found' });
});

// ── أدوات مساعدة ──
function formatSize(bytes) {
  if (!bytes) return '~';
  if (bytes > 1e9) return (bytes / 1e9).toFixed(1) + ' GB';
  if (bytes > 1e6) return (bytes / 1e6).toFixed(0) + ' MB';
  return (bytes / 1e3).toFixed(0) + ' KB';
}
function formatDuration(sec) {
  if (!sec) return '--:--';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`
    : `${m}:${String(s).padStart(2,'0')}`;
}

app.listen(PORT, () => console.log(`✅ VidsSave backend running on port ${PORT}`));
