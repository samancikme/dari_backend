const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../server');
const { JWT_SECRET, DEMO_TOKEN } = require('../middleware/auth');

const AUTH = { Authorization: `Bearer ${DEMO_TOKEN}` };

describe('VITO CUBE IoT Medical Dispenser Endpoints', () => {
  const testDevice = 'TEST-CUBE-99';

  describe('GET /api/slots/:deviceId (public, device-facing)', () => {
    it('returns 14 empty slots (no demo medications) with the device fields', async () => {
      const res = await request(app).get(`/api/slots/${testDevice}`);

      expect(res.statusCode).toEqual(200);
      expect(res.body.success).toBe(true);
      expect(res.body.count).toEqual(14);
      expect(res.body.slots).toHaveLength(14);
      expect(Array.isArray(res.body.data)).toBe(true);

      res.body.slots.forEach((slot, i) => {
        expect(slot.slot_number).toBe(i + 1);
        expect(typeof slot.med_name).toBe('string');
        expect(typeof slot.time).toBe('string');
        // frontend fields stay
        expect(slot.slotId).toBe(i + 1);
        expect(slot.medName).toBe('');
        expect(slot.status).toBe('empty');
      });
      expect(res.body.slots.every(s => s.med_name === '' && s.time === '')).toBe(true);
    });

    it.each(['ESP32-CUBE-01', 'ESP32-CUBE-02', 'ESP32-CUBE-03'])(
      'has no demo medications for %s',
      async (deviceId) => {
        const res = await request(app).get(`/api/slots/${deviceId}`);
        expect(res.statusCode).toBe(200);
        expect(res.body.slots).toHaveLength(14);
        expect(res.body.slots.every(s => s.med_name === '' && s.time === '' && s.status === 'empty')).toBe(true);
      }
    );

    it('needs no token', async () => {
      const res = await request(app).get(`/api/slots/${testDevice}`);
      expect(res.statusCode).toBe(200);
    });
  });

  describe('PUT /api/slots/:deviceId/:slotId', () => {
    it('rejects requests without a token (401)', async () => {
      const res = await request(app).put(`/api/slots/${testDevice}/5`).send({ medName: 'X' });
      expect(res.statusCode).toBe(401);
    });

    it('rejects an invalid token (403)', async () => {
      const res = await request(app)
        .put(`/api/slots/${testDevice}/5`)
        .set('Authorization', 'Bearer not-a-real-token')
        .send({ medName: 'X' });
      expect(res.statusCode).toBe(403);
    });

    it('updates slot #5 and the device then sees slot_number/med_name/time', async () => {
      const res = await request(app)
        .put(`/api/slots/${testDevice}/5`)
        .set(AUTH)
        .send({ medName: 'Amoxicillin 500mg', dispenseTime: '14:30', dosage: '1 Capsule', status: 'scheduled' });

      expect(res.statusCode).toEqual(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.medName).toEqual('Amoxicillin 500mg');
      expect(res.body.data.dispenseTime).toEqual('14:30');
      expect(res.body.data.status).toEqual('scheduled');

      const get = await request(app).get(`/api/slots/${testDevice}`);
      const slot = get.body.slots.find(s => s.slot_number === 5);
      expect(slot.med_name).toBe('Amoxicillin 500mg');
      expect(slot.time).toBe('14:30');
      expect(get.body.slots).toHaveLength(14);
    });

    it('accepts snake_case body from the frontend too', async () => {
      const res = await request(app)
        .put(`/api/slots/${testDevice}/6`)
        .set(AUTH)
        .send({ med_name: 'Aspirin', time: '08:00' });
      expect(res.statusCode).toBe(200);
      expect(res.body.data.med_name).toBe('Aspirin');
      expect(res.body.data.time).toBe('08:00');
    });

    it('returns 400 if slotId is invalid (>14)', async () => {
      const res = await request(app).put(`/api/slots/${testDevice}/99`).set(AUTH).send({ medName: 'Test' });
      expect(res.statusCode).toEqual(400);
      expect(res.body.success).toBe(false);
    });

    it.each([['8:00'], ['25:00'], ['08:60'], ['08:00:00'], ['abc']])('rejects time %s (400)', async (time) => {
      const res = await request(app).put(`/api/slots/${testDevice}/7`).set(AUTH).send({ medName: 'A', time });
      expect(res.statusCode).toBe(400);
      expect(res.body.error).toBe('Validation Error');
    });

    it('allows clearing a slot (empty name and time)', async () => {
      const res = await request(app).put(`/api/slots/${testDevice}/7`).set(AUTH).send({ medName: '', time: '' });
      expect(res.statusCode).toBe(200);
      expect(res.body.data.status).toBe('empty');
    });

    it('rejects an over-long medication name (400)', async () => {
      const res = await request(app)
        .put(`/api/slots/${testDevice}/7`)
        .set(AUTH)
        .send({ medName: 'x'.repeat(65), time: '08:00' });
      expect(res.statusCode).toBe(400);
    });

    it('keeps GET /slots under 32 KB even when every slot is filled to the limits', async () => {
      const device = 'SIZE-TEST-DEVICE';
      for (let i = 1; i <= 14; i++) {
        const r = await request(app)
          .put(`/api/slots/${device}/${i}`)
          .set(AUTH)
          .send({ medName: 'Я'.repeat(64), time: '23:59', dosage: 'д'.repeat(32), status: 'scheduled' });
        expect(r.statusCode).toBe(200);
      }
      const res = await request(app).get(`/api/slots/${device}`);
      expect(Buffer.byteLength(res.text, 'utf8')).toBeLessThan(32 * 1024);
    });
  });

  describe('POST /api/logs & GET /api/logs/:deviceId', () => {
    const logPayload = { deviceId: testDevice, slotId: 5, medName: 'Amoxicillin 500mg', status: 'dispensed' };

    it('rejects POST without a token (401)', async () => {
      const res = await request(app).post('/api/logs').send(logPayload);
      expect(res.statusCode).toBe(401);
    });

    it('starts with an empty history (no demo logs)', async () => {
      const res = await request(app).get('/api/logs/ESP32-CUBE-01');
      expect(res.statusCode).toBe(200);
      expect(res.body.count).toBe(0);
      expect(res.body.logs).toEqual([]);
    });

    it('records a dispense log and retrieves the history stream', async () => {
      const postRes = await request(app).post('/api/logs').set(AUTH).send(logPayload);
      expect(postRes.statusCode).toEqual(201);
      expect(postRes.body.success).toBe(true);
      expect(postRes.body.data.medName).toEqual('Amoxicillin 500mg');

      const getRes = await request(app).get(`/api/logs/${testDevice}`);
      expect(getRes.statusCode).toEqual(200);
      expect(getRes.body.count).toBeGreaterThan(0);
      expect(getRes.body.data[0].medName).toEqual('Amoxicillin 500mg');
    });
  });

  describe('GET /api/patients/:deviceId (public)', () => {
    it('returns the patient profile including phone', async () => {
      const res = await request(app).get(`/api/patients/${testDevice}`);
      expect(res.statusCode).toEqual(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveProperty('patientName');
      expect(res.body.patient).toHaveProperty('phone');
    });
  });

  describe('PUT /api/patients/:deviceId', () => {
    const device = 'PHONE-TEST-DEVICE';
    const put = (body, headers = AUTH) => request(app).put(`/api/patients/${device}`).set(headers).send(body);

    it('rejects requests without a token (401)', async () => {
      const res = await put({ phone: '+998901234567' }, {});
      expect(res.statusCode).toBe(401);
    });

    it('accepts a valid phone and the next GET returns it unchanged', async () => {
      const res = await put({ phone: '+998901234567' });
      expect(res.statusCode).toBe(200);
      expect(res.body.patient.phone).toBe('+998901234567');

      // a later update without phone must not touch it
      await put({ room: '12-palata' });
      const get = await request(app).get(`/api/patients/${device}`);
      expect(get.body.patient.phone).toBe('+998901234567');
      expect(get.body.patient.room).toBe('12-palata');
    });

    it('cleans spaces, dashes and parentheses before saving', async () => {
      const res = await put({ phone: '+998 (90) 123-45-67' });
      expect(res.statusCode).toBe(200);
      expect(res.body.patient.phone).toBe('+998901234567');
    });

    it.each([
      ['no plus sign', '998901234567'],
      ['too short', '+99890'],
      ['too long', '+9989012345678901'],
      ['leading zero country code', '+0901234567'],
      ['letters', '+99890abc4567'],
      ['empty string', ''],
      ['blank string', '   '],
      ['only separators', '(-)'],
      ['null', null],
      ['number', 998901234567],
      ['array', ['+998901234567']]
    ])('rejects %s with 400 and the exact message', async (_name, phone) => {
      const before = await request(app).get(`/api/patients/${device}`);
      const res = await put({ phone });
      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({
        success: false,
        error: 'Validation Error',
        message: "phone +998901234567 ko'rinishida bo'lsin"
      });
      const after = await request(app).get(`/api/patients/${device}`);
      expect(after.body.patient.phone).toBe(before.body.patient.phone);
    });

    it('rejects an over-long note (400)', async () => {
      const res = await put({ notes: 'x'.repeat(501) });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('Production hardening', () => {
    afterEach(() => {
      process.env.NODE_ENV = 'test';
    });

    it('rejects the demo token when NODE_ENV=production (403)', async () => {
      process.env.NODE_ENV = 'production';
      const res = await request(app).put('/api/patients/PROD-DEVICE').set(AUTH).send({ phone: '+998901234567' });
      expect(res.statusCode).toBe(403);
    });

    it('still accepts a properly signed JWT in production', async () => {
      process.env.NODE_ENV = 'production';
      const token = jwt.sign({ username: 'real.nurse' }, JWT_SECRET, { expiresIn: '1h' });
      const res = await request(app)
        .put('/api/patients/PROD-DEVICE')
        .set('Authorization', `Bearer ${token}`)
        .send({ phone: '+998901234567' });
      expect(res.statusCode).toBe(200);
    });
  });
});
