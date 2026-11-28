const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const path = require('path');
const store = require('./db/store');
const { 
  parseStudents, 
  parseRooms, 
  parseSubjects, 
  parseTeachers, 
  generateTemplate, 
  exportFullMasterWorkbook 
} = require('./engine/excelParser');
const { generateSeatingPlan } = require('./engine/seatingEngine');

const app = express();
const PORT = process.env.PORT || 3000;

// Security Middleware (XSS, Sniffing, Frame protection enabled; CSP disabled to allow dynamic inline events)
app.use(helmet({
  contentSecurityPolicy: false
}));

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Multer memory storage (no temp files saved to disk for security)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// Rate limiters
const publicRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 60, // 60 requests per minute
  message: { error: 'Too many requests. Please wait a moment before searching again.' }
});

const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 attempts
  message: { error: 'Too many login attempts. Please try again after 15 minutes.' }
});

// Admin Auth Middleware
function requireAdmin(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token || !store.validateToken(token)) {
    return res.status(401).json({ error: 'Unauthorized. Admin PIN / Session required.' });
  }
  next();
}

// ---------------------------------------------------------------------
// PUBLIC ROUTES (Safe for Student Link Sharing)
// ---------------------------------------------------------------------

// Get general exam public information
app.get('/api/public/exam-info', publicRateLimiter, (req, res) => {
  const cfg = store.getConfig();
  const gen = store.getGeneratedData();
  res.json({
    instituteName: cfg.instituteName,
    examTitle: cfg.examTitle,
    hasGeneratedSeating: !!gen,
    lastUpdated: store.state.lastGeneratedAt
  });
});

// Student Roll Number Lookup (Isolated & Rate-Limited)
app.get('/api/public/find-seat', publicRateLimiter, (req, res) => {
  const query = String(req.query.roll || req.query.q || '').trim().toLowerCase();
  if (!query) {
    return res.status(400).json({ error: 'Please enter a valid Roll Number.' });
  }

  const generated = store.getGeneratedData();
  if (!generated || !generated.slots) {
    return res.status(404).json({ error: 'Seating arrangements have not been finalized yet. Please check back later.' });
  }

  const cfg = store.getConfig();
  const matches = [];

  generated.slots.forEach(slot => {
    slot.rooms.forEach(rmData => {
      rmData.seatAllocations.forEach(alloc => {
        if (alloc.student.roll.toLowerCase() === query) {
          matches.push({
            student: alloc.student,
            examTitle: cfg.examTitle,
            instituteName: cfg.instituteName,
            date: slot.formattedDate,
            shift: slot.shift.name,
            time: slot.shift.time,
            subject: alloc.subject,
            subjectCode: alloc.subjectCode,
            room: rmData.room.name,
            block: rmData.room.block || 'Main Campus',
            seatNo: alloc.seatNo,
            row: alloc.row,
            bench: alloc.bench,
            side: alloc.side
          });
        }
      });
    });
  });

  if (matches.length === 0) {
    return res.status(404).json({ 
      found: false, 
      message: `No active exam seating found for Roll No: "${query.toUpperCase()}". Please verify your roll number with examination cell.` 
    });
  }

  res.json({
    found: true,
    results: matches
  });
});

