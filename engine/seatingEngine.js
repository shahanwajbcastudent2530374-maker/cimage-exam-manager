const { assignDuties } = require('./dutyEngine');

function formatDate(d) {
  const dt = new Date(d);
  return dt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Main Exam Seating & Schedule Allocation Engine
 */
function generateSeatingPlan(students, rooms, subjects, teachers, config) {
  if (!students || students.length === 0) {
    throw new Error('Student list is empty. Please upload or input students.');
  }
  if (!rooms || rooms.length === 0) {
    throw new Error('Room matrix is empty. Please add at least one exam room.');
  }
  if (!config.shifts || config.shifts.length === 0) {
    throw new Error('No shifts configured.');
  }

  // 1. Group subjects by course
  const courseSubjects = {};
  subjects.forEach(sub => {
    const c = sub.course.toUpperCase();
    if (!courseSubjects[c]) courseSubjects[c] = [];
    courseSubjects[c].push({
      subject: sub.subject,
      code: sub.code || ''
    });
  });

  // Calculate student counts per course
  const studentCourseCount = {};
  students.forEach(s => {
    const c = s.course.toUpperCase();
    studentCourseCount[c] = (studentCourseCount[c] || 0) + 1;
  });

  const activeCourses = Object.keys(courseSubjects).filter(c => studentCourseCount[c] > 0);
  if (activeCourses.length === 0) {
    throw new Error('No subjects found that match the student courses.');
  }

  // Check total room capacity
  const totalRoomCapacity = rooms.reduce((acc, r) => acc + r.cap, 0);
  for (const c of activeCourses) {
    if (studentCourseCount[c] > totalRoomCapacity) {
      throw new Error(`Course "${c}" has ${studentCourseCount[c]} students, which exceeds total room capacity (${totalRoomCapacity}). Please add more rooms.`);
    }
  }

  // 2. Schedule builder across days and shifts
  const courseSubjectIdx = {};
  activeCourses.forEach(c => courseSubjectIdx[c] = 0);

  const slots = [];
  let currentDate = new Date(config.startDate || Date.now());
  let guard = 0;
  let dayOffset = 0;

  while (activeCourses.some(c => courseSubjectIdx[c] < courseSubjects[c].length) && guard++ < 300) {
    // Skip Sundays
    if (config.skipSundays && currentDate.getDay() === 0) {
      currentDate.setDate(currentDate.getDate() + 1);
      continue;
    }

    const dayShifts = config.shifts.map(() => []);
    const shiftUsedCapacity = config.shifts.map(() => 0);

    // Rotate courses order daily to ensure balanced distribution
    const rot = dayOffset % activeCourses.length;
    const orderedCourses = activeCourses.slice(rot).concat(activeCourses.slice(0, rot));

    for (const c of orderedCourses) {
      if (courseSubjectIdx[c] >= courseSubjects[c].length) continue;

      // Find the shift that has enough room capacity and least load
      let bestShiftIdx = -1;
      let minLoad = Infinity;

      for (let sIdx = 0; sIdx < config.shifts.length; sIdx++) {
        const projected = shiftUsedCapacity[sIdx] + studentCourseCount[c];
        if (projected <= totalRoomCapacity) {
          if (shiftUsedCapacity[sIdx] < minLoad) {
            minLoad = shiftUsedCapacity[sIdx];
            bestShiftIdx = sIdx;
          }
        }
      }

      if (bestShiftIdx >= 0) {
        shiftUsedCapacity[bestShiftIdx] += studentCourseCount[c];
        const subObj = courseSubjects[c][courseSubjectIdx[c]++];
        dayShifts[bestShiftIdx].push({
          course: c,
          subject: subObj.subject,
          code: subObj.code,
          studentCount: studentCourseCount[c]
        });
      }
    }

    // Save slots
    dayShifts.forEach((shiftItems, sIdx) => {
      if (shiftItems.length > 0) {
        slots.push({
          id: `slot_${slots.length + 1}`,
          date: new Date(currentDate),
          formattedDate: formatDate(currentDate),
          shift: config.shifts[sIdx],
          items: shiftItems,
          rooms: []
        });
      }
    });

    currentDate.setDate(currentDate.getDate() + 1);
    dayOffset++;
  }

  // 3. Seating allocation with Anti-Cheating neighbor penalty calculation
  const ruleWeights = {
    course: config.rules.preventSameCourse ? 1000 : 0,
    batch: config.rules.preventSameBatch ? 2 : 0,
    session: config.rules.preventSameSession ? 1 : 0
  };

  const computePenalty = (s1, s2, isSameBench = false) => {
    if (!s1 || !s2) return 0;
    let p = 0;
    if (s1.course === s2.course) {
      p += isSameBench ? 10000 : ruleWeights.course;
    }
    if (ruleWeights.batch && s1.batch === s2.batch) p += ruleWeights.batch;
    if (ruleWeights.session && s1.session === s2.session) p += ruleWeights.session;
    return p;
  };

  const isConflict = (s1, s2) => {
    if (!s1 || !s2) return false;
    return s1.course === s2.course;
  };

  let totalConflicts = 0;
  let totalAllocatedSeats = 0;

  slots.forEach(slot => {
    // Get all students appearing in this slot
    const slotCourseMap = {};
    slot.items.forEach(it => slotCourseMap[it.course] = it);

    const slotStudents = students.filter(s => !!slotCourseMap[s.course]);
    totalAllocatedSeats += slotStudents.length;

    // Group students by course
    const courseBuckets = {};
    slotStudents.forEach(s => {
      if (!courseBuckets[s.course]) courseBuckets[s.course] = [];
      courseBuckets[s.course].push(s);
    });

    const buckets = Object.values(courseBuckets);
    let remainingStudents = slotStudents.length;
    let slotBadPairs = 0;

    for (const room of rooms) {
      if (remainingStudents <= 0) break;

      const roomAllocCount = Math.min(room.cap, remainingStudents);
      const grid = Array.from({ length: room.rows }, () => Array(room.cols).fill(null));
      const seatAllocations = [];

      for (let q = 0; q < roomAllocCount; q++) {
        const r = Math.floor(q / room.cols);
        const c = q % room.cols;

        // Is left neighbor on the same bench?
        const isLeftSameBench = (c % room.seatsPerBench) > 0;

        // Neighbor checking coordinates: Left, Up
        const neighbors = [];
        if (c > 0) neighbors.push({ r, c: c - 1, weight: 1.0, isSameBench: isLeftSameBench }); // Left
        if (r > 0) neighbors.push({ r: r - 1, c, weight: 1.0, isSameBench: false }); // Front

        if (config.rules.checkDiagonals) {
          if (r > 0 && c > 0) neighbors.push({ r: r - 1, c: c - 1, weight: 0.3, isSameBench: false });
          if (r > 0 && c < room.cols - 1) neighbors.push({ r: r - 1, c: c + 1, weight: 0.3, isSameBench: false });
        }

        // Find best bucket that minimizes neighbor penalty
        let bestBucket = null;
        let minCost = Infinity;

        buckets.forEach(bucket => {
          if (bucket.length === 0) return;
          const candidate = bucket[0];
          let cost = 0;

          neighbors.forEach(nb => {
            const occupant = grid[nb.r] && grid[nb.r][nb.c];
            if (occupant) {
              cost += nb.weight * computePenalty(candidate, occupant, nb.isSameBench);
            }
          });

          // Prefer bucket with lower cost, or larger remaining queue if tied
          if (cost < minCost || (cost === minCost && (!bestBucket || bucket.length > bestBucket.length))) {
            minCost = cost;
            bestBucket = bucket;
          }
        });

        if (bestBucket && bestBucket.length > 0) {
          const student = bestBucket.shift();
          grid[r][c] = student;

          // Check if any direct horizontal/vertical neighbor has the exact same course
          const directNeighbors = [
            c > 0 ? grid[r][c - 1] : null,
            r > 0 ? grid[r - 1][c] : null
          ].filter(Boolean);

          if (directNeighbors.some(nb => isConflict(student, nb))) {
            slotBadPairs++;
          }

          // Calculate bench position
          const benchNo = Math.floor(c / room.seatsPerBench) + 1;
          const benchSeatIdx = c % room.seatsPerBench;
          const side = room.seatsPerBench === 2 
            ? (benchSeatIdx === 0 ? 'Left' : 'Right')
            : `Seat ${benchSeatIdx + 1}`;

          const subjectMeta = slotCourseMap[student.course];

          seatAllocations.push({
            seatNo: q + 1,
            row: r + 1,
            bench: benchNo,
            col: c + 1,
            side,
            student,
            subject: subjectMeta ? subjectMeta.subject : '',
            subjectCode: subjectMeta ? subjectMeta.code : ''
          });

          remainingStudents--;
        }
      }

      slot.rooms.push({
        room,
        grid,
        allocatedCount: roomAllocCount,
        seatAllocations
      });
    }

    slot.conflictCount = slotBadPairs;
    totalConflicts += slotBadPairs;
  });

  // 4. Assign Invigilators
  const { dutyCounts } = assignDuties(slots, teachers, parseInt(config.invigilatorsPerRoom || 2, 10));

  const conflictFreePercent = totalAllocatedSeats > 0 
    ? Math.max(0, Math.round(((totalAllocatedSeats - totalConflicts) / totalAllocatedSeats) * 100)) 
    : 100;

  return {
    slots,
    dutyCounts,
    summary: {
      totalSlots: slots.length,
      totalStudents: students.length,
      totalRooms: rooms.length,
      totalCapacity: totalRoomCapacity,
      totalConflicts,
      conflictFreePercent,
      isClean: totalConflicts === 0
    }
  };
}

module.exports = { generateSeatingPlan };
