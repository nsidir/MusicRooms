// seed.js
const { seed } = require('drizzle-seed');
const { db } = require('./index');
const schema = require('./schema');

async function runSeed() {
  try {
    await seed(db, { users: schema.users });
    console.log('Seeding complete.');
  } catch (error) {
    console.error('Seeding failed:', error);
  } finally {
    process.exit(0);
  }
}

runSeed();