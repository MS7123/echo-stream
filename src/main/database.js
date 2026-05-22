import Database from 'better-sqlite3'
import { app } from 'electron'
import { join } from 'path'

let db = null

export function initDatabase() {
  const dbPath = join(app.getPath('userData'), 'echostream.db')
  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  db.exec(`
    CREATE TABLE IF NOT EXISTS playlists (
      id         TEXT PRIMARY KEY,
      title      TEXT NOT NULL,
      cover_url  TEXT,
      media_count INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS songs (
      id          TEXT PRIMARY KEY,
      playlist_id TEXT NOT NULL,
      title       TEXT NOT NULL,
      artist      TEXT,
      cover_url   TEXT,
      duration    INTEGER DEFAULT 0,
      cid         INTEGER NOT NULL,
      FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE
    );
  `)

  return db
}

export function getDatabase() {
  return db
}

// ---- 歌单操作 ----

export function upsertPlaylist(id, title, coverUrl, mediaCount) {
  const stmt = db.prepare(`
    INSERT INTO playlists (id, title, cover_url, media_count)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      cover_url = excluded.cover_url,
      media_count = excluded.media_count
  `)
  stmt.run(id, title, coverUrl, mediaCount)
}

export function getAllPlaylists() {
  return db.prepare('SELECT * FROM playlists ORDER BY id DESC').all()
}

export function deletePlaylist(id) {
  const transaction = db.transaction((pid) => {
    db.prepare('DELETE FROM songs WHERE playlist_id = ?').run(pid)
    db.prepare('DELETE FROM playlists WHERE id = ?').run(pid)
  })
  transaction(id)
}

export function deleteSong(bvid) {
  db.prepare('DELETE FROM songs WHERE id = ?').run(bvid)
}

// ---- 歌曲操作 ----

export function importSongs(playlistId, songs) {
  const upsert = db.prepare(`
    INSERT INTO songs (id, playlist_id, title, artist, cover_url, duration, cid)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      playlist_id = excluded.playlist_id,
      title = excluded.title,
      artist = excluded.artist,
      cover_url = excluded.cover_url,
      duration = excluded.duration,
      cid = excluded.cid
  `)
  const transaction = db.transaction((songsArr) => {
    for (const s of songsArr) {
      upsert.run(s.id, playlistId, s.title, s.artist, s.coverUrl, s.duration, s.cid)
    }
  })
  transaction(songs)
}

export function getSongsByPlaylist(playlistId) {
  return db.prepare('SELECT * FROM songs WHERE playlist_id = ?').all(playlistId)
}

export function getAllSongs() {
  return db.prepare('SELECT * FROM songs').all()
}

export function getSongByBvid(bvid) {
  return db.prepare('SELECT * FROM songs WHERE id = ?').get(bvid)
}

export function closeDatabase() {
  if (db) {
    db.close()
    db = null
  }
}
