// Runs the vito routes against a real (in-memory) MongoDB to cover the Mongoose code paths.
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const app = require('../server');
const Slot = require('../models/Slot');
const Patient = require('../models/Patient');
const { DEMO_TOKEN } = require('../middleware/auth');

const AUTH = { Authorization: `Bearer ${DEMO_TOKEN}` };
let mongod;
let dbAvailable = false;

// Needs a mongod binary that can run on this machine. If none can start (no network /
// incompatible binary) the suite is skipped with a loud warning, unless REQUIRE_DB_TESTS=1.
beforeAll(async () => {
  try {
    let timer;
    mongod = await Promise.race([
      MongoMemoryServer.create(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('mongod start timed out')), 60000); })
    ]).finally(() => clearTimeout(timer));
    await mongoose.connect(mongod.getUri());
    await Slot.init();
    await Patient.init();
    dbAvailable = true;
  } catch (err) {
    if (process.env.REQUIRE_DB_TESTS === '1') throw err;
    console.warn(`\n[SKIPPED] MongoDB integration tests did NOT run: ${err.message}\n`);
  }
}, 90000);

// Like `it`, but reports a skip instead of a silent pass when MongoDB is unavailable.
const dbIt = (name, fn) =>
  it(name, async () => {
    if (!dbAvailable) {
      console.warn(`[SKIPPED - no MongoDB] ${name}`);
      return;
    }
    await fn();
  });

afterAll(async () => {
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop();
});

describe('GET /api/slots/:deviceId (MongoDB)', () => {
  dbIt('creates 14 empty slots for a new device', async () => {
    const res = await request(app).get('/api/slots/DB-NEW');
    expect(res.statusCode).toBe(200);
    expect(res.body.slots).toHaveLength(14);
    res.body.slots.forEach((s, i) => {
      expect(s.slot_number).toBe(i + 1);
      expect(s.med_name).toBe('');
      expect(s.time).toBe('');
      expect(s.status).toBe('empty');
    });
    expect(await Slot.countDocuments({ deviceId: 'DB-NEW' })).toBe(14);
  });

  dbIt('only adds the missing slot numbers and keeps existing slots intact', async () => {
    const deviceId = 'DB-PARTIAL';
    await Slot.create([
      { deviceId, device_id: deviceId, slotId: 3, slot_number: 3, medName: 'Aspirin', med_name: 'Aspirin', dispenseTime: '08:00', time: '08:00', status: 'scheduled' },
      { deviceId, device_id: deviceId, slotId: 9, slot_number: 9, medName: 'Vit D', med_name: 'Vit D', dispenseTime: '21:15', time: '21:15', status: 'scheduled' }
    ]);
    const before = await Slot.find({ deviceId }).lean();

    const res = await request(app).get(`/api/slots/${deviceId}`);
    expect(res.body.slots).toHaveLength(14);
    expect(res.body.slots.map(s => s.slot_number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);

    const three = res.body.slots.find(s => s.slot_number === 3);
    expect(three.med_name).toBe('Aspirin');
    expect(three.time).toBe('08:00');
    expect(res.body.slots.find(s => s.slot_number === 9).med_name).toBe('Vit D');
    expect(res.body.slots.filter(s => s.med_name === '')).toHaveLength(12);

    // the originally existing documents were not recreated
    const after = await Slot.find({ _id: { $in: before.map(b => b._id) } }).lean();
    expect(after).toHaveLength(2);
  });

  dbIt('is safe under concurrent first requests (device + frontend)', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => request(app).get('/api/slots/DB-CONCURRENT'))
    );
    results.forEach(r => {
      expect(r.statusCode).toBe(200);
      expect(r.body.slots).toHaveLength(14);
    });
    expect(await Slot.countDocuments({ deviceId: 'DB-CONCURRENT' })).toBe(14);
  });

  dbIt('does not wipe a slot edited via PUT when the list is requested again', async () => {
    await request(app).get('/api/slots/DB-EDIT');
    const put = await request(app).put('/api/slots/DB-EDIT/4').set(AUTH).send({ med_name: 'Metformin', time: '09:30' });
    expect(put.statusCode).toBe(200);
    const res = await request(app).get('/api/slots/DB-EDIT');
    const slot = res.body.slots.find(s => s.slot_number === 4);
    expect(slot.med_name).toBe('Metformin');
    expect(slot.time).toBe('09:30');
  });
});

describe('Patients phone (MongoDB)', () => {
  dbIt('stores the cleaned phone and keeps it across later reads/updates', async () => {
    const id = 'DB-PHONE';
    const put = await request(app).put(`/api/patients/${id}`).set(AUTH).send({ phone: '+998 (90) 123-45-67', patientName: 'Test' });
    expect(put.statusCode).toBe(200);
    expect((await Patient.findOne({ deviceId: id }).lean()).phone).toBe('+998901234567');

    await request(app).get(`/api/patients/${id}`);
    await request(app).put(`/api/patients/${id}`).set(AUTH).send({ room: '5' });
    const get = await request(app).get(`/api/patients/${id}`);
    expect(get.body.patient.phone).toBe('+998901234567');
    expect((await Patient.findOne({ deviceId: id }).lean()).phone).toBe('+998901234567');
  });

  dbIt('GET of a new patient includes an (empty) phone field', async () => {
    const res = await request(app).get('/api/patients/DB-PHONE-NEW');
    expect(res.body.patient).toHaveProperty('phone', '');
  });
});

describe('Logs (MongoDB)', () => {
  dbIt('has no demo log entries and records a real one', async () => {
    const empty = await request(app).get('/api/logs/DB-LOGS');
    expect(empty.body.count).toBe(0);

    const post = await request(app).post('/api/logs').set(AUTH).send({ deviceId: 'DB-LOGS', slotId: 2, medName: 'X' });
    expect(post.statusCode).toBe(201);
    const after = await request(app).get('/api/logs/DB-LOGS');
    expect(after.body.count).toBe(1);
  });
});
