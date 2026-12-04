const FIREBASE_DB_URL = "https://ropin-profiles-default-rtdb.europe-west1.firebasedatabase.app";

const defaultSong = {
  title: "Starboy - The Weeknd",
  artist: "The Weeknd, Daft Punk",
  cover: "https://i.scdn.co/image/ab67616d0000b2734718e2b124579258be7bc452",
  audioUrl: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
  startTime: 10,
  duration: 10,
  gradientColors: ["#5b1424", "#1b2838", "#121316"]
};

let activeProfileId = null;
let loggedInUserId = null;
let currentSong = { ...defaultSong };
let audio = new Audio(currentSong.audioUrl);

let isPlaying = false;
let clipTimeout = null;
let clipStartTimestamp = 0;
let remainingClipMs = 0;
let pausedAtSec = null;
let wasPlayingBeforeTabHide = false;

// Separate audio instance for previewing clips inside the modal before saving
let modalPreviewAudio = new Audio();
let modalPreviewTimeout = null;
let isModalPreviewPlaying = false;

function getProfileUserIdFromUrl(urlStr = window.location.href) {
  const match = String(urlStr).match(/(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/users\/(\d+)\/profile/i);
  return match ? match[1] : null;
}

function getLoggedInUserId() {
  const metaUser = document.querySelector('meta[name="user-data"]');
  if (metaUser) {
    const idAttr = metaUser.getAttribute("data-userid");
    if (idAttr) return String(idAttr);
  }

  const headerProfileLink = document.querySelector('a[href*="/users/"][href*="/profile"]');
  if (headerProfileLink) {
    const m = headerProfileLink.getAttribute("href").match(/(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/users\/(\d+)\/profile/i);
    if (m) return m[1];
  }

  return null;
}

function getStorageKeyForProfile(profileId) {
  return profileId ? `rbxMusicNoteSong_user_${profileId}` : "rbxMusicNoteSong_default";
}

function isOwnProfile() {
  return Boolean(activeProfileId && loggedInUserId && activeProfileId === loggedInUserId);
}

async function fetchSongFromFirebase(profileId) {
  if (!profileId || !FIREBASE_DB_URL) return null;
  const endpoint = `${FIREBASE_DB_URL}/profiles/${encodeURIComponent(profileId)}.json`;
  const res = await fetch(endpoint);
  if (!res.ok) return null;
  const data = await res.json();
  if (!data || typeof data !== "object" || !data.title || !data.audioUrl) return null;
  return data;
}

async function pushSongToFirebase(profileId, songData) {
  if (!profileId || !FIREBASE_DB_URL) return false;
  const endpoint = `${FIREBASE_DB_URL}/profiles/${encodeURIComponent(profileId)}.json`;
  const payload = {
    title: String(songData.title || ""),
    artist: String(songData.artist || ""),
    cover: String(songData.cover || ""),
    audioUrl: String(songData.audioUrl || ""),
    startTime: Math.max(0, Number(songData.startTime) || 0),
    duration: Math.min(30, Math.max(1, Number(songData.duration) || 10)),
    gradientColors: Array.isArray(songData.gradientColors) ? songData.gradientColors.slice(0, 3) : defaultSong.gradientColors,
    updatedAt: Date.now()
  };

  const res = await fetch(endpoint, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  return res.ok;
}

// Extract 3 harmonious colors from the cover image via Canvas
function extractGradientFromCover(imageUrl) {
  return new Promise((resolve) => {
    const fallback = ["#23272e", "#16191e", "#101214"];
    if (!imageUrl) {
      resolve(fallback);
      return;
    }

    const img = new Image();
    img.crossOrigin = "Anonymous";

    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const size = 24;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, size, size);

        const data = ctx.getImageData(0, 0, size, size).data;
        const buckets = new Map();

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          const qr = Math.round(r / 32) * 32;
          const qg = Math.round(g / 32) * 32;
          const qb = Math.round(b / 32) * 32;
          const key = `${qr},${qg},${qb}`;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const score = 1 + sat * 3;

          const prev = buckets.get(key) || { r: 0, g: 0, b: 0, weight: 0 };
          prev.r += r * score;
          prev.g += g * score;
          prev.b += b * score;
          prev.weight += score;
          buckets.set(key, prev);
        }

        const sorted = Array.from(buckets.values())
          .sort((a, b) => b.weight - a.weight)
          .map((item) => {
            let r = Math.round(item.r / item.weight);
            let g = Math.round(item.g / item.weight);
            let b = Math.round(item.b / item.weight);
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            if (lum > 165) {
              const scale = 165 / lum;
              r = Math.round(r * scale);
              g = Math.round(g * scale);
              b = Math.round(b * scale);
            }
            return `rgb(${r}, ${g}, ${b})`;
          });

        if (sorted.length >= 3) {
          resolve([sorted[0], sorted[1], sorted[2]]);
        } else if (sorted.length === 2) {
          resolve([sorted[0], sorted[1], "#121418"]);
        } else if (sorted.length === 1) {
          resolve([sorted[0], "#1e2229", "#121418"]);
        } else {
          resolve(fallback);
        }
      } catch (_) {
        resolve(fallback);
      }
    };

    img.onerror = () => resolve(fallback);
    img.src = imageUrl;
  });
}

