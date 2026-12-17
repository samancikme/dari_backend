const express = require('express');
const mongoose = require('mongoose');
const Slot = require('../models/Slot');
const Log = require('../models/Log');
const Patient = require('../models/Patient');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

const memorySlots = {};
const memoryLogs = {};
const memoryPatients = {};

const SLOT_COUNT = 14;

// Every slot starts empty. No demo medications: the device rings the motor for
// each slot that has a name and a time, so seeded fake drugs would trigger it.
function getEmptySlot(deviceId, slotNumber) {
  return {
    deviceId,
    device_id: deviceId,
    slotId: slotNumber,
    slot_number: slotNumber,
    medName: '',
    med_name: '',
    dispenseTime: '',
    time: '',
    dosage: '',
    status: 'empty',
    lastDispensedAt: null
  };
}

function getInitial14Slots(deviceId) {
  const slots = [];
  for (let i = 1; i <= SLOT_COUNT; i++) {
    slots.push(getEmptySlot(deviceId, i));
  }
  return slots;
}

// No demo log entries either.
function getInitialLogs() {
  return [];
}

// Limits keep GET /slots (which repeats every slot in `slots` and `data`) well under 32 KB.
const MAX_MED_NAME_LENGTH = 64;
const MAX_DOSAGE_LENGTH = 32;
const MAX_STATUS_LENGTH = 16;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE_PATTERN = /^\+[1-9]\d{7,14}$/;
const PHONE_MESSAGE = "phone +998901234567 ko'rinishida bo'lsin";

const PATIENT_FIELD_LIMITS = { patientName: 100, room: 50, condition: 200, notes: 500 };

