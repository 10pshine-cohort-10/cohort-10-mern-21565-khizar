/* global db, process */
// The official Mongo image runs this once on an empty data volume.
db.getSiblingDB('my_notes').createUser({
  user: 'notes',
  pwd: process.env.NOTES_DB_PASSWORD,
  roles: [{ role: 'readWrite', db: 'my_notes' }],
});