function applyBadgeGradient(badge, colors) {
  if (!badge) return;
  const list = Array.isArray(colors) && colors.length >= 3 ? colors : defaultSong.gradientColors;
  badge.style.setProperty("--bg-c1", list[0]);
  badge.style.setProperty("--bg-c2", list[1]);
  badge.style.setProperty("--bg-c3", list[2]);
}

async function loadSongForProfile(profileId) {
  stopAudio();
  pausedAtSec = null;
  wasPlayingBeforeTabHide = false;

  let localSaved = null;
  if (chrome?.storage?.local) {
    const key = getStorageKeyForProfile(profileId);
    const res = await new Promise((resolve) => {
      chrome.storage.local.get([key, "rbxMusicNoteSong"], resolve);
    });
    if (profileId !== activeProfileId) return;

    localSaved = res?.[key] || null;
    if (!localSaved && profileId && profileId === loggedInUserId && res?.rbxMusicNoteSong) {
      localSaved = res.rbxMusicNoteSong;
    }
  }

  let remoteSong = null;
  try {
    remoteSong = await fetchSongFromFirebase(profileId);
  } catch (_) {
    remoteSong = null;
  }

  if (profileId !== activeProfileId) return;

  const chosen = remoteSong || localSaved;

  if (chosen) {
    currentSong = { ...defaultSong, ...chosen };
    if (!chosen.gradientColors) {
      currentSong.gradientColors = await extractGradientFromCover(currentSong.cover);
    }
  } else if (profileId === loggedInUserId) {
    currentSong = { ...defaultSong };
  } else {
    currentSong = {
      title: "No song set",
      artist: `User ID: ${profileId}`,
      cover: defaultSong.cover,
      audioUrl: "",
      startTime: 0,
      duration: 0,
      gradientColors: ["#23272e", "#16191e", "#101214"]
    };
  }

  audio.src = currentSong.audioUrl || "";
  updateBadgeContent();
}

async function saveSong(newSong) {
  const colors = await extractGradientFromCover(newSong.cover);
  currentSong = { ...newSong, gradientColors: colors };
  stopAudio();
  pausedAtSec = null;
  stopModalPreview();
  audio.src = currentSong.audioUrl || "";
  updateBadgeContent();

  const targetId = activeProfileId || loggedInUserId;
  if (chrome?.storage?.local && targetId) {
    const key = getStorageKeyForProfile(targetId);
    chrome.storage.local.set({ [key]: currentSong });
  }

  if (targetId && isOwnProfile()) {
    try {
      await pushSongToFirebase(targetId, currentSong);
    } catch (_) {
      // Keep local copy even if network sync fails temporarily
    }
  }
}