router.get('/slots/:deviceId', async (req, res) => {
  const { deviceId } = req.params;

  try {
    if (mongoose.connection.readyState === 1) {
      const findSlots = () =>
        Slot.find({ $or: [{ deviceId }, { device_id: deviceId }] }).sort({ slotId: 1, slot_number: 1 }).lean();
      let slots = await findSlots();

      if (slots.length < SLOT_COUNT) {
        // Only add the slot numbers that are missing; never touch existing slots.
        const existing = new Set(slots.map(s => s.slot_number || s.slotId));
        const ops = [];
        for (let n = 1; n <= SLOT_COUNT; n++) {
          if (existing.has(n)) continue;
          const { deviceId: _d, slotId: _s, ...rest } = getEmptySlot(deviceId, n);
          // Upsert + $setOnInsert keeps concurrent GETs (device + frontend) from colliding.
          ops.push({
            updateOne: {
              filter: { deviceId, slotId: n },
              update: { $setOnInsert: rest },
              upsert: true
            }
          });
        }
        if (ops.length > 0) {
          await Slot.bulkWrite(ops, { ordered: false });
          slots = await findSlots();
        }
      }

      const normalizedSlots = slots.map(s => ({
        ...s,
        deviceId: s.deviceId || s.device_id,
        device_id: s.device_id || s.deviceId,
        slotId: s.slotId || s.slot_number,
        slot_number: s.slot_number || s.slotId,
        medName: s.medName || s.med_name || '',
        med_name: s.med_name || s.medName || '',
        dispenseTime: s.dispenseTime || s.time || '',
        time: s.time || s.dispenseTime || ''
      }));

      return res.json({ success: true, count: normalizedSlots.length, deviceId, slots: normalizedSlots, data: normalizedSlots });
    } else {
      if (!memorySlots[deviceId]) {
        memorySlots[deviceId] = getInitial14Slots(deviceId);
      }
      return res.json({
        success: true,
        count: memorySlots[deviceId].length,
        deviceId,
        slots: memorySlots[deviceId],
        data: memorySlots[deviceId]
      });
    }
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.put('/slots/:deviceId/:slotId', authenticateToken, async (req, res) => {
  const { deviceId, slotId } = req.params;
  const numSlotId = parseInt(slotId, 10);
  const { medName, med_name, dispenseTime, time, status, dosage } = req.body;

  const finalMedName = (med_name !== undefined ? med_name : medName);
  const finalTime = (time !== undefined ? time : dispenseTime);

  if (isNaN(numSlotId) || numSlotId < 1 || numSlotId > 14) {
    return res.status(400).json({ success: false, error: 'slotId must be a number between 1 and 14' });
  }

  const invalid = (message) => res.status(400).json({ success: false, error: 'Validation Error', message });
  if (finalMedName !== undefined && String(finalMedName).trim().length > MAX_MED_NAME_LENGTH) {
    return invalid(`med_name ${MAX_MED_NAME_LENGTH} belgidan oshmasligi kerak`);
  }
  if (finalTime !== undefined && String(finalTime).trim() !== '' && !TIME_PATTERN.test(String(finalTime).trim())) {
    return invalid("time HH:MM ko'rinishida bo'lsin (masalan 08:30)");
  }
  if (dosage !== undefined && String(dosage).trim().length > MAX_DOSAGE_LENGTH) {
    return invalid(`dosage ${MAX_DOSAGE_LENGTH} belgidan oshmasligi kerak`);
  }
  if (status !== undefined && String(status).length > MAX_STATUS_LENGTH) {
    return invalid(`status ${MAX_STATUS_LENGTH} belgidan oshmasligi kerak`);
  }

  try {
    const updateFields = {};
    if (finalMedName !== undefined) {
      updateFields.medName = String(finalMedName).trim();
      updateFields.med_name = String(finalMedName).trim();
    }
    if (finalTime !== undefined) {
      updateFields.dispenseTime = String(finalTime).trim();
      updateFields.time = String(finalTime).trim();
    }
    if (dosage !== undefined) updateFields.dosage = String(dosage).trim();
    if (status !== undefined && status !== '') {
      updateFields.status = status;
    } else if (finalMedName && String(finalMedName).trim() !== '') {
      updateFields.status = 'scheduled';
    } else {
      updateFields.status = 'empty';
    }

    let updatedSlot = null;

    if (mongoose.connection.readyState === 1) {
      updatedSlot = await Slot.findOneAndUpdate(
        { $or: [{ deviceId, slotId: numSlotId }, { device_id: deviceId, slot_number: numSlotId }] },
        { $set: { ...updateFields, deviceId, device_id: deviceId, slotId: numSlotId, slot_number: numSlotId } },
        { new: true, upsert: true }
      );
    } else {
      if (!memorySlots[deviceId]) {
        memorySlots[deviceId] = getInitial14Slots(deviceId);
      }
      const slotIndex = memorySlots[deviceId].findIndex(s => (s.slotId === numSlotId || s.slot_number === numSlotId));
      if (slotIndex !== -1) {
        memorySlots[deviceId][slotIndex] = {
          ...memorySlots[deviceId][slotIndex],
          ...updateFields,
          updatedAt: new Date()
        };
        updatedSlot = memorySlots[deviceId][slotIndex];
      }
    }

    return res.json({
      success: true,
      message: `Slot #${numSlotId} updated successfully`,
      data: updatedSlot,
      slot: updatedSlot
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.post('/logs', authenticateToken, async (req, res) => {
  const { deviceId, device_id, slotId, slot_number, medName, med_name, status = 'dispensed', nurseName } = req.body;
  const targetDeviceId = deviceId || device_id;
  const numSlotId = parseInt(slotId || slot_number, 10);
  const finalMedName = medName || med_name;

  if (!targetDeviceId || isNaN(numSlotId)) {
    return res.status(400).json({ success: false, error: 'deviceId and valid slotId required' });
  }

  const logPayload = {
    deviceId: targetDeviceId,
    device_id: targetDeviceId,
    slotId: numSlotId,
    slot_number: numSlotId,
    medName: finalMedName || `Slot #${numSlotId} Medication`,
    med_name: finalMedName || `Slot #${numSlotId} Medication`,
    status: 'dispensed',
    nurseName: nurseName || 'Hamshira Elena R.',
    timestamp: new Date()
  };

  try {
    let savedDoc = null;

    if (mongoose.connection.readyState === 1) {
      const newLog = new Log(logPayload);
      savedDoc = await newLog.save();

      await Slot.findOneAndUpdate(
        { $or: [{ deviceId: targetDeviceId, slotId: numSlotId }, { device_id: targetDeviceId, slot_number: numSlotId }] },
        { $set: { status: 'dispensed', lastDispensedAt: new Date() } }
      );
    } else {
      savedDoc = {
        _id: new mongoose.Types.ObjectId().toString(),
        ...logPayload
      };
      if (!memoryLogs[targetDeviceId]) {
        memoryLogs[targetDeviceId] = getInitialLogs();
      }
      memoryLogs[targetDeviceId].unshift(savedDoc);

      if (!memorySlots[targetDeviceId]) {
        memorySlots[targetDeviceId] = getInitial14Slots(targetDeviceId);
      }
      const slotIndex = memorySlots[targetDeviceId].findIndex(s => (s.slotId === numSlotId || s.slot_number === numSlotId));
      if (slotIndex !== -1) {
        memorySlots[targetDeviceId][slotIndex].status = 'dispensed';
        memorySlots[targetDeviceId][slotIndex].lastDispensedAt = new Date();
      }
    }

    return res.status(201).json({
      success: true,
      message: 'Dispense log created successfully',
      data: savedDoc,
      log: savedDoc
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/logs/:deviceId', async (req, res) => {
  const { deviceId } = req.params;

  try {
    let logs = [];
    if (mongoose.connection.readyState === 1) {
      logs = await Log.find({ $or: [{ deviceId }, { device_id: deviceId }] }).sort({ timestamp: -1 }).limit(50).lean();
    } else {
      if (!memoryLogs[deviceId]) {
        memoryLogs[deviceId] = getInitialLogs();
      }
      logs = memoryLogs[deviceId];
    }

    return res.json({ success: true, count: logs.length, deviceId, logs, data: logs });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

router.get('/patients', async (req, res) => {
  const patientsList = [
    {
      deviceId: 'ESP32-CUBE-01',
      device_id: 'ESP32-CUBE-01',
      patientName: 'Eshmuradov Anvar Olimovich',
      age: 64,
      room: '304-palata',
      condition: 'Kardiologiya bo\'limi'
    },
    {
      deviceId: 'ESP32-CUBE-02',
      device_id: 'ESP32-CUBE-02',
      patientName: 'Karimova Nodira Saidovna',
      age: 58,
      room: '305-palata',
      condition: 'Nevrologiya bo\'limi'
    },
    {
      deviceId: 'ESP32-CUBE-03',
      device_id: 'ESP32-CUBE-03',
      patientName: 'Qodirov Sanjar Baxtiyorovich',
      age: 42,
      room: '306-palata',
      condition: 'Xirurgiya bo\'limi'
    }
  ];

  return res.json({ success: true, data: patientsList, patients: patientsList });
});

router.get('/patients/:deviceId', async (req, res) => {
  const { deviceId } = req.params;
  const isSamandar = deviceId === 'samandar';

  const defaultPatient = {
    deviceId,
    device_id: deviceId,
    patientName: isSamandar ? 'Samandar (VITOCUBE IoT)' : 'Eshmuradov Anvar Olimovich',
    age: isSamandar ? 22 : 64,
    room: isSamandar ? 'qmustartupclub' : '304-palata',
    condition: isSamandar ? 'QMU Startup Club Bo\'limi' : 'Kardiologiya bo\'limi',
    phone: '',
    notes: 'Qurilma miyasi (ESP32 IoT) faol holatda.'
  };

  try {
    if (mongoose.connection.readyState === 1) {
      let patient = await Patient.findOne({ $or: [{ deviceId }, { device_id: deviceId }] }).lean();
      if (!patient) {
        patient = await Patient.create(defaultPatient);
      } else {
        const updates = {};
        if (!patient.room) updates.room = defaultPatient.room;
        if (patient.phone === undefined || patient.phone === null) updates.phone = '';
        if (Object.keys(updates).length > 0) {
          await Patient.updateOne({ _id: patient._id }, { $set: updates });
          patient = { ...patient, ...updates };
        }
      }
      return res.json({ success: true, data: patient, patient });
    } else {
      if (!memoryPatients[deviceId]) {
        memoryPatients[deviceId] = defaultPatient;
      }
      return res.json({ success: true, data: memoryPatients[deviceId], patient: memoryPatients[deviceId] });
    }
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

// PUT /api/patients/:deviceId — Bemor ma'lumotlarini yangilash (ism, telefon, yosh, palata, kasalligi)
router.put('/patients/:deviceId', authenticateToken, async (req, res) => {
  const { deviceId } = req.params;
  const { patientName, age, room, condition, phone, notes } = req.body;

  const validationError = (message) =>
    res.status(400).json({ success: false, error: 'Validation Error', message });

  const updateFields = {};
  if (patientName !== undefined) updateFields.patientName = String(patientName).trim();
  if (age !== undefined && !isNaN(Number(age))) updateFields.age = Number(age);
  if (room !== undefined) updateFields.room = String(room).trim();
  if (condition !== undefined) updateFields.condition = String(condition).trim();
  if (notes !== undefined) updateFields.notes = String(notes).trim();

  for (const [field, max] of Object.entries(PATIENT_FIELD_LIMITS)) {
    if (updateFields[field] !== undefined && updateFields[field].length > max) {
      return validationError(`${field} ${max} belgidan oshmasligi kerak`);
    }
  }

  if (phone !== undefined) {
    // Strip spaces, "-", "(" and ")" then require E.164 (+ and 8-15 digits). Empty is rejected.
    const cleanPhone = typeof phone === 'string' ? phone.replace(/[\s\-()]/g, '') : '';
    if (!PHONE_PATTERN.test(cleanPhone)) {
      return validationError(PHONE_MESSAGE);
    }
    updateFields.phone = cleanPhone;
  }

  if (Object.keys(updateFields).length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Validation Error',
      message: 'Kamida bitta maydon (patientName, age, room, condition, phone, notes) talab qilinadi.'
    });
  }

  try {
    if (mongoose.connection.readyState === 1) {
      const updated = await Patient.findOneAndUpdate(
        { $or: [{ deviceId }, { device_id: deviceId }] },
        { $set: { ...updateFields, deviceId, device_id: deviceId } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      ).lean();

      return res.json({
        success: true,
        message: 'Bemor ma\'lumotlari muvaffaqiyatli yangilandi',
        data: updated,
        patient: updated
      });
    } else {
      if (!memoryPatients[deviceId]) {
        memoryPatients[deviceId] = {
          deviceId,
          device_id: deviceId,
          patientName: '',
          age: 0,
          room: '',
          condition: '',
          phone: '',
          notes: ''
        };
      }
      memoryPatients[deviceId] = { ...memoryPatients[deviceId], ...updateFields, updatedAt: new Date() };
      return res.json({
        success: true,
        message: 'Bemor ma\'lumotlari yangilandi (in-memory)',
        data: memoryPatients[deviceId],
        patient: memoryPatients[deviceId]
      });
    }
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

module.exports = router;

