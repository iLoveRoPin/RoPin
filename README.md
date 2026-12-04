# RoPin

Add a dynamic, cover-reactive music clip badge to **Roblox** user profiles and share what you are listening to with other users.

## Features
- **Cross-User Music Sharing:** Save a song and trimmed audio clip to your profile (`userId`) using Firebase Realtime Database and see songs pinned on other users' profiles.
- **Cover-Reactive Mesh Gradient:** Extracts colors from the album cover and animates the badge gradient to match.
- **Song Search & Clip Trimming:** Search tracks via iTunes and Deezer, preview clips before saving, and set custom start time and duration.
- **Arabic & English Roblox Support:** Works with localized profile URLs (such as `/ar/users/.../profile`) and profile action buttons.
- **Smart Tab Playback:** Pauses when switching away from the tab and resumes cleanly when you return.

## Installation (Chrome & Edge)
1. Download `RoPin-1.0.0.zip` from the **Releases** section and extract it into a folder on your computer.
2. Open your browser extensions page:
   - **Google Chrome:** `chrome://extensions/`
   - **Microsoft Edge:** `edge://extensions/`
3. Enable **Developer mode**.
4. Click **Load unpacked** and select the extracted folder containing `manifest.json`.
5. Open any Roblox profile page (`/users/<id>/profile`) to see the **RoPin** badge.

## Notes
- Song metadata (`title`, `artist`, `cover`, `audioUrl`, `startTime`, `duration`, `gradientColors`) for a profile `userId` is stored in Firebase Realtime Database to sync across users, alongside local browser storage (`chrome.storage.local`).

thanks for using my little tool!<3