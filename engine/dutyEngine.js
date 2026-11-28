/**
 * Fair Invigilation Duty Allocation Engine
 */

function assignDuties(slots, teachers, invigilatorsPerRoom = 2) {
  if (!teachers || teachers.length === 0) {
    // If no teachers provided, populate dummy placeholders
    slots.forEach(slot => {
      slot.rooms.forEach(rm => {
        rm.invigilators = Array(invigilatorsPerRoom).fill('Invigilator (Unassigned)');
      });
    });
    return { dutyCounts: {}, slots };
  }

  const dutyCounts = {};
  teachers.forEach(t => dutyCounts[t.name] = 0);

  slots.forEach(slot => {
    // Teachers already assigned in this shift to prevent double booking
    const assignedInShift = new Set();

    slot.rooms.forEach(rm => {
      rm.invigilators = [];
      for (let i = 0; i < invigilatorsPerRoom; i++) {
        // Find available teacher with lowest current duty count
        const candidates = teachers
          .filter(t => !assignedInShift.has(t.name) && dutyCounts[t.name] < (t.maxDuties || 999))
          .sort((a, b) => dutyCounts[a.name] - dutyCounts[b.name]);

        if (candidates.length > 0) {
          const selected = candidates[0].name;
          assignedInShift.add(selected);
          dutyCounts[selected] = (dutyCounts[selected] || 0) + 1;
          rm.invigilators.push(selected);
        } else {
          // Fallback if all teachers used in this shift
          const fallback = teachers.sort((a, b) => dutyCounts[a.name] - dutyCounts[b.name])[0];
          const name = fallback ? fallback.name : 'Additional Invigilator Required';
          if (fallback) dutyCounts[name] = (dutyCounts[name] || 0) + 1;
          rm.invigilators.push(name);
        }
      }
    });
  });

  return { dutyCounts, slots };
}

module.exports = { assignDuties };
