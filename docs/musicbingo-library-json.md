Here's the schema for your master library file. I'd recommend calling it `library.json` and placing it at the root of your music folder.

```json
{
  "name": "My Music Bingo Library",
  "version": 1,
  "categories": {
    "Classic Rock": {
      "folder": "Classic Rock",
      "songs": [
        {
          "id": "dont-stop-believin",
          "title": "Don't Stop Believin'",
          "artist": "Journey",
          "year": 1981,
          "filename": "Journey - Don't Stop Believin'.mp3",
          "clip_start_ms": 0,
          "clip_end_ms": 30000,
          "title_sung_ms": 62000
        }
      ]
    },
    "80s Pop": {
      "folder": "80s Pop",
      "songs": [
        {
          "id": "take-on-me",
          "title": "Take On Me",
          "artist": "a-ha",
          "year": 1985,
          "filename": "a-ha - Take On Me.mp3",
          "clip_start_ms": 5000,
          "clip_end_ms": 35000,
          "title_sung_ms": 48000
        }
      ]
    }
  }
}
```

**Field definitions:**

| Field | Required | Description |
|-------|----------|-------------|
| `name` | no | Label for your library (displayed in UI) |
| `version` | no | Schema version, always `1` for now |
| `categories` | **yes** | Object keyed by category name |
| `categories.*.folder` | **yes** | Subfolder name relative to where `library.json` lives |
| `categories.*.songs` | **yes** | Array of songs in that category |
| `songs[].id` | **yes** | Unique slug (lowercase, hyphens). Must be unique across ALL categories |
| `songs[].title` | **yes** | Display title |
| `songs[].artist` | **yes** | Display artist |
| `songs[].year` | no | Release year |
| `songs[].filename` | **yes** | Exact filename inside the category folder |
| `songs[].clip_start_ms` | **yes** | Where to start playback (ms). Use `0` if unsure |
| `songs[].clip_end_ms` | **yes** | Where to stop playback (ms). ~30s after start is typical |
| `songs[].title_sung_ms` | no | When the song title is sung in lyrics (for future "hint" feature). Omit if not applicable |

**How it works with your folder structure:**

```
D:\Music Bingo\
├── library.json          ← you point the app here
├── Classic Rock\
│   ├── Journey - Don't Stop Believin'.mp3
│   └── Queen - Bohemian Rhapsody.mp3
├── 80s Pop\
│   ├── a-ha - Take On Me.mp3
│   └── Cyndi Lauper - Girls Just Want to Have Fun.mp3
├── Party Anthems\
│   └── ...
```

The app resolves each song's full path as: `<directory containing library.json>/<folder>/<filename>`

**Rules:**
- A song can appear in **multiple categories** (just add it to each category's array with the same `id` — the file only needs to exist in one folder, and `folder`/`filename` tells the app where)
- `id` must be globally unique — if the same song is in two categories, use the same `id` so the engine knows it's the same track
- `clip_start_ms` and `clip_end_ms` define the ~30-second clip players hear. You can fine-tune these later; just put rough values to start
- Filenames are **exact match** — whatever you name the file, put that exact string in `filename`

Want me to update the app code to load from this format now, or do you want to build out your library first?