function findProfileActionRow() {
  const targetTexts = new Set([
    "edit profile",
    "edit avatar",
    "add friend",
    "follow",
    "تحرير الملف الشخصي",
    "تحرير الأفاتار",
    "إضافة صديق",
    "متابعة"
  ]);

  const editBtn = Array.from(document.querySelectorAll('button, a')).find((el) => {
    const txt = (el.textContent || "").trim().toLowerCase();
    return targetTexts.has(txt);
  });

  if (!editBtn) return null;

  let current = editBtn.parentElement;
  for (let i = 0; i < 5 && current; i++) {
    const rect = current.getBoundingClientRect();
    if (rect.width >= 350 && rect.height >= 36 && rect.height <= 180) {
      return current;
    }
    current = current.parentElement;
  }

  return editBtn.parentElement;
}

function updateBadgeContent() {
  const badge = document.querySelector('.rbx-music-badge');
  if (!badge) return;

  applyBadgeGradient(badge, currentSong.gradientColors);

  const canEdit = isOwnProfile();
  const hasAudio = Boolean(currentSong.audioUrl);
  const endSec = Number(currentSong.startTime) + Number(currentSong.duration);
  const clipText = hasAudio
    ? `🎵 Clip: ${currentSong.startTime}s - ${endSec}s (${currentSong.duration}s)`
    : `No audio clip configured`;

  badge.innerHTML = `
    <img src="${escapeHtml(currentSong.cover)}" class="rbx-music-cover" alt="Cover">
    <div class="rbx-music-marquee">
      <span class="rbx-music-text">${escapeHtml(currentSong.title)}</span>
    </div>
    ${hasAudio ? `<span class="rbx-play-icon">▶</span>` : ``}
    <div class="rbx-visualizer">
      <div class="rbx-bar"></div>
      <div class="rbx-bar"></div>
      <div class="rbx-bar"></div>
    </div>
    ${canEdit ? `<button type="button" class="rbx-edit-btn" title="Choose song & clip">✎</button>` : ``}
    <div class="rbx-hover-card">
      <div class="rbx-hover-title">${escapeHtml(currentSong.title)}</div>
      <div class="rbx-hover-artist">${escapeHtml(currentSong.artist)}</div>
      <div class="rbx-hover-clip">${escapeHtml(clipText)}</div>
    </div>
  `;

  badge.onclick = (e) => {
    if (canEdit && e.target.closest('.rbx-edit-btn')) {
      e.stopPropagation();
      openEditModal();
      return;
    }
    if (!hasAudio) return;
    togglePlay(badge);
  };
}

function createMusicBadge() {
  const badge = document.createElement('div');
  badge.className = 'rbx-music-badge';
  document.body.appendChild(badge);
  updateBadgeContent();
  return badge;
}

function startPlaybackSegment(startSec, durationMs) {
  const badge = document.querySelector('.rbx-music-badge');
  if (!currentSong.audioUrl || durationMs <= 0) {
    stopAudio();
    return;
  }

  stopModalPreview();
  clearTimeout(clipTimeout);

  if (audio.src !== currentSong.audioUrl) {
    audio.src = currentSong.audioUrl;
  }

  audio.currentTime = Math.max(0, startSec);
  audio.play().catch(() => {});

  isPlaying = true;
  pausedAtSec = null;
  remainingClipMs = durationMs;
  clipStartTimestamp = Date.now();

  if (badge) badge.classList.add('playing');

  clipTimeout = setTimeout(() => {
    stopAudio(true);
  }, durationMs);
}

function togglePlay(badge) {
  if (!currentSong.audioUrl) return;

  if (!isPlaying) {
    const startSec = Math.max(0, Number(currentSong.startTime) || 0);
    const durSec = Math.max(1, Number(currentSong.duration) || 10);
    const resumeSec = pausedAtSec !== null ? pausedAtSec : startSec;
    const resumeMs = pausedAtSec !== null && remainingClipMs > 0 ? remainingClipMs : durSec * 1000;
    startPlaybackSegment(resumeSec, resumeMs);
  } else {
    pausePlaybackForTabSwitch(false);
  }
}

