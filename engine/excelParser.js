const XLSX = require('xlsx');

// Normalizes column names (removes spaces, underscores, lowercase)
function cleanKey(k) {
  return String(k || '').toLowerCase().replace(/[\s_\-\.\/]/g, '');
}

/**
 * Parses Student file (Excel or CSV buffer)
 */
function parseStudents(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

  const students = [];
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    const keys = Object.keys(r);
    const rowMap = {};
    keys.forEach(k => rowMap[cleanKey(k)] = String(r[k]).trim());

    // Auto-detect Roll No
    const roll = rowMap['roll'] || rowMap['rollno'] || rowMap['rollnumber'] || 
                 rowMap['registrationno'] || rowMap['regno'] || rowMap['enrollment'] || 
                 rowMap['enrollmentno'] || rowMap['id'] || rowMap['studentid'] || '';

    if (!roll) continue; // Skip empty rows

    // Auto-detect Name
    const name = rowMap['name'] || rowMap['studentname'] || rowMap['candidatename'] || 
                 rowMap['fullname'] || `Student ${i + 1}`;

    // Auto-detect Course / Program
    const course = rowMap['course'] || rowMap['program'] || rowMap['branch'] || 
                   rowMap['department'] || rowMap['dept'] || 'General';

    // Auto-detect Batch / Year
    const batch = rowMap['batch'] || rowMap['year'] || rowMap['admissionyear'] || '2025';

    // Auto-detect Session / Semester
    const session = rowMap['session'] || rowMap['semester'] || rowMap['sem'] || '2025-26';

    students.push({
      roll: String(roll).trim().toUpperCase(),
      name: String(name).trim(),
      course: String(course).trim().toUpperCase(),
      batch: String(batch).trim(),
      session: String(session).trim()
    });
  }

  return students;
}

/**
 * Parses Rooms file (Excel or CSV buffer)
 */
function parseRooms(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

  const rooms = [];
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    const rowMap = {};
    Object.keys(r).forEach(k => rowMap[cleanKey(k)] = String(r[k]).trim());

    const name = rowMap['room'] || rowMap['roomno'] || rowMap['roomname'] || 
                 rowMap['hall'] || rowMap['hallno'] || `Room ${i + 1}`;
    const block = rowMap['block'] || rowMap['building'] || rowMap['floor'] || 'Main Block';
    const rows = parseInt(rowMap['rows'] || rowMap['totalrows'] || '5', 10) || 5;
    const benches = parseInt(rowMap['benches'] || rowMap['benchesperrow'] || rowMap['cols'] || '4', 10) || 4;
    const seatsPerBench = parseInt(rowMap['seatsperbench'] || rowMap['capacityperbench'] || rowMap['seats'] || '2', 10) || 2;

    const cols = benches * seatsPerBench;
    const cap = rows * cols;

    rooms.push({
      name: String(name).trim(),
      block: String(block).trim(),
      rows,
      benches,
      seatsPerBench,
      cols,
      cap
    });
  }

  return rooms;
}

/**
 * Parses Schedule / Subjects file
 */
function parseSubjects(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

  const subjects = [];
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    const rowMap = {};
    Object.keys(r).forEach(k => rowMap[cleanKey(k)] = String(r[k]).trim());

    const course = rowMap['course'] || rowMap['program'] || rowMap['branch'] || '';
    const subject = rowMap['subject'] || rowMap['subjectname'] || rowMap['paper'] || rowMap['papername'] || '';
    const code = rowMap['code'] || rowMap['subjectcode'] || rowMap['papercode'] || '';

    if (!course || !subject) continue;

    subjects.push({
      course: String(course).trim().toUpperCase(),
      subject: String(subject).trim(),
      code: String(code).trim().toUpperCase()
    });
  }

  return subjects;
}

/**
 * Parses Faculty / Teachers file
 */
function parseTeachers(buffer) {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

  const teachers = [];
  for (let i = 0; i < rawRows.length; i++) {
    const r = rawRows[i];
    const rowMap = {};
    Object.keys(r).forEach(k => rowMap[cleanKey(k)] = String(r[k]).trim());

    const name = rowMap['name'] || rowMap['teachername'] || rowMap['facultyname'] || 
                 rowMap['invigilator'] || rowMap['invigilatorname'] || '';
    const dept = rowMap['department'] || rowMap['dept'] || '';
    const maxDuties = parseInt(rowMap['maxduties'] || '10', 10) || 10;

    if (!name) continue;

    teachers.push({
      name: String(name).trim(),
      dept: String(dept).trim(),
      maxDuties
    });
  }

  return teachers;
}

/**
 * Generates sample Excel templates for instant download
 */