// Download sample Excel templates for users
app.get('/api/templates/:type', (req, res) => {
  const { type } = req.params;
  try {
    const buffer = generateTemplate(type);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Sample_${type}_template.xlsx"`);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------
// AUTH ROUTES
// ---------------------------------------------------------------------

app.post('/api/auth/login', loginRateLimiter, (req, res) => {
  const { pin } = req.body;
  if (!pin) {
    return res.status(400).json({ error: 'Admin PIN is required.' });
  }

  if (store.verifyAdminPin(pin)) {
    const token = store.createSessionToken();
    return res.json({ success: true, token });
  }

  res.status(401).json({ error: 'Incorrect Admin PIN. Default PIN is admin123' });
});

app.get('/api/auth/verify', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const isValid = store.validateToken(token);
  res.json({ authenticated: isValid });
});

app.post('/api/auth/update-pin', requireAdmin, (req, res) => {
  const { currentPin, newPin } = req.body;
  if (!store.verifyAdminPin(currentPin)) {
    return res.status(400).json({ error: 'Current PIN is incorrect.' });
  }
  if (!newPin || newPin.length < 4) {
    return res.status(400).json({ error: 'New PIN must be at least 4 characters long.' });
  }
  store.updateAdminPin(newPin);
  res.json({ success: true, message: 'Admin PIN updated successfully.' });
});

// ---------------------------------------------------------------------
// ADMIN MANAGEMENT ROUTES (Protected)
// ---------------------------------------------------------------------

// Get full system state
app.get('/api/exam/state', requireAdmin, (req, res) => {
  res.json({
    config: store.getConfig(),
    studentsCount: store.getStudents().length,
    roomsCount: store.getRooms().length,
    subjectsCount: store.getSubjects().length,
    teachersCount: store.getTeachers().length,
    students: store.getStudents(),
    rooms: store.getRooms(),
    subjects: store.getSubjects(),
    teachers: store.getTeachers(),
    generatedData: store.getGeneratedData(),
    lastGeneratedAt: store.state.lastGeneratedAt
  });
});

// Update Exam Config
app.post('/api/exam/config', requireAdmin, (req, res) => {
  const updated = store.updateConfig(req.body);
  res.json({ success: true, config: updated });
});

// Upload Students Excel / CSV
app.post('/api/exam/upload-students', requireAdmin, upload.single('file'), (req, res) => {
  try {
    let students = [];
    if (req.file) {
      students = parseStudents(req.file.buffer);
    } else if (req.body.students) {
      students = req.body.students;
    }

    if (!students || students.length === 0) {
      return res.status(400).json({ error: 'No valid student rows found in the uploaded file.' });
    }

    store.setStudents(students);
    res.json({ success: true, count: students.length, students });
  } catch (err) {
    res.status(500).json({ error: 'Failed to parse student file: ' + err.message });
  }
});

// Upload Rooms Excel / CSV
app.post('/api/exam/upload-rooms', requireAdmin, upload.single('file'), (req, res) => {
  try {
    let rooms = [];
    if (req.file) {
      rooms = parseRooms(req.file.buffer);
    } else if (req.body.rooms) {
      rooms = req.body.rooms;
    }

    if (!rooms || rooms.length === 0) {
      return res.status(400).json({ error: 'No valid rooms found in the uploaded file.' });
    }

    store.setRooms(rooms);
    res.json({ success: true, count: rooms.length, rooms });
  } catch (err) {
    res.status(500).json({ error: 'Failed to parse room file: ' + err.message });
  }
});

// Upload Subjects Excel / CSV
app.post('/api/exam/upload-subjects', requireAdmin, upload.single('file'), (req, res) => {
  try {
    let subjects = [];
    if (req.file) {
      subjects = parseSubjects(req.file.buffer);
    } else if (req.body.subjects) {
      subjects = req.body.subjects;
    }

    if (!subjects || subjects.length === 0) {
      return res.status(400).json({ error: 'No valid subjects found in the uploaded file.' });
    }

    store.setSubjects(subjects);
    res.json({ success: true, count: subjects.length, subjects });
  } catch (err) {
    res.status(500).json({ error: 'Failed to parse subject file: ' + err.message });
  }
});

// Upload Teachers Excel / CSV
app.post('/api/exam/upload-teachers', requireAdmin, upload.single('file'), (req, res) => {
  try {
    let teachers = [];
    if (req.file) {
      teachers = parseTeachers(req.file.buffer);
    } else if (req.body.teachers) {
      teachers = req.body.teachers;
    }

    store.setTeachers(teachers);
    res.json({ success: true, count: teachers.length, teachers });
  } catch (err) {
    res.status(500).json({ error: 'Failed to parse teacher file: ' + err.message });
  }
});

// Generate Seating & Duty Roster
app.post('/api/exam/generate', requireAdmin, (req, res) => {
  try {
    const students = store.getStudents();
    const rooms = store.getRooms();
    const subjects = store.getSubjects();
    const teachers = store.getTeachers();
    const config = store.getConfig();

    const plan = generateSeatingPlan(students, rooms, subjects, teachers, config);
    store.setGeneratedData(plan);

    res.json({
      success: true,
      summary: plan.summary,
      slotsCount: plan.slots.length,
      data: plan
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Export Master Excel Workbook
app.get('/api/exam/export-master-excel', requireAdmin, (req, res) => {
  try {
    const generated = store.getGeneratedData();
    if (!generated) {
      return res.status(400).json({ error: 'Please generate the seating arrangement first before exporting.' });
    }
    const config = store.getConfig();
    const buffer = exportFullMasterWorkbook(generated, config);

    const safeTitle = (config.examTitle || 'Exam_Seating_Report').replace(/[^a-zA-Z0-9_\-]/g, '_');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.xlsx"`);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: 'Export failed: ' + err.message });
  }
});

// Load High-Quality Sample Data
app.post('/api/exam/load-sample', requireAdmin, (req, res) => {
  const courses = ['BCA', 'BBA', 'BSC-IT', 'B.COM'];
  const sampleStudents = [];

  courses.forEach((c) => {
    for (let k = 1; k <= 30; k++) {
      const rollNum = String(k).padStart(3, '0');
      sampleStudents.push({
        roll: `${c}2026${rollNum}`,
        name: `${c} Student ${k}`,
        course: c,
        batch: '2026',
        session: 'Semester 4'
      });
    }
  });

  const sampleRooms = [
    { name: 'Hall 101', block: 'Science Wing', rows: 5, benches: 4, seatsPerBench: 2, cols: 8, cap: 40 },
    { name: 'Hall 102', block: 'Science Wing', rows: 5, benches: 4, seatsPerBench: 2, cols: 8, cap: 40 },
    { name: 'Room 201', block: 'Management Wing', rows: 5, benches: 3, seatsPerBench: 2, cols: 6, cap: 30 },
    { name: 'Room 202', block: 'Commerce Wing', rows: 4, benches: 3, seatsPerBench: 2, cols: 6, cap: 24 }
  ];

  const sampleSubjects = [
    { course: 'BCA', subject: 'Database Management Systems', code: 'BCA-401' },
    { course: 'BCA', subject: 'Operating Systems & Linux', code: 'BCA-402' },
    { course: 'BBA', subject: 'Corporate Financial Management', code: 'BBA-401' },
    { course: 'BBA', subject: 'Business Marketing Analytics', code: 'BBA-402' },
    { course: 'BSC-IT', subject: 'Computer Networks & Security', code: 'BIT-401' },
    { course: 'BSC-IT', subject: 'Object Oriented Programming (Java)', code: 'BIT-402' },
    { course: 'B.COM', subject: 'Auditing & Corporate Governance', code: 'BCM-401' },
    { course: 'B.COM', subject: 'Cost and Management Accounting', code: 'BCM-402' }
  ];

  const sampleTeachers = [
    { name: 'Dr. Ramesh Sharma', dept: 'Computer Science', maxDuties: 6 },
    { name: 'Prof. Anjali Verma', dept: 'Management Studies', maxDuties: 6 },
    { name: 'Dr. Tariq Khan', dept: 'Information Technology', maxDuties: 6 },
    { name: 'Prof. Harpreet Singh', dept: 'Commerce', maxDuties: 6 },
    { name: 'Dr. Venkat Rao', dept: 'Mathematics', maxDuties: 6 },
    { name: 'Prof. Meenakshi Das', dept: 'Economics', maxDuties: 6 },
    { name: 'Dr. Sanjay Mehta', dept: 'Business Analytics', maxDuties: 6 },
    { name: 'Prof. Radhika Iyer', dept: 'Computer Applications', maxDuties: 6 }
  ];

  store.setStudents(sampleStudents);
  store.setRooms(sampleRooms);
  store.setSubjects(sampleSubjects);
  store.setTeachers(sampleTeachers);

  res.json({
    success: true,
    message: 'Sample data loaded successfully (120 Students, 4 Rooms, 8 Subjects, 8 Faculty Members).'
  });
});

// Reset System
app.post('/api/exam/reset', requireAdmin, (req, res) => {
  store.resetAll();
  res.json({ success: true, message: 'All exam data has been reset.' });
});

// Serve frontend static assets with no-cache so browser always gets latest JS
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  }
}));

// Fallback to index.html for SPA navigation
app.get('{*splat}', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(`🚀 ExamManager Pro Server running on http://localhost:${PORT}`);
  console.log(`🔒 Default Admin PIN: admin123`);
  console.log(`=======================================================`);
});
