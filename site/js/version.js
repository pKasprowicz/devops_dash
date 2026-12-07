// The app version. tools/release.py bumps VERSION; the Pages workflow fills in
// BUILD and writes the same data to version.json, which open pages poll to
// notice a newer deployment.
export const VERSION = '2.4.1';
export const BUILD = { commit: '', built: '' };