function generateTemplate(type) {
  const wb = XLSX.utils.book_new();

  if (type === 'students') {
    const data = [
      { 'Roll Number': 'BCA2026001', 'Student Name': 'Aarav Sharma', 'Course': 'BCA', 'Batch': '2026', 'Semester': '4th Sem' },
      { 'Roll Number': 'BCA2026002', 'Student Name': 'Ananya Verma', 'Course': 'BCA', 'Batch': '2026', 'Semester': '4th Sem' },
      { 'Roll Number': 'BBA2026001', 'Student Name': 'Rohan Mehta', 'Course': 'BBA', 'Batch': '2026', 'Semester': '4th Sem' },
      { 'Roll Number': 'BBA2026002', 'Student Name': 'Priya Singh', 'Course': 'BBA', 'Batch': '2026', 'Semester': '4th Sem' },
      { 'Roll Number': 'BSC2026001', 'Student Name': 'Kabir Patel', 'Course': 'BSC-IT', 'Batch': '2026', 'Semester': '4th Sem' },
      { 'Roll Number': 'BSC2026002', 'Student Name': 'Ishita Rao', 'Course': 'BSC-IT', 'Batch': '2026', 'Semester': '4th Sem' }
    ];
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, 'Students_List');
  } else if (type === 'rooms') {
    const data = [
      { 'Room Name': 'Room 101', 'Block': 'Block A', 'Rows': 5, 'Benches Per Row': 4, 'Seats Per Bench': 2 },
      { 'Room Name': 'Room 102', 'Block': 'Block A', 'Rows': 5, 'Benches Per Row': 4, 'Seats Per Bench': 2 },
      { 'Room Name': 'LH 201', 'Block': 'Main Block', 'Rows': 6, 'Benches Per Row': 5, 'Seats Per Bench': 2 }
    ];
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, 'Room_Matrix');
  } else if (type === 'subjects') {
    const data = [
      { 'Course': 'BCA', 'Subject Code': 'BCA-401', 'Subject Name': 'Database Management Systems' },
      { 'Course': 'BCA', 'Subject Code': 'BCA-402', 'Subject Name': 'Operating Systems' },
      { 'Course': 'BBA', 'Subject Code': 'BBA-401', 'Subject Name': 'Financial Management' },
      { 'Course': 'BBA', 'Subject Code': 'BBA-402', 'Subject Name': 'Marketing Strategies' },
      { 'Course': 'BSC-IT', 'Subject Code': 'BIT-401', 'Subject Name': 'Computer Networks' },
      { 'Course': 'BSC-IT', 'Subject Code': 'BIT-402', 'Subject Name': 'Software Engineering' }
    ];
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, 'Exam_Schedule');
  } else if (type === 'teachers') {
    const data = [
      { 'Faculty Name': 'Dr. Alok Sharma', 'Department': 'Computer Science', 'Max Duties': 6 },
      { 'Faculty Name': 'Prof. Sunita Verma', 'Department': 'Management Studies', 'Max Duties': 6 },
      { 'Faculty Name': 'Dr. Rajesh Gupta', 'Department': 'Mathematics', 'Max Duties': 6 },
      { 'Faculty Name': 'Prof. Neha Kapoor', 'Department': 'Information Technology', 'Max Duties': 6 }
    ];
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, 'Invigilators');
  }

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

/**
 * Exports generated seating & attendance to complete Master Excel Workbook
 */
function exportFullMasterWorkbook(generatedData, config) {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Master Schedule
  const scheduleRows = [];
  if (generatedData && generatedData.slots) {
    generatedData.slots.forEach(slot => {
      slot.items.forEach(it => {
        scheduleRows.push({
          'Date': slot.formattedDate,
          'Shift': slot.shift.name,
          'Timing': slot.shift.time,
          'Course': it.course,
          'Subject Code': it.code || '-',
          'Subject Name': it.subject,
          'Total Candidates': it.studentCount
        });
      });
    });
  }
  const wsSchedule = XLSX.utils.json_to_sheet(scheduleRows.length ? scheduleRows : [{ Status: 'No Schedule' }]);
  XLSX.utils.book_append_sheet(wb, wsSchedule, 'Master_Schedule');

  // Sheet 2: Master Student Seating Allotment
  const allotmentRows = [];
  if (generatedData && generatedData.slots) {
    generatedData.slots.forEach(slot => {
      slot.rooms.forEach(rmData => {
        rmData.seatAllocations.forEach(alloc => {
          allotmentRows.push({
            'Date': slot.formattedDate,
            'Shift': slot.shift.name,
            'Room': rmData.room.name,
            'Block': rmData.room.block || 'Main',
            'Seat No': alloc.seatNo,
            'Row': alloc.row,
            'Bench': alloc.bench,
            'Bench Side': alloc.side,
            'Roll No': alloc.student.roll,
            'Student Name': alloc.student.name,
            'Course': alloc.student.course,
            'Subject': alloc.subject || '-'
          });
        });
      });
    });
  }
  const wsAllot = XLSX.utils.json_to_sheet(allotmentRows.length ? allotmentRows : [{ Status: 'No Seating' }]);
  XLSX.utils.book_append_sheet(wb, wsAllot, 'Seating_Allotment');

  // Sheet 3: Invigilation Duties
  const dutyRows = [];
  if (generatedData && generatedData.slots) {
    generatedData.slots.forEach(slot => {
      slot.rooms.forEach(rmData => {
        dutyRows.push({
          'Date': slot.formattedDate,
          'Shift': slot.shift.name,
          'Room': rmData.room.name,
          'Assigned Invigilators': (rmData.invigilators || []).join('; ')
        });
      });
    });
  }
  const wsDuty = XLSX.utils.json_to_sheet(dutyRows.length ? dutyRows : [{ Status: 'No Duties' }]);
  XLSX.utils.book_append_sheet(wb, wsDuty, 'Duty_Roster');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = {
  parseStudents,
  parseRooms,
  parseSubjects,
  parseTeachers,
  generateTemplate,
  exportFullMasterWorkbook
};