function pausePlaybackForTabSwitch(rememberForResume = true) {
  if (!isPlaying) return;

  const elapsedMs = Date.now() - clipStartTimestamp;
  remainingClipMs = Math.max(0, remainingClipMs - elapsedMs);
  pausedAtSec = audio.currentTime;

  audio.pause();
  clearTimeout(clipTimeout);
  isPlaying = false;
  wasPlayingBeforeTabHide = rememberForResume && remainingClipMs > 150;

  const badge = document.querySelector('.rbx-music-badge');
  if (badge) badge.classList.remove('playing');
}

function resumePlaybackAfterTabSwitch() {
  if (!wasPlayingBeforeTabHide || document.hidden || !activeProfileId || !currentSong.audioUrl) {
    return;
  }

  wasPlayingBeforeTabHide = false;
  const targetSec = pausedAtSec !== null ? pausedAtSec : Math.max(0, Number(currentSong.startTime) || 0);
  const targetMs = remainingClipMs > 150 ? remainingClipMs : Math.max(1, Number(currentSong.duration) || 10) * 1000;
  startPlaybackSegment(targetSec, targetMs);
}

function stopAudio(resetClipPosition = true) {
  audio.pause();
  isPlaying = false;
  clearTimeout(clipTimeout);

  if (resetClipPosition) {
    pausedAtSec = null;
    remainingClipMs = 0;
    wasPlayingBeforeTabHide = false;
  }

  const badge = document.querySelector('.rbx-music-badge');
  if (badge) badge.classList.remove('playing');
}

function stopModalPreview() {
  modalPreviewAudio.pause();
  isModalPreviewPlaying = false;
  clearTimeout(modalPreviewTimeout);
  const btn = document.querySelector('.rbx-test-btn');
  if (btn) {
    btn.classList.remove('playing');
    btn.textContent = "▶ Preview Clip";
  }
}

