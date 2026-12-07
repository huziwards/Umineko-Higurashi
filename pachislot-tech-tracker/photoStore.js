(function (root) {
  'use strict';

  const DB_NAME = 'pachislot_tech_db_v1';
  const STORE_NAME = 'photos';
  const DB_VERSION = 1;

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'recordId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function getPhotos(recordId) {
    if (!recordId) return [];
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(recordId);
        req.onsuccess = () => {
          resolve(req.result && Array.isArray(req.result.items) ? req.result.items : []);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      return [];
    }
  }

  async function setPhotos(recordId, items) {
    if (!recordId) return;
    const cleanItems = Array.isArray(items) ? items : [];
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        if (cleanItems.length === 0) {
          store.delete(recordId);
        } else {
          store.put({ recordId, items: cleanItems, updatedAt: Date.now() });
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore storage errors
    }
  }

  async function deletePhotos(recordId) {
    return setPhotos(recordId, []);
  }

  async function getAllPhotosMap() {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => {
          const map = {};
          for (const row of req.result || []) {
            if (row && row.recordId && Array.isArray(row.items)) {
              map[row.recordId] = row.items;
            }
          }
          resolve(map);
        };
        req.onerror = () => reject(req.error);
      });
    } catch {
      return {};
    }
  }

  async function clearAllPhotos() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // ignore
    }
  }

  function compressImageFile(file, maxDimension, quality) {
    const maxDim = maxDimension || 960;
    const q = quality || 0.72;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('File read error'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Image decode error'));
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', q);
          resolve({
            id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            dataUrl
          });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  root.PhotoStore = {
    getPhotos,
    setPhotos,
    deletePhotos,
    getAllPhotosMap,
    clearAllPhotos,
    compressImageFile
  };
}(typeof self !== 'undefined' ? self : this));
