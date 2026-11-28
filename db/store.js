const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = path.join(__dirname, 'data.json');

const DEFAULT_STATE = {
  config: {
    instituteName: 'National Institute of Technology & Management',
    examTitle: 'End Semester Final Examinations 2026',
    startDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    invigilatorsPerRoom: 2,
    skipSundays: true,
    shifts: [
      { id: 'shift_1', name: 'Morning Shift', time: '09:30 AM – 12:30 PM' },
      { id: 'shift_2', name: 'Afternoon Shift', time: '01:30 PM – 04:30 PM' }
    ],
    rules: {
      preventSameCourse: true,
      preventSameBatch: true,
      preventSameSession: true,
      checkDiagonals: true,
      benchGapMode: 'standard' // 'standard' (all seats) or 'alternate'
    }
  },
  admin: {
    pinHash: crypto.createHash('sha256').update('admin123').digest('hex'),
    salt: 'exam_manager_salt_v1'
  },
  students: [],
  rooms: [],
  subjects: [],
  teachers: [],
  generatedData: null, // Holds latest compiled schedule, seating maps, duty roster
  lastGeneratedAt: null
};

class Store {
  constructor() {
    this.state = this.load();
    this.activeTokens = new Set();
  }

  load() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        return { ...DEFAULT_STATE, ...JSON.parse(raw) };
      }
    } catch (err) {
      console.error('[Store] Failed to load data.json, using defaults:', err.message);
    }
    return JSON.parse(JSON.stringify(DEFAULT_STATE));
  }

  save() {
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(this.state, null, 2), 'utf8');
      return true;
    } catch (err) {
      console.error('[Store] Failed to save data.json:', err.message);
      return false;
    }
  }

  verifyAdminPin(pin) {
    if (!pin) return false;
    const hash = crypto.createHash('sha256').update(String(pin)).digest('hex');
    return hash === this.state.admin.pinHash;
  }

  updateAdminPin(newPin) {
    if (!newPin || newPin.length < 4) return false;
    this.state.admin.pinHash = crypto.createHash('sha256').update(String(newPin)).digest('hex');
    this.save();
    return true;
  }

  createSessionToken() {
    const token = 'tok_' + crypto.randomBytes(32).toString('hex');
    this.activeTokens.add(token);
    return token;
  }

  validateToken(token) {
    if (!token) return false;
    return this.activeTokens.has(token);
  }

  revokeToken(token) {
    this.activeTokens.delete(token);
  }

  getConfig() {
    return this.state.config;
  }

  updateConfig(cfg) {
    this.state.config = { ...this.state.config, ...cfg };
    this.save();
    return this.state.config;
  }

  getStudents() {
    return this.state.students || [];
  }

  setStudents(list) {
    this.state.students = list;
    this.save();
  }

  getRooms() {
    return this.state.rooms || [];
  }

  setRooms(list) {
    this.state.rooms = list;
    this.save();
  }

  getSubjects() {
    return this.state.subjects || [];
  }

  setSubjects(list) {
    this.state.subjects = list;
    this.save();
  }

  getTeachers() {
    return this.state.teachers || [];
  }

  setTeachers(list) {
    this.state.teachers = list;
    this.save();
  }

  getGeneratedData() {
    return this.state.generatedData;
  }

  setGeneratedData(data) {
    this.state.generatedData = data;
    this.state.lastGeneratedAt = new Date().toISOString();
    this.save();
  }

  resetAll() {
    this.state.students = [];
    this.state.rooms = [];
    this.state.subjects = [];
    this.state.teachers = [];
    this.state.generatedData = null;
    this.state.lastGeneratedAt = null;
    this.save();
  }
}

module.exports = new Store();