async function searchItunes(query) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&country=US&limit=6`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || [])
    .filter((item) => item.trackName && item.previewUrl)
    .map((item) => ({
      title: `${item.trackName} - ${item.artistName}`,
      artist: item.artistName || "Unknown Artist",
      cover: (item.artworkUrl100 || defaultSong.cover).replace("100x100", "300x300"),
      audioUrl: item.previewUrl,
      source: "iTunes"
    }));
}

async function searchDeezer(query) {
  const url = `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=6`;
  const res = await fetch(url);
  if (!res.ok) return [];
  const data = await res.json();
  return (data.data || [])
    .filter((item) => item.title && item.preview)
    .map((item) => ({
      title: `${item.title} - ${item.artist?.name || ""}`.trim(),
      artist: item.artist?.name || "Unknown Artist",
      cover: item.album?.cover_medium || item.album?.cover || defaultSong.cover,
      audioUrl: item.preview,
      source: "Deezer"
    }));
}

async function searchTracksCombined(query) {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const [itunesList, deezerList] = await Promise.allSettled([
    searchItunes(cleanQuery),
    searchDeezer(cleanQuery)
  ]);

  const combined = [];
  const seen = new Set();

  const addUnique = (list) => {
    for (const track of list) {
      const key = track.title.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(track);
      }
    }
  };

  if (itunesList.status === "fulfilled") addUnique(itunesList.value);
  if (deezerList.status === "fulfilled") addUnique(deezerList.value);

  return combined.slice(0, 8);
}

function openEditModal() {
  if (!isOwnProfile() || document.querySelector('.rbx-modal-backdrop')) return;
  stopAudio();
  stopModalPreview();

  let draftSong = { ...currentSong };

  const backdrop = document.createElement('div');
  backdrop.className = 'rbx-modal-backdrop';
  backdrop.innerHTML = `
    <div class="rbx-modal-box">
      <div class="rbx-modal-header">
        <div class="rbx-modal-title">Choose Song & Trim Clip</div>
        <button type="button" class="rbx-modal-close">&times;</button>
      </div>

      <div class="rbx-search-row">
        <input type="text" id="rbx-search-query" placeholder="Search for a song or artist...">
        <button type="button" class="rbx-search-btn" id="rbx-search-btn">Search</button>
      </div>

      <div class="rbx-search-status" id="rbx-search-status">Searches iTunes & Deezer and extracts cover colors automatically.</div>
      <div class="rbx-search-results" id="rbx-search-results"></div>

      <div class="rbx-selected-preview" id="rbx-selected-preview">
        Selected: <strong>${escapeHtml(draftSong.title)}</strong> (${escapeHtml(draftSong.artist)})
      </div>

      <div class="rbx-row-2">
        <div class="rbx-field">
          <label>Start Time (sec)</label>
          <input type="number" id="rbx-in-start" min="0" max="29" value="${Number(draftSong.startTime) || 0}">
        </div>
        <div class="rbx-field">
          <label>Duration (sec)</label>
          <input type="number" id="rbx-in-duration" min="1" max="30" value="${Number(draftSong.duration) || 10}">
        </div>
      </div>

      <div class="rbx-preview-row">
        <button type="button" class="rbx-test-btn" id="rbx-test-btn">▶ Preview Clip</button>
        <span class="rbx-duration-hint" id="rbx-duration-hint">Preview length: ~30s</span>
      </div>

      <div class="rbx-modal-actions">
        <button type="button" class="rbx-btn-cancel">Cancel</button>
        <button type="button" class="rbx-btn-save">Save</button>
      </div>
    </div>
  `;

  let isClosing = false;
  const closeModal = () => {
    if (isClosing) return;
    isClosing = true;
    stopModalPreview();
    backdrop.classList.remove('is-open');
    backdrop.classList.add('is-closing');
    setTimeout(() => {
      backdrop.remove();
    }, 230);
  };

  const searchInput = backdrop.querySelector('#rbx-search-query');
  const searchBtn = backdrop.querySelector('#rbx-search-btn');
  const statusEl = backdrop.querySelector('#rbx-search-status');
  const resultsEl = backdrop.querySelector('#rbx-search-results');
  const previewEl = backdrop.querySelector('#rbx-selected-preview');
  const testBtn = backdrop.querySelector('#rbx-test-btn');
  const hintEl = backdrop.querySelector('#rbx-duration-hint');
  const startInput = backdrop.querySelector('#rbx-in-start');
  const durationInput = backdrop.querySelector('#rbx-in-duration');

  const refreshPreviewText = () => {
    previewEl.innerHTML = `Selected: <strong>${escapeHtml(draftSong.title)}</strong> (${escapeHtml(draftSong.artist)})`;
  };

  modalPreviewAudio.onloadedmetadata = () => {
    if (Number.isFinite(modalPreviewAudio.duration) && modalPreviewAudio.duration > 0) {
      const totalSec = Math.floor(modalPreviewAudio.duration);
      hintEl.textContent = `Preview length: ${totalSec}s`;
      startInput.max = Math.max(0, totalSec - 1);
    }
  };

  testBtn.addEventListener('click', () => {
    if (isModalPreviewPlaying) {
      stopModalPreview();
      return;
    }

    const startSec = Math.max(0, Number(startInput.value) || 0);
    const durSec = Math.min(30, Math.max(1, Number(durationInput.value) || 10));

    if (modalPreviewAudio.src !== draftSong.audioUrl) {
      modalPreviewAudio.src = draftSong.audioUrl;
    }

    modalPreviewAudio.currentTime = startSec;
    modalPreviewAudio.play().catch(() => {});
    isModalPreviewPlaying = true;
    testBtn.classList.add('playing');
    testBtn.textContent = "⏹ Stop Preview";

    clearTimeout(modalPreviewTimeout);
    modalPreviewTimeout = setTimeout(() => {
      stopModalPreview();
    }, durSec * 1000);
  });

  const runSearch = async () => {
    const q = searchInput.value;
    if (!q.trim()) {
      statusEl.textContent = "Enter a song title or artist first.";
      return;
    }
    statusEl.textContent = "Searching iTunes & Deezer...";
    resultsEl.innerHTML = "";

    try {
      const tracks = await searchTracksCombined(q);
      if (!tracks.length) {
        statusEl.textContent = "No results found. Try searching with both song and artist.";
        return;
      }
      statusEl.textContent = `Found ${tracks.length} results — click one to select:`;

      tracks.forEach((track, index) => {
        const row = document.createElement('div');
        row.className = 'rbx-result-item';
        row.style.animationDelay = `${Math.min(index * 35, 240)}ms`;
        row.innerHTML = `
          <img src="${escapeHtml(track.cover)}" class="rbx-result-cover" alt="">
          <div class="rbx-result-meta">
            <div class="rbx-result-title">${escapeHtml(track.title)}</div>
            <div class="rbx-result-artist">${escapeHtml(track.artist)} • ${escapeHtml(track.source)}</div>
          </div>
        `;
        row.addEventListener('click', () => {
          stopModalPreview();
          resultsEl.querySelectorAll('.rbx-result-item').forEach((el) => el.classList.remove('selected'));
          row.classList.add('selected');
          draftSong = {
            ...draftSong,
            title: track.title,
            artist: track.artist,
            cover: track.cover,
            audioUrl: track.audioUrl
          };
          modalPreviewAudio.src = draftSong.audioUrl;
          refreshPreviewText();
        });
        resultsEl.appendChild(row);
      });
    } catch (_) {
      statusEl.textContent = "Search failed. Please check your internet connection.";
    }
  };

  searchBtn.addEventListener('click', runSearch);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  });

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelector('.rbx-modal-close').addEventListener('click', closeModal);
  backdrop.querySelector('.rbx-btn-cancel').addEventListener('click', closeModal);

  backdrop.querySelector('.rbx-btn-save').addEventListener('click', async () => {
    const updated = {
      ...draftSong,
      startTime: Math.max(0, Number(startInput.value) || 0),
      duration: Math.min(30, Math.max(1, Number(durationInput.value) || 10))
    };
    await saveSong(updated);
    closeModal();
  });

  document.body.appendChild(backdrop);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      backdrop.classList.add('is-open');
    });
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function positionMusicBadge() {
  const nextProfileId = getProfileUserIdFromUrl();
  const nextLoggedInId = getLoggedInUserId() || loggedInUserId;
  if (nextLoggedInId) loggedInUserId = nextLoggedInId;

  if (nextProfileId !== activeProfileId) {
    activeProfileId = nextProfileId;
    if (activeProfileId) {
      loadSongForProfile(activeProfileId);
    } else {
      stopAudio();
    }
  }

  const existing = document.querySelector('.rbx-music-badge');
  const row = activeProfileId ? findProfileActionRow() : null;

  if (!row) {
    if (existing) existing.style.display = 'none';
    return;
  }

  const badge = existing || createMusicBadge();
  badge.style.display = 'inline-flex';
  updateBadgeContent();

  if (badge.parentElement !== row) {
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.flexWrap = 'wrap';
    row.style.gap = '14px';

    if (row.children.length >= 2) {
      row.insertBefore(badge, row.children[1]);
    } else {
      row.appendChild(badge);
    }
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pausePlaybackForTabSwitch(true);
  } else {
    resumePlaybackAfterTabSwitch();
  }
});

window.addEventListener("pagehide", () => {
  stopAudio();
  stopModalPreview();
});

const observer = new MutationObserver(() => {
  const currentUrlId = getProfileUserIdFromUrl();
  const badge = document.querySelector('.rbx-music-badge');
  if (currentUrlId !== activeProfileId || (currentUrlId && (!badge || !badge.isConnected))) {
    positionMusicBadge();
  }
});

observer.observe(document.body, { childList: true, subtree: true });
positionMusicBadge();