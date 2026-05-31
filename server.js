const express = require('express');
const cors = require('cors');
const youtubedl = require('youtube-dl-exec');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Serve static files from the current directory
app.use(express.static(path.join(__dirname, '.')));

// API to fetch metadata
app.get('/api/yt/info', async (req, res) => {
  const videoUrl = req.query.url;
  if (!videoUrl) {
    return res.status(400).json({ error: 'Missing YouTube URL' });
  }

  try {
    const info = await youtubedl(videoUrl, {
      dumpSingleJson: true,
      noWarnings: true,
      noCheckCertificate: true,
    });

    res.json({
      title: info.title,
      duration: info.duration,
      description: info.description,
      chapters: info.chapters || null,
      ext: info.ext
    });
  } catch (error) {
    console.error('Error fetching info:', error);
    res.status(500).json({ error: 'Failed to fetch video info.' });
  }
});

const fs = require('fs');
const downloadDir = path.join(__dirname, 'downloads');
if (!fs.existsSync(downloadDir)) {
  fs.mkdirSync(downloadDir);
}

// API to stream audio
app.get('/api/yt/download', (req, res) => {
  const videoUrl = req.query.url;
  if (!videoUrl) {
    return res.status(400).send('Missing YouTube URL');
  }

  // We ask yt-dlp to output the best audio format it can to stdout (-)
  const audioStream = youtubedl.exec(videoUrl, {
    extractAudio: true,
    audioFormat: 'mp3',
    audioQuality: 0,
    output: '-',
    noWarnings: true,
    noCheckCertificate: true,
  });

  // Set headers
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Content-Disposition', 'attachment; filename="audio.mp3"');

  // Pipe the yt-dlp stdout directly to the Express response
  audioStream.stdout.pipe(res);

  audioStream.stderr.on('data', (data) => {
    console.log(`[yt-dlp stderr] ${data}`);
  });

  audioStream.on('close', (code) => {
    if (code !== 0) {
      console.error(`yt-dlp process exited with code ${code}`);
      if (!res.headersSent) {
        res.status(500).send('Error downloading audio');
      }
    }
  });
});

// Server-Sent Events (SSE) endpoint for bulk downloading directly to disk
app.get('/api/yt/download-stream', (req, res) => {
  const videoUrl = req.query.url;
  const format = req.query.format || 'audio';
  
  if (!videoUrl) {
    return res.status(400).send('Missing YouTube URL');
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive'
  });

  const sendEvent = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  let ytFlags = {
    noWarnings: true,
    noCheckCertificate: true,
    newline: true, // helpful for parsing progress lines
    output: path.join(downloadDir, '%(title)s.%(ext)s'),
  };

  if (format === 'audio') {
    // Download native m4a audio directly to avoid needing native FFmpeg for extraction
    ytFlags.format = 'bestaudio[ext=m4a]/bestaudio';
  } else {
    // For video, download best video and audio
    // Note: if ffmpeg is missing, it will fallback to pre-merged 720p automatically
    ytFlags.format = 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best';
  }

  const dlStream = youtubedl.exec(videoUrl, ytFlags);

  dlStream.stdout.on('data', (data) => {
    const output = data.toString();
    const match = output.match(/\[download\]\s+([\d\.]+)%/);
    if (match && match[1]) {
      sendEvent('progress', { percent: parseFloat(match[1]) });
    } else if (output.includes('has already been downloaded')) {
      sendEvent('progress', { percent: 100 });
    }
  });

  dlStream.stderr.on('data', (data) => {
    console.log(`[yt-dlp bulk stderr] ${data.toString().trim()}`);
  });

  dlStream.on('close', (code) => {
    if (code === 0) {
      sendEvent('complete', { status: 'ok' });
    } else {
      sendEvent('error', { status: 'failed', code });
    }
    res.end();
  });

  req.on('close', () => {
    dlStream.kill('SIGKILL');
  });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log('Open this URL in your browser to use the app.');
});
