// REVINANCE push-only service worker (scope /push-sw/). Used when the full offline app worker (/sw.js) cannot be ready quickly,
// e.g. right after "Add to Home Screen" on a slow connection or a phone almost out of storage (it has nothing to download).
// It controls no page: it only receives pushes and opens the app when one is tapped (same handler as the main worker).
importScripts('/push-handler.js');
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
